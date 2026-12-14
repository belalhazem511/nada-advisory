import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MEDIA_NAME, contentTypeFor, mediaPath, mediaUrl } from '../../lib/media.mjs';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND_STATUS = {
  contact: ['New', 'In progress', 'Resolved'],
  tour: ['New', 'Contacted', 'Confirmed', 'Declined', 'Cancelled'],
  review: ['Pending', 'Published', 'Rejected', 'Draft'],
};
const DELIVERIES = ['Pending', 'Sent', 'Failed', 'Not configured', 'Not applicable'];
const MAX_SQL_INT = 2_147_483_647;

// JSON-only authentication state. It is recognized so current stores pass
// preflight, but it is never business data: the SQL destination keeps its own
// AuthState row and an import must not overwrite it. This is deliberately not
// authentication-state recovery; restoring an older backup requires advancing
// AuthState or rotating the signing secret before reopening traffic.
export const NON_IMPORTED_STORE_FIELDS = Object.freeze(['authState', 'authStateInitialized']);

export class ImportPreflightError extends Error {
  constructor(issues) {
    super(formatPreflightIssues(issues));
    this.name = 'ImportPreflightError';
    this.issues = issues;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Return a shallow copy without JSON-only authentication fields for the import plan. */
export function importableStore(store) {
  if (!isObject(store)) return store;
  const copy = { ...store };
  for (const field of NON_IMPORTED_STORE_FIELDS) delete copy[field];
  return copy;
}

const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

function parseMediaName(reference) {
  if (typeof reference !== 'string' || reference.length > 400 || !reference.trim()) return null;
  const candidate = reference.trim().split(/[?#]/, 1)[0].split(/[\\/]/).at(-1);
  return MEDIA_NAME.test(candidate) ? candidate : null;
}

function validateStoreShape(store, issues) {
  const issue = (field, code) => issues.push({ field, code });
  if (!isObject(store)) {
    issue('store', 'expected_object');
    return;
  }
  const storeFields = new Set([
    'entries', 'copy', 'media', 'galleryPhotos', 'removedPhotos', 'restoredPages',
    'visualCopy', 'visualImages', 'layouts',
  ]);
  Object.keys(store).forEach((field, index) => {
    if (NON_IMPORTED_STORE_FIELDS.includes(field)) return;
    if (!storeFields.has(field)) issue(`store[${index}]`, 'unsupported_field');
  });

  const arrays = ['entries'];
  const maps = [
    'copy', 'media', 'galleryPhotos', 'removedPhotos', 'restoredPages',
    'visualCopy', 'visualImages', 'layouts',
  ];
  for (const field of arrays) {
    if (own(store, field) && !Array.isArray(store[field])) issue(field, 'expected_array');
  }
  for (const field of maps) {
    if (own(store, field) && !isObject(store[field])) issue(field, 'expected_object');
  }
  const entries = Array.isArray(store.entries) ? store.entries : [];
  const ids = new Set();
  entries.forEach((entry, index) => {
    const prefix = `entries[${index}]`;
    if (!isObject(entry)) return issue(prefix, 'expected_object');
    const entryFields = new Set([
      'id', 'kind', 'name', 'showName', 'email', 'message', 'date', 'time', 'topic', 'status', 'created', 'delivery',
    ]);
    Object.keys(entry).forEach((field, fieldIndex) => {
      if (!entryFields.has(field)) issue(`${prefix}[${fieldIndex}]`, 'unsupported_field');
    });
    if (typeof entry.id !== 'string' || !GUID.test(entry.id)) issue(`${prefix}.id`, 'invalid_uuid');
    else if (ids.has(entry.id.toLowerCase())) issue(`${prefix}.id`, 'duplicate_identifier');
    else ids.add(entry.id.toLowerCase());

    if (!Object.hasOwn(KIND_STATUS, entry.kind)) issue(`${prefix}.kind`, 'unsupported_value');
    const bounded = [['name', 120], ['email', 254], ['topic', 150], ['status', 20], ['delivery', 20]];
    for (const [field, max] of bounded) {
      if (typeof entry[field] !== 'string') issue(`${prefix}.${field}`, 'expected_text');
      else if (entry[field].length > max) issue(`${prefix}.${field}`, 'exceeds_sql_length');
    }
    if (typeof entry.message !== 'string') issue(`${prefix}.message`, 'expected_text');
    if (typeof entry.date !== 'string') issue(`${prefix}.date`, 'expected_text');
    else if (entry.date && !validDate(entry.date)) issue(`${prefix}.date`, 'invalid_date');
    if (typeof entry.time !== 'string') issue(`${prefix}.time`, 'expected_text');
    else if (entry.time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(entry.time)) issue(`${prefix}.time`, 'invalid_time');
    if (typeof entry.created !== 'string' || !validSqlDateTime(entry.created)) issue(`${prefix}.created`, 'invalid_datetime');
    if (Object.hasOwn(KIND_STATUS, entry.kind) && !KIND_STATUS[entry.kind].includes(entry.status)) {
      issue(`${prefix}.status`, 'unsupported_value');
    }
    if (!DELIVERIES.includes(entry.delivery)) issue(`${prefix}.delivery`, 'unsupported_value');
    if (entry.showName !== undefined && entry.showName !== null && typeof entry.showName !== 'boolean') {
      issue(`${prefix}.showName`, 'expected_boolean_or_null');
    }
    if (entry.kind !== 'review' && entry.showName !== undefined && entry.showName !== null) {
      issue(`${prefix}.showName`, 'unsupported_for_entry_kind');
    }
  });

  for (const collection of ['copy', 'visualCopy']) {
    const values = isObject(store[collection]) ? store[collection] : {};
    Object.entries(values).forEach(([key, value], index) => {
      if (key.length > 350) issue(`${collection}[${index}].key`, 'exceeds_sql_length');
      if (typeof value !== 'string') issue(`${collection}[${index}].value`, 'expected_text');
    });
  }

  const mediaIds = new Map();
  const claimMedia = (reference, field) => {
    const name = parseMediaName(reference);
    if (!name) {
      issue(field, 'unsupported_media_reference');
      return null;
    }
    const id = name.slice(0, 36).toLowerCase();
    const previous = mediaIds.get(id);
    if (previous && previous !== name) issue(field, 'conflicting_media_extension');
    else mediaIds.set(id, name);
    return name;
  };

  Object.entries(isObject(store.media) ? store.media : {}).forEach(([slot, reference], index) => {
    if (!/^(?:[1-9]|1[0-9])$/.test(slot)) issue(`media[${index}].key`, 'unsupported_artwork_slot');
    claimMedia(reference, `media[${index}].value`);
  });
  for (const collection of ['visualImages']) {
    Object.entries(isObject(store[collection]) ? store[collection] : {}).forEach(([key, reference], index) => {
      if (key.length > 350) issue(`${collection}[${index}].key`, 'exceeds_sql_length');
      claimMedia(reference, `${collection}[${index}].value`);
    });
  }
  Object.entries(isObject(store.galleryPhotos) ? store.galleryPhotos : {}).forEach(([key, photos], index) => {
    if (key.length > 350) issue(`galleryPhotos[${index}].key`, 'exceeds_sql_length');
    if (!Array.isArray(photos)) {
      issue(`galleryPhotos[${index}].value`, 'expected_array');
      return;
    }
    const seen = new Set();
    photos.forEach((photo, photoIndex) => {
      const name = claimMedia(photo, `galleryPhotos[${index}].value[${photoIndex}]`);
      if (name && seen.has(name.slice(0, 36).toLowerCase())) {
        issue(`galleryPhotos[${index}].value[${photoIndex}]`, 'duplicate_media_reference');
      }
      if (name) seen.add(name.slice(0, 36).toLowerCase());
    });
  });
  Object.entries(isObject(store.removedPhotos) ? store.removedPhotos : {}).forEach(([key, values], index) => {
    if (key.length > 350) issue(`removedPhotos[${index}].key`, 'exceeds_sql_length');
    if (!Array.isArray(values)) return issue(`removedPhotos[${index}].value`, 'expected_array');
    const seen = new Set();
    values.forEach((value, valueIndex) => {
      if (typeof value !== 'string') issue(`removedPhotos[${index}].value[${valueIndex}]`, 'expected_text');
      else if (value.length > 40) issue(`removedPhotos[${index}].value[${valueIndex}]`, 'exceeds_sql_length');
      else if (seen.has(value)) issue(`removedPhotos[${index}].value[${valueIndex}]`, 'duplicate_value');
      else seen.add(value);
    });
  });
  Object.entries(isObject(store.restoredPages) ? store.restoredPages : {}).forEach(([page, value], index) => {
    if (page.length > 40) issue(`restoredPages[${index}].key`, 'exceeds_sql_length');
    if (typeof value !== 'boolean') issue(`restoredPages[${index}].value`, 'expected_boolean');
  });
  Object.entries(isObject(store.layouts) ? store.layouts : {}).forEach(([page, blocks], pageIndex) => {
    if (page.length > 40) issue(`layouts[${pageIndex}].key`, 'exceeds_sql_length');
    if (!Array.isArray(blocks)) {
      issue(`layouts[${pageIndex}].value`, 'expected_array');
      return;
    }
    const seen = new Set();
    blocks.forEach((block, index) => {
      const field = `layouts[${pageIndex}].value[${index}]`;
      if (!isObject(block)) return issue(field, 'expected_object');
      if (typeof block.id !== 'string' || !block.id) issue(`${field}.id`, 'expected_text');
      else if (block.id.length > 100) issue(`${field}.id`, 'exceeds_sql_length');
      else if (seen.has(block.id)) issue(`${field}.id`, 'duplicate_identifier');
      else seen.add(block.id);
      if (typeof block.type !== 'string') issue(`${field}.type`, 'expected_text');
      else if (block.type.length > 60) issue(`${field}.type`, 'exceeds_sql_length');
      if (typeof block.hidden !== 'boolean') issue(`${field}.hidden`, 'expected_boolean');
    });
  });
}

function validDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  if (year < 1 || month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= days[month - 1];
}

function validSqlDateTime(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/i.test(value) ||
    !validDate(value.slice(0, 10))
  ) return false;
  const date = new Date(value);
  const time = value.slice(11, 19).split(':').map(Number);
  return Number.isFinite(date.getTime()) && date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999 &&
    time[0] <= 23 && time[1] <= 59 && time[2] <= 59;
}

/** Detect duplicate object keys before JSON.parse silently keeps only the last value. */
export function hasDuplicateJsonObjectKeys(source) {
  let index = 0;
  const whitespace = () => { while (/\s/.test(source[index] ?? '')) index += 1; };
  const string = () => {
    if (source[index] !== '"') throw new SyntaxError('Invalid JSON string');
    const start = index++;
    while (index < source.length) {
      if (source[index] === '\\') index += 2;
      else if (source[index++] === '"') return JSON.parse(source.slice(start, index));
    }
    throw new SyntaxError('Invalid JSON string');
  };
  const value = () => {
    whitespace();
    if (source[index] === '"') { string(); return; }
    if (source[index] === '{') {
      index += 1;
      whitespace();
      const keys = new Set();
      if (source[index] === '}') { index += 1; return; }
      while (index < source.length) {
        whitespace();
        const key = string();
        if (keys.has(key)) throw new Error('duplicate_json_key');
        keys.add(key);
        whitespace();
        if (source[index++] !== ':') throw new SyntaxError('Invalid JSON object');
        value();
        whitespace();
        const separator = source[index++];
        if (separator === '}') return;
        if (separator !== ',') throw new SyntaxError('Invalid JSON object');
      }
      throw new SyntaxError('Invalid JSON object');
    }
    if (source[index] === '[') {
      index += 1;
      whitespace();
      if (source[index] === ']') { index += 1; return; }
      while (index < source.length) {
        value();
        whitespace();
        const separator = source[index++];
        if (separator === ']') return;
        if (separator !== ',') throw new SyntaxError('Invalid JSON array');
      }
      throw new SyntaxError('Invalid JSON array');
    }
    const primitive = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(source.slice(index));
    if (!primitive) throw new SyntaxError('Invalid JSON value');
    index += primitive[0].length;
  };
  try {
    value();
    whitespace();
    if (index !== source.length) throw new SyntaxError('Invalid JSON');
    return false;
  } catch (error) {
    if (error?.message === 'duplicate_json_key') return true;
    throw error;
  }
}

/** Validate all imported records and media without mutating source or target data. */
export async function preflightImport(store, { sourceMediaDir, targetEnv = process.env } = {}) {
  const issues = [];
  validateStoreShape(store, issues);
  if (!isObject(store)) return { issues, mediaHashes: new Map() };

  const references = new Map();
  const addReference = (reference, field) => {
    const name = parseMediaName(reference);
    if (name) references.set(name, field);
  };
  Object.entries(isObject(store.media) ? store.media : {}).forEach(([key, value], index) => addReference(value, `media[${index}].value`));
  Object.entries(isObject(store.visualImages) ? store.visualImages : {}).forEach(([key, value], index) => addReference(value, `visualImages[${index}].value`));
  Object.entries(isObject(store.galleryPhotos) ? store.galleryPhotos : {}).forEach(([key, values], index) => {
    if (Array.isArray(values)) values.forEach((value, item) => addReference(value, `galleryPhotos[${index}].value[${item}]`));
  });

  const sourceRoot = path.resolve(sourceMediaDir ?? '');
  let realSourceRoot;
  try {
    realSourceRoot = await fs.realpath(sourceRoot);
  } catch {
    if (references.size) issues.push({ field: 'media', code: 'source_directory_unavailable' });
  }
  const destinationRoot = path.dirname(mediaPath('00000000-0000-4000-8000-000000000000.jpeg', targetEnv));
  const mediaHashes = new Map();
  for (const [name, field] of references) {
    if (mediaUrl(name, targetEnv).length > 400) {
      issues.push({ field, code: 'media_url_exceeds_sql_length' });
      continue;
    }
    if (!realSourceRoot) break;
    const sourcePath = path.join(sourceRoot, name);
    let bytes;
    try {
      const stat = await fs.lstat(sourcePath);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        issues.push({ field, code: 'media_not_regular_file' });
        continue;
      }
      const realPath = await fs.realpath(sourcePath);
      if (path.dirname(realPath) !== realSourceRoot) {
        issues.push({ field, code: 'media_path_outside_source' });
        continue;
      }
      if (stat.size > MAX_SQL_INT) {
        issues.push({ field, code: 'media_exceeds_sql_byte_length' });
        continue;
      }
      bytes = await fs.readFile(sourcePath);
      if (bytes.length !== stat.size) {
        issues.push({ field, code: 'media_changed_during_preflight' });
        continue;
      }
    } catch {
      issues.push({ field, code: 'media_missing_or_unreadable' });
      continue;
    }
    mediaHashes.set(name, hash(bytes));

    try {
      const targetPath = path.join(destinationRoot, name);
      const targetStat = await fs.lstat(targetPath);
      if (!targetStat.isFile() || targetStat.isSymbolicLink()) {
        issues.push({ field, code: 'target_media_not_regular_file' });
        continue;
      }
      const targetBytes = await fs.readFile(targetPath);
      if (hash(targetBytes) !== hash(bytes)) issues.push({ field, code: 'target_media_conflict' });
    } catch (error) {
      if (error?.code !== 'ENOENT') issues.push({ field, code: 'target_media_unreadable' });
    }
  }
  return { issues, mediaHashes };
}

export function formatPreflightIssues(issues) {
  return `Import preflight rejected ${issues.length} issue(s):\n${issues
    .map(({ field, code }) => `- ${field}: ${code}`)
    .join('\n')}`;
}

/** Ensure a caller cannot begin persistence until every preflight check passes. */
export async function afterImportPreflight(store, options, continueImport) {
  const { issues, mediaHashes } = await preflightImport(store, options);
  if (issues.length) throw new ImportPreflightError(issues);
  return continueImport(mediaHashes);
}

/** Create an imported asset atomically without replacing a file another record may use. */
export async function writeImportedMedia(fileName, bytes, env = process.env) {
  const target = mediaPath(fileName, env);
  const temp = path.join(path.dirname(target), `.${fileName}.${randomUUID()}.import`);
  let handle;
  let tempCreated = false;
  try {
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    handle = await fs.open(temp, 'wx', 0o600);
    tempCreated = true;
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
    try {
      await fs.link(temp, target);
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const stat = await fs.lstat(target);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Import target media is not a regular file.');
      const current = await fs.readFile(target);
      if (hash(current) !== hash(bytes)) throw new Error('Import target media conflicts with an existing file.');
      return {
        fileName,
        contentType: contentTypeFor(fileName),
        byteLength: bytes.length,
        sha256: createHash('sha256').update(bytes).digest(),
        created: false,
      };
    }
    return {
      fileName,
      contentType: contentTypeFor(fileName),
      byteLength: bytes.length,
      sha256: createHash('sha256').update(bytes).digest(),
      created: true,
    };
  } finally {
    await handle?.close().catch(() => {});
    if (tempCreated) await fs.unlink(temp).catch(() => {});
  }
}
