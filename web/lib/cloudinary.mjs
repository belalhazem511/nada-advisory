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
import { isIP } from 'node:net';
import { getProcessOperationGate, OperationBusyError } from './operation-gate.mjs';

// jpg: Cloudinary may convert an upload to `.jpg`, so deletion must accept it.
const EXT = /\.(jpe?g|png|webp)$/i;
const UPLOAD_TIMEOUT = 60000;
const ADMIN_TIMEOUT = 30000;
const CLOUDINARY_GATE = getProcessOperationGate('cloudinary-http', 2, 1);
export { OperationBusyError as CloudinaryBusyError };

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
 * Check whether a media URL is an approved destination for server-side HEAD
 * requests. Cloudinary's standard delivery host is bound to the configured
 * cloud name. Other HTTPS delivery hosts must be listed explicitly.
 *
 * @param {string} value
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {boolean}
 */
export function isTrustedMediaUrl(value, env = process.env) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    isIP(url.hostname) ||
    url.hostname === 'localhost' ||
    url.hostname.endsWith('.localhost') ||
    url.hostname.endsWith('.local')
  )
    return false;

  const { cloudName } = cloudinaryConfig(env);
  if (url.hostname === 'res.cloudinary.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    return Boolean(
      cloudName &&
      !url.port &&
      parts[0] === cloudName &&
      parts[1] === 'image' &&
      parts[2] === 'upload',
    );
  }

  const configuredOrigins = String(env.CLOUDINARY_DELIVERY_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return configuredOrigins.some((origin) => {
    try {
      const allowed = new URL(origin);
      return (
        allowed.protocol === 'https:' &&
        !allowed.username &&
        !allowed.password &&
        allowed.pathname === '/' &&
        !allowed.search &&
        !allowed.hash &&
        !isIP(allowed.hostname) &&
        allowed.hostname !== 'localhost' &&
        !allowed.hostname.endsWith('.localhost') &&
        !allowed.hostname.endsWith('.local') &&
        allowed.origin === url.origin
      );
    } catch {
      return false;
    }
  });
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
  return createHash('sha1')
    .update(toSign + secret)
    .digest('hex');
}

/**
 * Upload one image. Returns the public link and the Cloudinary id.
 * @param {string} fileName  `<uuid>.<ext>`; the GUID becomes the public_id
 * @param {Buffer} bytes
 * @param {string} contentType
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{ url: string, publicId: string, bytes: number }>}
 */
export async function uploadCloudImage(fileName, bytes, contentType, env = process.env, signal) {
  const config = cloudinaryConfig(env);
  const missing = missingCloudinary(env);
  if (missing.length) {
    throw new Error(`Cloudinary is not configured. Set ${missing.join(', ')} in web/.env.`);
  }

  const release = await CLOUDINARY_GATE.acquire(signal);
  try {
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

    const timeout = AbortSignal.timeout(UPLOAD_TIMEOUT);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`,
      { method: 'POST', body: form, signal: requestSignal },
    );
    const text = await readLimitedText(response, 64 * 1024);
    /** @type {any} */
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    if (!response.ok || !body?.secure_url) {
      const error = new Error(`Cloudinary upload failed (${response.status}).`);
      error.code = 'ECLOUDINARY_HTTP';
      error.status = response.status;
      throw error;
    }
    return {
      url: String(body.secure_url),
      publicId: String(body.public_id ?? publicId),
      bytes: Number(body.bytes ?? bytes.length),
    };
  } finally {
    release();
  }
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
    console.warn('[media] Cloudinary deletion skipped: required configuration is missing.', {
      missing,
    });
    return false;
  }
  const publicId = publicIdFrom(reference, env);
  if (!publicId) return false;

  const release = await CLOUDINARY_GATE.acquire();
  try {
    const auth = 'Basic ' + Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64');
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/resources/image/upload?public_ids[]=${encodeURIComponent(publicId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(ADMIN_TIMEOUT),
      },
    );
    const text = await readLimitedText(response, 64 * 1024);
    /** @type {any} */
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    if (!response.ok) {
      const error = new Error(`Cloudinary delete failed (${response.status}).`);
      error.code = 'ECLOUDINARY_HTTP';
      error.status = response.status;
      throw error;
    }
    const result = body && body.deleted ? body.deleted[publicId] : undefined;
    return result === 'deleted' || result === 'not_found';
  } finally {
    release();
  }
}

async function readLimitedText(response, maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Cloudinary response exceeded the allowed size.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Ask Cloudinary for the size of a stored image (used to fill MediaFile rows).
 * @param {string} url
 * @returns {Promise<number>} 0 when unknown
 */
export async function remoteImageSize(url, env = process.env) {
  if (!isTrustedMediaUrl(url, env)) return 0;
  const release = CLOUDINARY_GATE.tryAcquire();
  if (!release) return 0;
  try {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return 0;
    const size = Number(response.headers.get('content-length'));
    return Number.isFinite(size) && size > 0 ? size : 0;
  } catch {
    return 0;
  } finally {
    release();
  }
}

/**
 * Check a trusted delivery URL without following redirects. `null` means the
 * provider response was ambiguous and must not be treated as confirmed absent.
 * @param {string} url
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<boolean | null>}
 */
export async function remoteImageExists(url, env = process.env) {
  if (!isTrustedMediaUrl(url, env)) return null;
  const release = CLOUDINARY_GATE.tryAcquire();
  if (!release) return null;
  try {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) return true;
    if (response.status === 404) return false;
    return null;
  } catch {
    return null;
  } finally {
    release();
  }
}
