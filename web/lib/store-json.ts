// JSON-file driver (the original store). Kept as the fallback and for the
// existing tests: NADA_DATA_DIR or <cwd>/.nada-data/store.json.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Store } from './store-common';
import { MEDIA_NAME, mediaDir } from './media.mjs';
import { removeImage } from './media-files';

const root = process.env.NADA_DATA_DIR
  ? path.resolve(process.env.NADA_DATA_DIR)
  : path.join(process.cwd(), '.nada-data');
const file = path.join(root, 'store.json');
const empty = (): Store => ({ entries: [], copy: {}, media: {} });

export async function read(): Promise<Store> {
  try {
    const data = JSON.parse(await fs.readFile(file, 'utf8')) as Partial<Store>;
    return {
      ...empty(),
      ...data,
      entries: Array.isArray(data.entries) ? data.entries : [],
      copy: data.copy && typeof data.copy === 'object' ? data.copy : {},
      media: data.media && typeof data.media === 'object' ? data.media : {},
    };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    return empty();
  }
}

let queue: Promise<unknown> = Promise.resolve();

export function change<T>(fn: (s: Store) => T | Promise<T>): Promise<T> {
  const task = queue.then(async () => {
    const s = await read();
    const result = await fn(s);
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const tmp = file + '.' + randomUUID();
    await fs.writeFile(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
    await fs.rename(tmp, file);
    try {
      await fs.chmod(file, 0o600);
    } catch {}
    return result;
  });
  queue = task.catch(() => {});
  return task;
}

/**
 * Delete images that no assignment points at any more: the `replaced`
 * references dropped by a change, plus leftover files in <MEDIA_ROOT>/media
 * from the old disk layout. Files changed in the last minute are skipped: an
 * upload writes its file just before change() stores the reference.
 */
export async function pruneMedia(replaced: string[] = []): Promise<string[]> {
  const s = await read();
  const referenced = new Set<string>();
  for (const url of [...Object.values(s.visualImages ?? {}), ...Object.values(s.galleryPhotos ?? {}).flat()]) {
    referenced.add(String(url).split('/').pop() ?? '');
  }
  for (const name of Object.values(s.media ?? {})) referenced.add(String(name));

  const removed: string[] = [];
  const seen = new Set<string>();
  for (const reference of replaced) {
    const value = String(reference ?? '').trim();
    const name = value.split('/').pop() ?? '';
    const usable = /^https?:\/\//i.test(value) || MEDIA_NAME.test(name);
    if (!usable || seen.has(value) || referenced.has(name)) continue;
    seen.add(value);
    try {
      if (await removeImage(value)) removed.push(name || value);
    } catch (error) {
      console.error('[media] could not delete', value, (error as Error).message);
    }
  }

  const dir = mediaDir(process.env);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  for (const name of names) {
    if (referenced.has(name)) continue;
    const file = path.join(dir, name);
    try {
      const stat = await fs.stat(file);
      if (Date.now() - stat.mtimeMs < 60000) continue;
      await fs.unlink(file);
      removed.push(name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error('[media] could not delete', name, (error as Error).message);
      }
    }
  }
  return removed;
}
