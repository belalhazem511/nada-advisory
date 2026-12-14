// Media files live on the server's filesystem; SQL Server only stores metadata.
// This module is plain JS so both the Next app (via lib/media.d.mts) and the
// migration scripts can use the exact same rules.
//
// Layout: <MEDIA_ROOT>/media/<uuid>.<ext> - one flat folder shared by artwork
// and uploads, on the host's persistent disk. MEDIA_ROOT defaults to
// <cwd>/.media; set it to a mounted volume outside the deployment folder.
// MediaFile.Root records provenance only; it is not a path.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

// <uuid>.<ext> - the GUID is the MediaFile.Id, the extension is the format.
export const MEDIA_NAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpeg|png|webp)$/;

const MEDIA_DIR = 'media';
const MIME_BY_EXT = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const EXT_BY_MIME = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };

/**
 * Base media root. Defaults to <cwd>/.media, override with MEDIA_ROOT.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function mediaRoot(env = process.env) {
  const configured = typeof env.MEDIA_ROOT === 'string' ? env.MEDIA_ROOT.trim() : '';
  return path.resolve(configured || path.join(process.cwd(), '.media'));
}

/**
 * The single folder holding image files: <MEDIA_ROOT>/media.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function mediaDir(env = process.env) {
  return path.join(mediaRoot(env), MEDIA_DIR);
}

/**
 * @param {string} fileName
 * @returns {string}
 */
export function assertMediaName(fileName) {
  if (typeof fileName !== 'string' || !MEDIA_NAME.test(fileName)) {
    throw new Error(`Invalid media file name: ${String(fileName)}`);
  }
  return fileName;
}

/**
 * @param {string} fileName
 * @returns {string}
 */
export function contentTypeFor(fileName) {
  const ext = path.extname(assertMediaName(fileName)).slice(1);
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

/**
 * @param {string} mime
 * @returns {'jpeg' | 'png' | 'webp'}
 */
export function extForMime(mime) {
  const ext = EXT_BY_MIME[mime];
  if (!ext) throw new Error(`Unsupported image type: ${String(mime)}`);
  return ext;
}

/** Reject malformed or non-canonical base64 before Buffer's permissive decoder. */
export function isCanonicalBase64(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return false;
  const unpadded = value.replace(/=+$/, '');
  const padding = value.length - unpadded.length;
  const remainder = unpadded.length % 4;
  if (remainder === 1) return false;
  const expectedPadding = (4 - remainder) % 4;
  if (padding !== 0 && padding !== expectedPadding) return false;
  if (remainder === 2)
    return (
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.indexOf(unpadded.at(-1)) %
        16 ===
      0
    );
  if (remainder === 3)
    return (
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.indexOf(unpadded.at(-1)) %
        4 ===
      0
    );
  return true;
}

/**
 * Resolved path for one file. Rejects bad names and any path that would escape
 * the media folder.
 * @param {string} fileName
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function mediaPath(fileName, env = process.env) {
  const dir = mediaDir(env);
  const file = path.join(dir, assertMediaName(fileName));
  if (path.dirname(file) !== dir) throw new Error('Invalid media path');
  return file;
}

/**
 * Public URL. Set MEDIA_URL_BASE to move serving to nginx/CDN/object storage.
 * @param {string} fileName
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function mediaUrl(fileName, env = process.env) {
  const base =
    typeof env.MEDIA_URL_BASE === 'string' ? env.MEDIA_URL_BASE.trim().replace(/\/+$/, '') : '';
  return `${base}/api/visual-media/${assertMediaName(fileName)}`;
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<void>}
 */
export async function ensureMediaRoot(env = process.env) {
  await fs.mkdir(mediaDir(env), { recursive: true, mode: 0o700 });
}

/**
 * Write atomically: temp file, fsync, rename.
 * @param {string} fileName
 * @param {Buffer} bytes
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{fileName: string, contentType: string, byteLength: number, sha256: Buffer}>}
 */
export async function writeMedia(fileName, bytes, env = process.env) {
  const target = mediaPath(fileName, env);
  const temp = path.join(path.dirname(target), `.${fileName}.part`);
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  let handle;
  try {
    handle = await fs.open(temp, 'w', 0o600);
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle?.close();
  }
  await fs.rename(temp, target);
  return {
    fileName,
    contentType: contentTypeFor(fileName),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest(),
  };
}

/**
 * @param {string} fileName
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<Buffer | null>} null when the file is missing
 */
export async function readMedia(fileName, env = process.env) {
  try {
    return await fs.readFile(mediaPath(fileName, env));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * @param {string} fileName
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<boolean>} false when it was already gone
 */
export async function deleteMedia(fileName, env = process.env) {
  try {
    await fs.unlink(mediaPath(fileName, env));
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

/**
 * Size and hash of the file on disk, for drift checks.
 * @param {string} fileName
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{byteLength: number, sha256: Buffer} | null>}
 */
export async function inspectMedia(fileName, env = process.env) {
  try {
    const file = mediaPath(fileName, env);
    const [stat, bytes] = await Promise.all([fs.stat(file), fs.readFile(file)]);
    return { byteLength: stat.size, sha256: createHash('sha256').update(bytes).digest() };
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}
