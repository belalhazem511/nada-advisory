// Public store entry point. Routes and components import from here and stay
// unaware of which driver is active.
//
//   STORE_DRIVER=sqlserver  -> SQL Server (lib/store-sql.ts)
//   STORE_DRIVER=json       -> JSON file (lib/store-json.ts)
//
// Unset: SQL Server when DATABASE_CONNECTION_STRING is configured, otherwise the
// JSON file, so local/test runs without a database behave exactly as before.
import * as jsonStore from './store-json';
import * as sqlStore from './store-sql';
import type { Store } from './store-common';
import { mergePerspectives } from './merge-perspectives';

function useSqlServer(): boolean {
  const driver = (process.env.STORE_DRIVER || '').trim().toLowerCase();
  if (!driver) return Boolean(process.env.DATABASE_CONNECTION_STRING?.trim());
  if (driver === 'sqlserver' || driver === 'sql' || driver === 'mssql') return true;
  if (driver === 'json') return false;
  throw new Error(`Unknown STORE_DRIVER "${driver}". Use "sqlserver" or "json".`);
}

const useSql = useSqlServer();

export async function read(): Promise<Store> {
  return mergePerspectives(await (useSql ? sqlStore.read() : jsonStore.read()));
}

export function change<T>(fn: (s: Store) => T | Promise<T>): Promise<T> {
  const merged = (s: Store) => fn(mergePerspectives(s));
  return useSql ? sqlStore.change(merged) : jsonStore.change(merged);
}

/**
 * Delete images that nothing references any more. `replaced` lists the old
 * references a change dropped; the JSON driver has no registry to scan, so it
 * needs them. The SQL driver finds every unreferenced row by itself.
 */
export function pruneUnusedMedia(replaced: string[] = []): Promise<string[]> {
  return useSql ? sqlStore.pruneMedia() : jsonStore.pruneMedia(replaced);
}

export * from './store-common';
