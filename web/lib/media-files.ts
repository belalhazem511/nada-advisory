// Uploaded photos live on Cloudinary. SQL Server stores only the returned link,
// so nothing here writes to the server disk and it works on Vercel.
import { contentTypeFor, deleteMedia } from './media.mjs';
import {
  CloudinaryBusyError,
  destroyCloudImage,
  isCloudinaryUrl,
  uploadCloudImage,
} from './cloudinary.mjs';
import { logSafeError } from './safe-logging.mjs';

/**
 * Upload one image and return its public CDN link.
 * Throws a clear error when Cloudinary is not configured or refuses the file.
 */
export async function saveImage(
  fileName: string,
  bytes: Buffer,
  signal?: AbortSignal,
): Promise<string> {
  try {
    const uploaded = await uploadCloudImage(
      fileName,
      bytes,
      contentTypeFor(fileName),
      process.env,
      signal,
    );
    return uploaded.url;
  } catch (error) {
    if (error instanceof CloudinaryBusyError) throw error;
    // A client disconnect or the request deadline must stay a 408, not become a
    // generic provider error. Route handlers map these names to HTTP 408.
    if (
      error instanceof Error &&
      (error.name === 'AbortError' ||
        error.name === 'TimeoutError' ||
        error.name === 'RequestTimeoutError' ||
        error.name === 'OperationCancelledError')
    )
      throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (/not configured/i.test(message)) {
      throw new Error(`${message} Photos cannot be stored without it.`);
    }
    throw new Error(`Could not store the photo on Cloudinary. ${message}`);
  }
}

/**
 * Remove one stored image: a CDN asset, or a file from the old disk layout.
 * Returns false when there was nothing to remove.
 */
export async function removeImage(reference: string): Promise<boolean> {
  const value = String(reference || '').trim();
  if (!value) return false;
  if (isCloudinaryUrl(value)) return destroyCloudImage(value);
  return deleteMedia(value);
}

/** Remove the image of a failed save. Never throws. */
export async function discardImage(reference: string): Promise<void> {
  try {
    await removeImage(reference);
  } catch (error) {
    logSafeError('media', 'discard image', error);
  }
}

export { readMedia } from './media.mjs';
