// Uploaded image files live on the server's persistent disk (MEDIA_ROOT/media).
// The database stores only metadata, so nothing here touches SQL Server.
import { deleteMedia, mediaRoot, readMedia, writeMedia } from './media.mjs';

/**
 * Write one image and return its GUID file name. Throws a clear error when the
 * folder is not writable (read-only host, wrong MEDIA_ROOT, missing volume).
 */
export async function saveImage(fileName: string, bytes: Buffer): Promise<string> {
  try {
    await writeMedia(fileName, bytes);
    return fileName;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (
      code === 'EROFS' ||
      code === 'EACCES' ||
      code === 'EPERM' ||
      code === 'ENOENT' ||
      code === 'ENOTDIR' ||
      code === 'EEXIST' ||
      code === 'ENOSPC'
    ) {
      throw new Error(
        `Image storage is not writable at ${mediaRoot()}. Point MEDIA_ROOT at a persistent folder on this server.`,
      );
    }
    throw error;
  }
}

/** Remove a file after a failed save. Never throws. */
export async function discardImage(fileName: string): Promise<void> {
  try {
    await deleteMedia(fileName);
  } catch (error) {
    console.error('[media] could not remove', fileName, error instanceof Error ? error.message : error);
  }
}

export { readMedia };
