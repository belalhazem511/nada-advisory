// Cloudinary image hosting. Uploaded photos become CDN assets; SQL Server keeps
// only the returned link, so the app never writes to the server disk.
//
// Two calls are needed, both plain HTTPS with the account credentials:
//   POST   /v1_1/<cloud>/image/upload            signed upload
//   DELETE /v1_1/<cloud>/resources/image/upload  remove by public_id
//
// Config (env): CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.
// CLOUDINARY_SECRET is accepted as an alias for the API secret.
// CLOUDINARY_FOLDER names the folder inside the account (default: nada-advisory).
import { createHash } from 'node:crypto';

// jpg: Cloudinary may convert an upload to `.jpg`, so deletion must accept it.
const EXT = /\.(jpe?g|png|webp)$/i;
const UPLOAD_TIMEOUT = 60000;
const ADMIN_TIMEOUT = 30000;

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ cloudName: string, apiKey: string, apiSecret: string, folder: string }}
 */
export function cloudinaryConfig(env = process.env) {
  const clean = (value) => (typeof value === 'string' ? value.trim() : '');
  return {
    cloudName: clean(env.CLOUDINARY_CLOUD_NAME),
    apiKey: clean(env.CLOUDINARY_API_KEY) || clean(env.CLOUDINARY_KEY),
    apiSecret: clean(env.CLOUDINARY_API_SECRET) || clean(env.CLOUDINARY_SECRET),
    folder: clean(env.CLOUDINARY_FOLDER).replace(/^\/+|\/+$/g, '') || 'nada-advisory',
  };
}

/**
 * Env var names that still have no value.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string[]}
 */
export function missingCloudinary(env = process.env) {
  const config = cloudinaryConfig(env);
  const missing = [];
  if (!config.cloudName) missing.push('CLOUDINARY_CLOUD_NAME');
  if (!config.apiKey) missing.push('CLOUDINARY_API_KEY');
  if (!config.apiSecret) missing.push('CLOUDINARY_API_SECRET');
  return missing;
}

/** True for a full link (CDN asset) rather than an old disk reference. */
export function isCloudinaryUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

/**
 * Cloudinary public_id for a stored reference. Accepts a full CDN link or the
 * old `<uuid>.<ext>` file name, so old rows can still be deleted.
 * @param {string} reference
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string} '' when there is nothing usable
 */
export function publicIdFrom(reference, env = process.env) {
  const config = cloudinaryConfig(env);
  const value = String(reference || '').trim();
  if (!value) return '';
  let path = value.split('?')[0].split('#')[0];
  if (/^https?:\/\//i.test(path)) {
    const after = path.split('/upload/')[1] ?? path;
    path = after
      .split('/')
      .filter(Boolean)
      .filter((part) => !/^v\d+$/.test(part))
      .join('/');
  }
  const stem = path.replace(EXT, '');
  if (!stem) return '';
  if (stem.includes('/') || !config.folder) return stem;
  return `${config.folder}/${stem}`;
}

/**
 * @param {Record<string, string>} params
 * @param {string} secret
 * @returns {string}
 */
function signature(params, secret) {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return createHash('sha1').update(toSign + secret).digest('hex');
}

/**
 * Upload one image. Returns the public link and the Cloudinary id.
 * @param {string} fileName  `<uuid>.<ext>`; the GUID becomes the public_id
 * @param {Buffer} bytes
 * @param {string} contentType
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{ url: string, publicId: string, bytes: number }>}
 */
export async function uploadCloudImage(fileName, bytes, contentType, env = process.env) {
  const config = cloudinaryConfig(env);
  const missing = missingCloudinary(env);
  if (missing.length) {
    throw new Error(`Cloudinary is not configured. Set ${missing.join(', ')} in web/.env.`);
  }

  const publicId = String(fileName).replace(EXT, '');
  const params = {
    folder: config.folder,
    public_id: publicId,
    timestamp: String(Math.floor(Date.now() / 1000)),
  };
  const form = new FormData();
  form.set('file', `data:${contentType};base64,${Buffer.from(bytes).toString('base64')}`);
  form.set('api_key', config.apiKey);
  for (const [key, value] of Object.entries(params)) form.set(key, value);
  form.set('signature', signature(params, config.apiSecret));

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`,
    { method: 'POST', body: form, signal: AbortSignal.timeout(UPLOAD_TIMEOUT) },
  );
  const text = await response.text();
  /** @type {any} */
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!response.ok || !body?.secure_url) {
    const reason =
      (body && body.error && body.error.message) || text.slice(0, 200) || response.statusText;
    throw new Error(`Cloudinary upload failed (${response.status}): ${reason}`);
  }
  return {
    url: String(body.secure_url),
    publicId: String(body.public_id ?? publicId),
    bytes: Number(body.bytes ?? bytes.length),
  };
}

/**
 * Delete one image from Cloudinary. Missing assets count as deleted.
 * @param {string} reference  full link or old `<uuid>.<ext>` file name
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<boolean>}
 */
export async function destroyCloudImage(reference, env = process.env) {
  const config = cloudinaryConfig(env);
  const missing = missingCloudinary(env);
  if (missing.length) {
    console.warn(
      `[media] cannot delete ${reference}: set ${missing.join(', ')} in web/.env.`,
    );
    return false;
  }
  const publicId = publicIdFrom(reference, env);
  if (!publicId) return false;

  const auth = 'Basic ' + Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64');
  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/resources/image/upload?public_ids[]=${encodeURIComponent(publicId)}`,
    { method: 'DELETE', headers: { Authorization: auth }, signal: AbortSignal.timeout(ADMIN_TIMEOUT) },
  );
  const text = await response.text();
  /** @type {any} */
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!response.ok) {
    throw new Error(`Cloudinary delete failed (${response.status}): ${text.slice(0, 200)}`);
  }
  const result = body && body.deleted ? body.deleted[publicId] : undefined;
  return result === 'deleted' || result === 'not_found';
}

/**
 * Ask Cloudinary for the size of a stored image (used to fill MediaFile rows).
 * @param {string} url
 * @returns {Promise<number>} 0 when unknown
 */
export async function remoteImageSize(url) {
  try {
    const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
    if (!response.ok) return 0;
    const size = Number(response.headers.get('content-length'));
    return Number.isFinite(size) && size > 0 ? size : 0;
  } catch {
    return 0;
  }
}
