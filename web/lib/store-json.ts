// JSON-file driver (the original store). Kept as the fallback and for the
// existing tests: NADA_DATA_DIR or <cwd>/.nada-data/store.json.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Store } from './store-common';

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

export const dataRoot = root;
