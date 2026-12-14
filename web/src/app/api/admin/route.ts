import { NextResponse as R } from 'next/server';
import {
  EDITOR_BODY_LIMIT_BYTES,
  LOGIN_BODY_LIMIT_BYTES,
  FixedWindowRateLimiter,
  createRequestDeadline,
  EDITOR_REQUEST_DEADLINE_MS,
  isRequestAbort,
  readJsonObject,
  requestRateLimitKey,
  RequestBodyError,
  AuthorizationError,
  publicActionError,
} from '../../../../lib/api-guards';
import {
  authorized,
  AuthStateUnavailableError,
  SessionAuthorizationError,
  configured,
  equal,
  session,
  revokeSessions,
  read,
  changeAuthorized,
  sameOrigin,
  notify,
  pruneUnusedMedia,
  PersistenceUncertainError,
  type Entry,
} from '../../../../lib/store';
import { discardImage, saveImage } from '../../../../lib/media-files';
import {
  ImageValidationBusyError,
  ImageValidationCancelledError,
  ImageValidationError,
  validateImageDataUrl,
} from '../../../../lib/image-validation';
import fields from '../../../../lib/copy-fields.json';
import { randomUUID } from 'node:crypto';
import { logSafeError } from '../../../../lib/safe-logging.mjs';
import { OperationBusyError } from '../../../../lib/operation-gate.mjs';
export const runtime = 'nodejs';
const loginLimits = new FixedWindowRateLimiter(10, 600000);
export async function GET() {
  if (!(await authorized())) return R.json({ error: 'Sign in required' }, { status: 401 });
  const adminData = await read();
  delete adminData.authState;
  delete adminData.authStateInitialized;
  return R.json(adminData, { headers: { 'Cache-Control': 'no-store' } });
}
export async function POST(req: Request) {
  if (!sameOrigin(req)) return R.json({ error: 'Invalid origin' }, { status: 403 });
  // Bounds body reading, validation queueing, and the Cloudinary upload. Store
  // persistence below is deliberately not abortable, so an accepted write is
  // never interrupted mid-transaction.
  const deadline = createRequestDeadline(req.signal, EDITOR_REQUEST_DEADLINE_MS);
  let pendingImage: string | undefined;
  // Once a store commit succeeds, its uploaded asset must survive even if a
  // later response-construction step fails: the committed store may reference it.
  let committed = false;
  const stale: string[] = [];
  try {
    const isAuthorized = await authorized();
    const b = await readJsonObject<Record<string, any>>(
      req,
      isAuthorized ? EDITOR_BODY_LIMIT_BYTES : LOGIN_BODY_LIMIT_BYTES,
      deadline.signal,
    );
    // Body reading can be slow. A session revoked while it was in flight
    // must not authorize a protected action that started with a stale token.
    if (b.action !== 'login' && !(await authorized())) throw new AuthorizationError(401);
    const validatedImage =
      isAuthorized && b.action === 'media' && b.data
        ? await validateImageDataUrl(b.data, deadline.signal)
        : undefined;
    // Upload outside the store write lock: cancellable network work must not
    // hold a SQL transaction or the JSON write queue open.
    if (isAuthorized && b.action === 'media' && b.data) {
      if (!/^([1-9]|1[0-9])$/.test(String(b.id))) throw Error('Invalid image');
      if (!validatedImage) throw new ImageValidationError();
      const name = randomUUID() + '.' + validatedImage.extension;
      pendingImage = await saveImage(name, validatedImage.bytes, deadline.signal);
    }
    if (b.action === 'login') {
      if (!configured())
        return R.json(
          { error: 'Configure ADMIN_PASSWORD and ADMIN_SESSION_SECRET first.' },
          { status: 503 },
        );
      const key = requestRateLimitKey(req);
      const limit = loginLimits.check(key);
      if (!limit.allowed)
        return R.json(
          { error: 'Try again later' },
          { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
        );
      if (typeof b.password !== 'string' || !equal(b.password, process.env.ADMIN_PASSWORD!)) {
        loginLimits.consume(key);
        return R.json({ error: 'Invalid password' }, { status: 401 });
      }
      loginLimits.clear(key);
      const res = R.json({ ok: true });
      res.cookies.set('nada_admin', await session(), {
        httpOnly: true,
        sameSite: 'strict',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 28800,
      });
      return res;
    }
    if (!isAuthorized) return R.json({ error: 'Sign in required' }, { status: 401 });
    if (b.action === 'logout') {
      await revokeSessions();
      const res = R.json({ ok: true });
      res.cookies.delete('nada_admin');
      return res;
    }
    if (b.action === 'retry') {
      // The send and its delivery update share one authorized transaction.
      // This keeps concurrent retries to one email and makes a logout wait for
      // an in-flight delivery instead of landing between send and persistence.
      const delivery = await changeAuthorized(async (s) => {
        const e = s.entries.find((e) => e.id === b.id);
        if (!e) throw Error('Not found');
        if (e.delivery === 'Sent') return 'Sent';
        const result = await notify(e);
        e.delivery = result;
        return result;
      }, deadline.signal);
      committed = true;
      return R.json({ ok: true, delivery });
    }
    // Upload preparation is deliberately outside the write lock and can be
    // lengthy. Revalidate the durable session version immediately before the
    // protected write; the residual revoke-to-commit race is documented.
    if (!(await authorized())) throw new AuthorizationError(401);
    await changeAuthorized(async (s) => {
      switch (b.action) {
        case 'status': {
          const e = s.entries.find((e) => e.id === b.id);
          if (!e) throw Error('Not found');
          const allowed =
            e.kind === 'review'
              ? ['Pending', 'Published', 'Rejected', 'Draft']
              : e.kind === 'tour'
                ? ['New', 'Contacted', 'Confirmed', 'Declined', 'Cancelled']
                : ['New', 'In progress', 'Resolved'];
          if (!allowed.includes(b.status)) throw Error('Invalid status');
          e.status = b.status;
          if (e.kind === 'review' && typeof b.showName === 'boolean') e.showName = b.showName;
          break;
        }
        case 'review-privacy': {
          const e = s.entries.find((e) => e.id === b.id && e.kind === 'review');
          if (!e || typeof b.showName !== 'boolean') throw Error('Invalid review privacy');
          e.showName = b.showName;
          break;
        }
        case 'delete':
          s.entries = s.entries.filter((e) => e.id !== b.id);
          break;
        case 'review': {
          if (
            typeof b.name !== 'string' ||
            !b.name.trim() ||
            b.name.length > 120 ||
            typeof b.message !== 'string' ||
            !b.message.trim() ||
            b.message.length > 5000
          )
            throw Error('Invalid review');
          const e = s.entries.find((e) => e.id === b.id && e.kind === 'review');
          if (e) {
            e.name = b.name;
            e.message = b.message;
            if (typeof b.showName === 'boolean') e.showName = b.showName;
            e.status = b.status === 'Published' ? 'Published' : 'Draft';
          } else {
            s.entries.unshift({
              id: randomUUID(),
              kind: 'review',
              name: b.name,
              showName: b.showName !== false,
              email: '',
              message: b.message,
              date: '',
              time: '',
              topic: '',
              status: b.status === 'Published' ? 'Published' : 'Draft',
              created: new Date().toISOString(),
              delivery: 'Not applicable',
            } satisfies Entry);
          }
          break;
        }
        case 'copy':
          if (
            typeof b.key !== 'string' ||
            !fields.some((f) => f.id === b.key) ||
            typeof b.value !== 'string' ||
            b.value.length > 10000
          )
            throw Error('Invalid content');
          if (b.value === '') delete s.copy[b.key];
          else s.copy[b.key] = b.value;
          break;
        case 'media': {
          if (!/^([1-9]|1[0-9])$/.test(String(b.id))) throw Error('Invalid image');
          if (!b.data) {
            const old = s.media[b.id];
            if (old) stale.push(old);
            delete s.media[b.id];
            break;
          }
          if (!pendingImage) throw new ImageValidationError();
          const old = s.media[b.id];
          if (old) stale.push(old);
          s.media[b.id] = pendingImage;
          break;
        }
        default:
          throw Error('Unknown action');
      }
    }, deadline.signal);
    committed = true;
    if (b.action === 'media')
      try {
        await pruneUnusedMedia(stale);
      } catch (e) {
        logSafeError('media', 'cleanup', e);
      }
    return R.json({ ok: true });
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
    if (e instanceof OperationBusyError)
      return R.json(
        { error: e.message },
        { status: 503, headers: { 'Retry-After': String(e.retryAfterSeconds) } },
      );
    if (e instanceof RequestBodyError) return R.json({ error: e.message }, { status: e.status });
    if (e instanceof ImageValidationBusyError)
      return R.json(
        { error: e.message },
        { status: 503, headers: { 'Retry-After': String(e.retryAfterSeconds) } },
      );
    if (e instanceof ImageValidationCancelledError)
      return R.json({ error: 'Request cancelled' }, { status: 408 });
    if (e instanceof ImageValidationError) return R.json({ error: e.message }, { status: 400 });
    if (e instanceof AuthStateUnavailableError)
      return R.json(
        { error: 'Unable to verify or end this session. Please try again.' },
        { status: 503, headers: { 'Retry-After': '1' } },
      );
    return R.json({ error: publicActionError(e, 'Request failed') }, { status: 400 });
  } finally {
    deadline.dispose();
  }
}
