import { NextResponse as R } from 'next/server';
import {
  EDITOR_BODY_LIMIT_BYTES,
  createRequestDeadline,
  EDITOR_REQUEST_DEADLINE_MS,
  isRequestAbort,
  readJsonObject,
  RequestBodyError,
  AuthorizationError,
  publicActionError,
} from '../../../../lib/api-guards';
import {
  authorized,
  sameOrigin,
  changeAuthorized,
  pruneUnusedMedia,
  PersistenceUncertainError,
  AuthStateUnavailableError,
  SessionAuthorizationError,
  type Store,
} from '../../../../lib/store';
import { discardImage, saveImage } from '../../../../lib/media-files';
import {
  ImageValidationBusyError,
  ImageValidationCancelledError,
  ImageValidationError,
  validateImageDataUrl,
} from '../../../../lib/image-validation';
import types from '../../../../lib/section-types.json';
import { randomUUID } from 'node:crypto';
import {
  PAGE_IDS,
  SECTION_LEGACY_COPY_IDS,
  effectiveLayout,
  isCopyCompatible,
  isPageId,
  isStructuralSection,
} from '../../../shared/utils/section-copy';
import { textStyleKey, validateTextStyle, removableText } from '../../../shared/utils/text-style';
import { logSafeError } from '../../../../lib/safe-logging.mjs';
import { OperationBusyError } from '../../../../lib/operation-gate.mjs';
export const runtime = 'nodejs';
const pages: readonly string[] = PAGE_IDS;
const galleryTypes = new Set(['home-2', 'home-4', 'home-6', 'art-perspectives-3']);
function validGallery(s: Store, key: string) {
  const [page, id, field, ...rest] = key.split('/');
  if (!isPageId(page) || field !== 'gallery-photos' || rest.length) return false;
  const block = effectiveLayout(s.layouts, page).find((entry) => entry.id === id);
  return !!block && galleryTypes.has(block.type);
}
const publicData = (s: Store) => ({
  copy: s.copy,
  visualCopy: s.visualCopy ?? {},
  visualImages: s.visualImages ?? {},
  layouts: s.layouts ?? {},
  galleryPhotos: s.galleryPhotos ?? {},
  removedPhotos: s.removedPhotos ?? {},
  restoredPages: s.restoredPages ?? {},
  media: s.media ?? {},
});
export async function POST(req: Request) {
  if (!sameOrigin(req) || !(await authorized()))
    return R.json({ error: 'Sign in required' }, { status: 403 });
  // Bounds body reading, validation queueing, and the Cloudinary upload. The
  // store write below is intentionally not abortable once it starts.
  const deadline = createRequestDeadline(req.signal, EDITOR_REQUEST_DEADLINE_MS);
  let pendingImage: string | undefined;
  // Once the store commit succeeds, a later response failure must not delete
  // an asset that the committed store may already reference.
  let committed = false;
  const stale: string[] = [];
  try {
    const b = await readJsonObject<Record<string, any>>(req, EDITOR_BODY_LIMIT_BYTES, deadline.signal);
    const isImageAction = b.action === 'image' || b.action === 'add-gallery-photo';
    const validatedImage = isImageAction
      ? await validateImageDataUrl(b.data, deadline.signal)
      : undefined;
    // Upload outside the store write lock: cancellable network work must not
    // hold a SQL transaction or the JSON write queue open.
    if (isImageAction) {
      if (!validatedImage) throw new ImageValidationError();
      const name = randomUUID() + '.' + validatedImage.extension;
      pendingImage = await saveImage(name, validatedImage.bytes, deadline.signal);
    }
    // Upload preparation is outside the write lock and can be lengthy.
    // Revalidate the durable session version immediately before the write; the
    // residual revoke-to-commit race is documented.
    if (!(await authorized())) throw new AuthorizationError(403);
    const out = await changeAuthorized(async (s) => {
      if (b.action === 'copy-section') {
        if (
          !isPageId(b.page) ||
          !isPageId(b.destination) ||
          typeof b.id !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,100}$/.test(b.id)
        ) {
          throw Error('Invalid section request');
        }
        const source = effectiveLayout(s.layouts, b.page).find((x) => x.id === b.id);
        if (!source) throw Error('Invalid section');
        if (isStructuralSection(source.type)) {
          throw Error('Structural sections cannot be copied');
        }
        if (!isCopyCompatible(source.type, b.destination)) {
          throw Error('This section cannot be copied to the selected destination page');
        }
        const destinationBlocks = effectiveLayout(s.layouts, b.destination);
        if (destinationBlocks.length >= 50) {
          throw Error('Maximum 50 sections reached');
        }
        let insertIndex = destinationBlocks.length;
        if (b.afterId !== undefined && b.afterId !== 'end') {
          if (b.afterId === 'start') {
            insertIndex = 0;
          } else if (typeof b.afterId === 'string') {
            const idx = destinationBlocks.findIndex((x) => x.id === b.afterId);
            if (idx < 0) throw Error('Invalid section placement');
            insertIndex = idx + 1;
          } else {
            throw Error('Invalid section placement');
          }
        }
        let id = randomUUID();
        while (destinationBlocks.some((x) => x.id === id)) id = randomUUID();
        const from = `${b.page}/${source.id}/`;
        const to = `${b.destination}/${id}/`;
        const records = [
          (s.visualCopy ??= {}),
          (s.visualImages ??= {}),
          (s.galleryPhotos ??= {}),
          (s.removedPhotos ??= {}),
        ] as Record<string, string | string[]>[];
        const staged: Array<{ record: Record<string, string | string[]>; key: string; value: string | string[] }> = [];
        for (const record of records) {
          for (const [key, value] of Object.entries(record)) {
            if (!key.startsWith(from)) continue;
            const targetKey = to + key.slice(from.length);
            if (targetKey.length > 350) throw Error('Copied field key exceeds maximum length');
            staged.push({
              record,
              key: targetKey,
              value: Array.isArray(value) ? [...value] : value,
            });
          }
        }
        const text = (s.visualCopy ??= {});
        if (!s.restoredPages?.[b.page]) {
          for (const field of SECTION_LEGACY_COPY_IDS[source.type] ?? []) {
            if (s.copy[field] === undefined || text[from + field] !== undefined) continue;
            const targetKey = to + field;
            if (targetKey.length > 350) throw Error('Copied field key exceeds maximum length');
            staged.push({ record: text, key: targetKey, value: s.copy[field] });
          }
        }
        for (const item of staged) {
          if (item.record[item.key] === undefined) {
            item.record[item.key] = item.value;
          }
        }
        const nextBlocks = [...destinationBlocks];
        nextBlocks.splice(insertIndex, 0, { id, type: source.type, hidden: false });
        (s.layouts ??= {})[b.destination] = nextBlocks;
      } else if (b.action === 'restore-page') {
        if (!pages.includes(b.page)) throw Error('Invalid page');
        const prefix = b.page + '/';
        delete (s.layouts ??= {})[b.page];
        for (const key of Object.keys((s.visualImages ??= {})))
          if (key.startsWith(prefix)) stale.push(s.visualImages![key]);
        for (const key of Object.keys((s.galleryPhotos ??= {})))
          if (key.startsWith(prefix)) stale.push(...(s.galleryPhotos![key] ?? []));
        for (const record of [
          (s.visualCopy ??= {}),
          (s.visualImages ??= {}),
          (s.galleryPhotos ??= {}),
          (s.removedPhotos ??= {}),
        ]) {
          for (const key of Object.keys(record)) if (key.startsWith(prefix)) delete record[key];
        }
        (s.restoredPages ??= {})[b.page] = true;
      } else if (b.action === 'layout') {
        if (
          !pages.includes(b.page) ||
          !Array.isArray(b.blocks) ||
          b.blocks.length > 50 ||
          b.blocks.some((x: unknown) => {
            if (!x || typeof x !== 'object') return true;
            const v = x as Record<string, unknown>;
            return (
              typeof v.id !== 'string' ||
              !/^[a-zA-Z0-9_-]{1,100}$/.test(v.id) ||
              typeof v.type !== 'string' ||
              !types.includes(v.type) ||
              typeof v.hidden !== 'boolean'
            );
          }) ||
          new Set(b.blocks.map((x: { id: string }) => x.id)).size !== b.blocks.length
        )
          throw Error('Invalid layout');
        (s.layouts ??= {})[b.page] = b.blocks;
      } else {
        if (typeof b.key !== 'string' || b.key.length > 350 || !/^[\w./:-]+$/.test(b.key))
          throw Error('Invalid field');
        if (b.action === 'order') {
          if (
            !/^(?:global|(?:home|about|services|art-perspectives|private-gallery-tours|contact)\/[\w-]{1,100})\/order:[\w.-]{1,120}$/.test(
              b.key,
            ) ||
            !Array.isArray(b.items) ||
            b.items.length > 100 ||
            b.items.some(
              (x: unknown) => typeof x !== 'string' || x.length > 120 || !/^[\w./:-]+$/.test(x),
            ) ||
            new Set(b.items).size !== b.items.length
          )
            throw Error('Invalid order');
          if (
            b.key === 'global/order:navigation' &&
            (b.items.length !== pages.length ||
              b.items.some(
                (x: string) =>
                  !['/', ...pages.filter((p) => p !== 'home').map((p) => '/' + p)].includes(x),
              ))
          )
            throw Error('Invalid navigation');
          const value = JSON.stringify(b.items);
          if (value.length > 10000) throw Error('Order too long');
          (s.visualCopy ??= {})[b.key] = value;
        } else if (b.action === 'text') {
          if (b.key.startsWith('global/site:') || /\/(order|style|layout):/.test(b.key))
            throw Error('Reserved field');
          if (typeof b.value !== 'string' || b.value.length > 10000) throw Error('Invalid text');
          if (b.format !== undefined) {
            const format = validateTextStyle(b.format);
            if (format.hidden && !removableText(b.key)) {
              throw Error('This text is structural and cannot be removed');
            }
            const styleKey = textStyleKey(b.key);
            if (styleKey.length > 350 || !/^[\w./:-]+$/.test(styleKey)) {
              throw Error('Invalid style field');
            }
            if (Object.keys(format).length === 0) {
              delete (s.visualCopy ??= {})[styleKey];
            } else {
              (s.visualCopy ??= {})[styleKey] = JSON.stringify(format);
            }
          }
          (s.visualCopy ??= {})[b.key] = b.value;
        } else if (b.action === 'image' || b.action === 'add-gallery-photo') {
          if (
            b.action === 'add-gallery-photo' &&
            (!validGallery(s, b.key) || (s.galleryPhotos?.[b.key]?.length ?? 0) >= 40)
          )
            throw Error('Invalid gallery or maximum 40 additional photos reached');
          if (!pendingImage) throw new ImageValidationError();
          if (b.action === 'add-gallery-photo') {
            ((s.galleryPhotos ??= {})[b.key] ??= []).push(pendingImage);
          } else {
            const old = (s.visualImages ??= {})[b.key];
            if (old) stale.push(old);
            s.visualImages[b.key] = pendingImage;
          }
        } else if (b.action === 'remove-gallery-photo') {
          if (!validGallery(s, b.key) || typeof b.src !== 'string') throw Error('Invalid gallery');
          const list = (s.galleryPhotos ??= {})[b.key] ?? [];
          s.galleryPhotos[b.key] = list.filter((src) => src !== b.src);
          if (list.includes(b.src)) stale.push(b.src);
          if (!list.includes(b.src)) {
            if (!/^\/api\/art\/\d+$/.test(b.src)) throw Error('Invalid original photo');
            const removed = ((s.removedPhotos ??= {})[b.key] ??= []);
            if (!removed.includes(b.src)) removed.push(b.src);
          }
          const prefix = b.key.slice(0, -'gallery-photos'.length);
          for (const key of Object.keys(s.visualImages ?? {}))
            if (key.startsWith(prefix) && key.endsWith('/' + b.src)) {
              const old = s.visualImages![key];
              if (old) stale.push(old);
              delete s.visualImages![key];
            }
        } else if (b.action === 'reset-image') {
          const old = (s.visualImages ??= {})[b.key];
          if (old) stale.push(old);
          delete s.visualImages![b.key];
        } else throw Error('Unknown action');
      }
      return publicData(s);
    }, deadline.signal);
    committed = true;
    if (
      [
        'image',
        'add-gallery-photo',
        'remove-gallery-photo',
        'reset-image',
        'restore-page',
      ].includes(String(b.action))
    )
      try {
        await pruneUnusedMedia(stale);
      } catch (e) {
        logSafeError('media', 'cleanup', e);
      }
    return R.json(out);
  } catch (e) {
    // Retain the uploaded asset when a SQL commit outcome is unknown: deleting
    // it could remove an image that the committed store already references.
    if (pendingImage && !committed && !(e instanceof PersistenceUncertainError))
      await discardImage(pendingImage);
    if (isRequestAbort(e))
      return R.json(
        { error: deadline.didTimeOut() ? 'Request timed out' : 'Request cancelled' },
        { status: 408, headers: { 'Retry-After': '1' } },
      );
    if (e instanceof PersistenceUncertainError)
      return R.json({ error: e.message }, { status: 503 });
    if (e instanceof AuthorizationError)
      return R.json({ error: e.message }, { status: e.status });
    if (e instanceof SessionAuthorizationError)
      return R.json({ error: 'Sign in required' }, { status: 401 });
    if (e instanceof AuthStateUnavailableError)
      return R.json({ error: 'Unable to verify this session. Please try again.' }, { status: 503 });
    if (e instanceof RequestBodyError) return R.json({ error: e.message }, { status: e.status });
    if (e instanceof OperationBusyError)
      return R.json(
        { error: e.message },
        { status: 503, headers: { 'Retry-After': String(e.retryAfterSeconds) } },
      );
    if (e instanceof ImageValidationBusyError)
      return R.json(
        { error: e.message },
        { status: 503, headers: { 'Retry-After': String(e.retryAfterSeconds) } },
      );
    if (e instanceof ImageValidationCancelledError)
      return R.json({ error: 'Request cancelled' }, { status: 408 });
    if (e instanceof ImageValidationError) return R.json({ error: e.message }, { status: 400 });
    return R.json({ error: publicActionError(e, 'Save failed') }, { status: 400 });
  } finally {
    deadline.dispose();
  }
}
