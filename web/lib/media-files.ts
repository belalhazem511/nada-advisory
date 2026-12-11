// Uploaded photos live on Cloudinary. SQL Server stores only the returned link,
// so nothing here writes to the server disk and it works on Vercel.
import { contentTypeFor, deleteMedia } from './media.mjs';
import { destroyCloudImage, isCloudinaryUrl, uploadCloudImage } from './cloudinary.mjs';

/**
 * Upload one image and return its public CDN link.
 * Throws a clear error when Cloudinary is not configured or refuses the file.
 */
export async function saveImage(fileName: string, bytes: Buffer): Promise<string> {
  try {
    const uploaded = await uploadCloudImage(fileName, bytes, contentTypeFor(fileName));
    return uploaded.url;
  } catch (error) {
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
    console.error(
      '[media] could not remove',
      reference,
      error instanceof Error ? error.message : error,
    );
  }
}

export { readMedia } from './media.mjs';
