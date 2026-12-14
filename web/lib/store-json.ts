// JSON-file driver (the original store). Kept as the fallback and for the
// existing tests: NADA_DATA_DIR or <cwd>/.nada-data/store.json.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Store } from './store-common';
import { SessionAuthorizationError } from './store-common';
import { OperationBusyError, OperationCancelledError } from './operation-gate.mjs';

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
let pendingChanges = 0;
// One active write plus at most eight waiting mutations keeps queued request
// closures and full-store rewrites bounded while preserving serialized writes.
const MAX_WAITING_CHANGES = 8;
const MAX_SESSION_VERSION = BigInt('9223372036854775807');
const SESSION_VERSION_RE = /^(0|[1-9]\d{0,18})$/;

function sessionVersionOf(store: Store): bigint {
  const value = store.authState?.sessionVersion;
  if (typeof value !== 'string' || !SESSION_VERSION_RE.test(value))
    throw new Error('Authentication state is missing or invalid.');
  const version = BigInt(value);
  if (version > MAX_SESSION_VERSION) throw new Error('Authentication state is missing or invalid.');
  return version;
}

function initialSessionVersion(): string {
  return (randomBytes(8).readBigUInt64BE() & MAX_SESSION_VERSION).toString();
}

export function change<T>(
  fn: (s: Store) => T | Promise<T>,
  signal?: AbortSignal,
  expectedSessionVersion?: string,
): Promise<T> {
  if (signal?.aborted) return Promise.reject(new OperationCancelledError());
  if (pendingChanges >= MAX_WAITING_CHANGES + 1) return Promise.reject(new OperationBusyError());
  pendingChanges += 1;
  const task = queue
    .then(async () => {
      // The queue wait is over. A request cancelled while waiting must not
      // begin a write; once the mutation starts, it runs to atomic completion.
      if (signal?.aborted) throw new OperationCancelledError();
      const s = await read();
      if (expectedSessionVersion !== undefined) {
        try {
          if (s.authStateInitialized !== true || sessionVersionOf(s).toString() !== expectedSessionVersion)
            throw new SessionAuthorizationError();
        } catch (error) {
          if (error instanceof SessionAuthorizationError) throw error;
          throw new Error('Authentication state is missing or invalid.');
        }
      }
      const result = await fn(s);
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      const tmp = file + '.' + randomUUID();
      try {
        await fs.writeFile(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
        await fs.rename(tmp, file);
      } catch (error) {
        await fs.unlink(tmp).catch(() => {});
        throw error;
      }
      try {
        await fs.chmod(file, 0o600);
      } catch {}
      return result;
    })
    .finally(() => {
      pendingChanges -= 1;
    });
  queue = task.catch(() => {});
  return task;
}

/** Initialize legacy JSON stores once, within the existing serialized atomic write queue. */
export async function getSessionVersion(): Promise<string> {
  let store = await read();
  if (store.authState === undefined) {
    // A missing state is migratable only before this store has recorded that
    // session state was initialized. Once marked, absence must fail closed.
    if (store.authStateInitialized === true) throw new Error('Authentication state is missing or invalid.');
    if (store.authStateInitialized !== undefined)
      throw new Error('Authentication state is missing or invalid.');
    await change((current) => {
      if (current.authState === undefined && current.authStateInitialized === undefined) {
        current.authState = { sessionVersion: initialSessionVersion() };
        current.authStateInitialized = true;
      } else {
        if (current.authState === undefined || current.authStateInitialized !== undefined && current.authStateInitialized !== true)
          throw new Error('Authentication state is missing or invalid.');
        sessionVersionOf(current);
        current.authStateInitialized = true;
      }
    });
    store = await read();
  } else {
    sessionVersionOf(store);
    if (store.authStateInitialized !== true) {
      if (store.authStateInitialized !== undefined)
        throw new Error('Authentication state is missing or invalid.');
      await change((current) => {
        if (current.authState === undefined) throw new Error('Authentication state is missing or invalid.');
        sessionVersionOf(current);
        current.authStateInitialized = true;
      });
      store = await read();
    }
  }
  if (store.authStateInitialized !== true) throw new Error('Authentication state is missing or invalid.');
  return sessionVersionOf(store).toString();
}

/** Increment the persistent JSON session version before logout is acknowledged. */
export function revokeSessions(): Promise<void> {
  return change((store) => {
    const version = sessionVersionOf(store);
    if (version >= MAX_SESSION_VERSION) throw new Error('Authentication state is exhausted.');
    store.authState!.sessionVersion = (version + BigInt(1)).toString();
  });
}

/**
 * Automatic orphan deletion is deferred. A local reference can be restored
 * after a snapshot check, so retain legacy files until cleanup can coordinate
 * with all writers through a durable write barrier.
 */
export async function pruneMedia(_replaced: string[] = []): Promise<string[]> {
  return [];
}
