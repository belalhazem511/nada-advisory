import type { Store } from './store-common';

const GUID_IMAGE =
  /^(?:https?:\/\/[^/]+)?(?:\/[^/]+)*\/?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpe?g|png|webp)$/i;

function requireString(value: unknown, label: string, max?: number) {
  if (typeof value !== 'string') throw new Error(`Invalid store data: ${label} must be text.`);
  if (max !== undefined && value.length > max) {
    throw new Error(`Invalid store data: ${label} exceeds the SQL limit of ${max} characters.`);
  }
}

function requireKey(key: string, label: string, max: number) {
  requireString(key, `${label} key`, max);
}

function validCalendarDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= days[month - 1];
}

function requireImage(reference: unknown, label: string) {
  requireString(reference, label, 400);
  const value = (reference as string).trim();
  if (!value || !GUID_IMAGE.test(value)) {
    throw new Error(`Invalid store data: ${label} is not a supported registered image reference.`);
  }
}

function imageIdentity(reference: string) {
  const fileName = reference.split('/').pop()!.toLowerCase();
  const match = /^([0-9a-f-]{36})\.(jpe?g|png|webp)$/.exec(fileName)!;
  const extension = match[2] === 'jpg' ? 'jpeg' : match[2];
  return { id: match[1], fileName: `${match[1]}.${extension}` };
}

/** Reject data that SQL Server would truncate, coerce, or reject on persistence. */
export function validateSqlStore(store: Store) {
  const mediaNames = new Map<string, string>();
  const claimImage = (reference: string, label: string) => {
    const { id, fileName } = imageIdentity(reference);
    const existing = mediaNames.get(id);
    if (existing && existing !== fileName) {
      throw new Error(
        `Invalid store data: ${label} uses a different file extension for an existing media ID.`,
      );
    }
    mediaNames.set(id, fileName);
  };

  const entryIds = new Set<string>();
  for (const [index, entry] of store.entries.entries()) {
    const label = `entries[${index}]`;
    requireString(entry.id, `${label}.id`, 36);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.id)) {
      throw new Error(`Invalid store data: ${label}.id must be a UUID.`);
    }
    const normalizedId = entry.id.toLowerCase();
    if (entryIds.has(normalizedId))
      throw new Error(`Invalid store data: duplicate entry id ${entry.id}.`);
    entryIds.add(normalizedId);
    if (!['contact', 'tour', 'review'].includes(entry.kind)) {
      throw new Error(`Invalid store data: ${label}.kind is unsupported.`);
    }
    requireString(entry.name, `${label}.name`, 120);
    requireString(entry.email, `${label}.email`, 254);
    requireString(entry.message, `${label}.message`);
    requireString(entry.topic, `${label}.topic`, 150);
    requireString(entry.status, `${label}.status`, 20);
    requireString(entry.delivery, `${label}.delivery`, 20);
    requireString(entry.date, `${label}.date`);
    requireString(entry.time, `${label}.time`);
    if (entry.date && !validCalendarDate(entry.date)) {
      throw new Error(`Invalid store data: ${label}.date must be a valid YYYY-MM-DD date.`);
    }
    if (entry.time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(entry.time)) {
      throw new Error(`Invalid store data: ${label}.time must be a valid HH:mm time.`);
    }
    requireString(entry.created, `${label}.created`);
    const created = new Date(entry.created);
    if (
      !Number.isFinite(created.getTime()) ||
      created.getUTCFullYear() < 1 ||
      created.getUTCFullYear() > 9999
    ) {
      throw new Error(`Invalid store data: ${label}.created must be a valid SQL datetime.`);
    }
  }

  for (const [collection, map] of [
    ['copy', store.copy],
    ['visualCopy', store.visualCopy ?? {}],
  ] as const) {
    for (const [key, value] of Object.entries(map)) {
      requireKey(key, collection, 350);
      requireString(value, `${collection}[${key}]`);
    }
  }

  for (const [collection, map] of [
    ['media', store.media],
    ['visualImages', store.visualImages ?? {}],
  ] as const) {
    for (const [key, reference] of Object.entries(map)) {
      requireKey(key, collection, collection === 'media' ? 2 : 350);
      requireImage(reference, `${collection}[${key}]`);
      if (collection === 'media' && !/^(?:[1-9]|1[0-9])$/.test(key)) {
        throw new Error(`Invalid store data: media slot ${key} is unsupported.`);
      }
      claimImage(reference, `${collection}[${key}]`);
    }
  }

  for (const [key, photos] of Object.entries(store.galleryPhotos ?? {})) {
    requireKey(key, 'galleryPhotos', 350);
    const seen = new Set<string>();
    for (const [index, reference] of photos.entries()) {
      requireImage(reference, `galleryPhotos[${key}][${index}]`);
      const { id } = imageIdentity(reference);
      claimImage(reference, `galleryPhotos[${key}][${index}]`);
      if (seen.has(id)) {
        throw new Error(`Invalid store data: galleryPhotos[${key}] contains a duplicate image.`);
      }
      seen.add(id);
    }
  }

  for (const [key, sources] of Object.entries(store.removedPhotos ?? {})) {
    requireKey(key, 'removedPhotos', 350);
    const seen = new Set<string>();
    for (const source of sources) {
      requireString(source, `removedPhotos[${key}] source`, 40);
      if (seen.has(source))
        throw new Error(`Invalid store data: removedPhotos[${key}] contains a duplicate source.`);
      seen.add(source);
    }
  }

  for (const page of Object.keys(store.restoredPages ?? {})) requireKey(page, 'restoredPages', 40);

  for (const [page, blocks] of Object.entries(store.layouts ?? {})) {
    requireKey(page, 'layouts', 40);
    const ids = new Set<string>();
    for (const [index, block] of blocks.entries()) {
      const label = `layouts[${page}][${index}]`;
      requireString(block.id, `${label}.id`, 100);
      requireString(block.type, `${label}.type`, 60);
      if (typeof block.hidden !== 'boolean') {
        throw new Error(`Invalid store data: ${label}.hidden must be boolean.`);
      }
      if (ids.has(block.id))
        throw new Error(`Invalid store data: ${label}.id is duplicated on the page.`);
      ids.add(block.id);
    }
  }
}
