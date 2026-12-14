import sql from 'mssql';
import { logSafeError } from '../safe-logging.mjs';

const SCHEMA_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

/** Connection string from the environment. Never log its value. */
export function connectionString(): string {
  const value = process.env.DATABASE_CONNECTION_STRING?.trim();
  if (!value) {
    throw new Error('DATABASE_CONNECTION_STRING is not set. Put it in web/.env.local (server-side only).');
  }
  return value;
}

/** Schema holding the app tables. Must be a plain identifier. */
export function schemaName(): string {
  const value = (process.env.DB_SCHEMA || 'dbo').trim();
  if (!SCHEMA_RE.test(value)) throw new Error(`Invalid DB_SCHEMA: ${value}`);
  return value;
}

type SqlGlobals = typeof globalThis & {
  __nadaSqlPool?: Promise<sql.ConnectionPool>;
};

const sqlGlobals = globalThis as SqlGlobals;

/**
 * One pool per process. Kept on globalThis because Next's dev reload would
 * otherwise open a new pool on every edit and exhaust SQL Server connections.
 */
export function getPool(): Promise<sql.ConnectionPool> {
  sqlGlobals.__nadaSqlPool ??= sql
    .connect(connectionString())
    .then((pool) => {
      pool.on('error', (error) => logSafeError('sql', 'pool', error));
      return pool;
    })
    .catch((error: unknown) => {
      // Allow a later request to retry instead of caching the failure forever.
      sqlGlobals.__nadaSqlPool = undefined;
      throw error;
    });
  return sqlGlobals.__nadaSqlPool;
}

/** Close and forget the pool (tests, scripts, shutdown). */
export async function resetPool(): Promise<void> {
  const pending = sqlGlobals.__nadaSqlPool;
  sqlGlobals.__nadaSqlPool = undefined;
  if (!pending) return;
  try {
    await (await pending).close();
  } catch {
    // Already closed or never connected - nothing to do.
  }
}

/** Cheap startup/health probe. Contains no secrets. */
export async function describeConnection(): Promise<{ database: string; login: string; version: string }> {
  const pool = await getPool();
  const result = await pool
    .request()
    .query('SELECT DB_NAME() AS [database], SUSER_SNAME() AS [login], @@VERSION AS [version]');
  return result.recordset[0] as { database: string; login: string; version: string };
}
