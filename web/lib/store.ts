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
import { cookies } from 'next/headers';
import type { Store } from './store-common';
import { mergePerspectives } from './merge-perspectives';
import { applyClientRevisions } from './client-revisions';
import {
  AuthStateUnavailableError,
  configured,
  createSessionToken,
  PersistenceUncertainError,
  SessionAuthorizationError,
  verifiedSessionVersion,
} from './store-common';
import { logSafeError } from './safe-logging.mjs';

function useSqlServer(): boolean {
  const driver = (process.env.STORE_DRIVER || '').trim().toLowerCase();
  if (!driver) return Boolean(process.env.DATABASE_CONNECTION_STRING?.trim());
  if (driver === 'sqlserver' || driver === 'sql' || driver === 'mssql') return true;
  if (driver === 'json') return false;
  throw new Error(`Unknown STORE_DRIVER "${driver}". Use "sqlserver" or "json".`);
}

const useSql = useSqlServer();

export async function read(): Promise<Store> {
  return applyClientRevisions(mergePerspectives(await (useSql ? sqlStore.read() : jsonStore.read())));
}

export function change<T>(
  fn: (s: Store) => T | Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const merged = (s: Store) => fn(applyClientRevisions(mergePerspectives(s)));
  return useSql ? sqlStore.change(merged, signal) : jsonStore.change(merged, signal);
}

/** Persist a privileged mutation only if its cookie version is current at commit time. */
export async function changeAuthorized<T>(
  fn: (s: Store) => T | Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!configured()) throw new SessionAuthorizationError();
  let tokenVersion: string | null = null;
  try {
    const value = (await cookies()).get('nada_admin')?.value || '';
    tokenVersion = verifiedSessionVersion(value);
  } catch {
    throw new SessionAuthorizationError();
  }
  if (tokenVersion === null) throw new SessionAuthorizationError();
  const merged = (s: Store) => fn(applyClientRevisions(mergePerspectives(s)));
  try {
    return await (useSql
      ? sqlStore.change(merged, signal, tokenVersion)
      : jsonStore.change(merged, signal, tokenVersion));
  } catch (error) {
    if (error instanceof SessionAuthorizationError) throw error;
    if (error instanceof Error && error.message === 'Authentication state is missing or invalid.')
      throw new AuthStateUnavailableError();
    if (error instanceof Error && error.message === 'Authentication state is unavailable.') {
      logSafeError('auth', 'session state read before write', error);
      throw new AuthStateUnavailableError();
    }
    throw error;
  }
}

/**
 * Automatic orphan deletion is currently disabled: a resource can become
 * referenced after an orphan snapshot. Drivers retain files and registry rows
 * until cleanup can coordinate with all reference writers safely.
 */
export function pruneUnusedMedia(replaced: string[] = []): Promise<string[]> {
  return useSql ? sqlStore.pruneMedia() : jsonStore.pruneMedia(replaced);
}

async function currentSessionVersion(): Promise<string> {
  try {
    return await (useSql ? sqlStore.getSessionVersion() : jsonStore.getSessionVersion());
  } catch (error) {
    logSafeError('auth', 'session state read', error);
    throw new AuthStateUnavailableError();
  }
}

export async function session(): Promise<string> {
  if (!configured()) throw new AuthStateUnavailableError();
  return createSessionToken(await currentSessionVersion());
}

export async function authorized(): Promise<boolean> {
  if (!configured()) return false;
  try {
    const value = (await cookies()).get('nada_admin')?.value || '';
    const tokenVersion = verifiedSessionVersion(value);
    if (tokenVersion === null) return false;
    return tokenVersion === (await currentSessionVersion());
  } catch {
    // Authentication-state outages fail closed; the public page projection
    // remains available without serializing owner-only data.
    return false;
  }
}

export async function revokeSessions(): Promise<void> {
  try {
    await (useSql ? sqlStore.revokeSessions() : jsonStore.revokeSessions());
  } catch (error) {
    if (error instanceof PersistenceUncertainError) throw error;
    logSafeError('auth', 'session revocation', error);
    throw new AuthStateUnavailableError();
  }
}

export * from './store-common';
