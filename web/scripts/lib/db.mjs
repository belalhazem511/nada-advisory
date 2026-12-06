// Shared helpers for the db:* scripts. Plain ESM so it runs with bare node,
// no TypeScript build step required before a migration.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sql from 'mssql';

/** web/ - scripts live in web/scripts (or web/scripts/lib). */
export const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const SCHEMA_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

/**
 * Minimal .env reader so `node scripts/db-migrate.mjs` works without flags.
 * Real environment variables win; values are never logged.
 * @param {string} text
 * @returns {Record<string, string>}
 */
function parseEnv(text) {
  /** @type {Record<string, string>} */
  const values = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(separator + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

let envLoaded = false;

/** Load web/.env, then web/.env.local, without overriding process.env. */
export async function loadEnvFiles() {
  if (envLoaded) return;
  envLoaded = true;
  for (const name of ['.env', '.env.local']) {
    try {
      const parsed = parseEnv(await fs.readFile(path.join(WEB_ROOT, name), 'utf8'));
      for (const [key, value] of Object.entries(parsed)) {
        if (process.env[key] === undefined) process.env[key] = value;
      }
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      throw error;
    }
  }
}

/**
 * @param {string[]} argv
 * @param {string} name
 * @returns {string | undefined}
 */
export function arg(argv, name) {
  const prefix = `--${name}=`;
  const hit = argv.find((item) => item.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

/**
 * @param {string[]} argv
 * @param {string} name
 * @returns {boolean}
 */
export function hasFlag(argv, name) {
  return argv.includes(`--${name}`);
}

/**
 * @param {string[]} argv
 * @param {string} [fallback]
 * @returns {string}
 */
export function resolveSchema(argv, fallback = process.env.DB_SCHEMA) {
  const value = (arg(argv, 'schema') ?? fallback ?? 'dbo').trim();
  if (!SCHEMA_RE.test(value)) {
    throw new Error(`Invalid schema name "${value}". Use letters, digits and underscores (max 128), e.g. dbo.`);
  }
  return value;
}

/**
 * @param {string[]} argv
 * @returns {string}
 */
export function resolveConnectionString(argv) {
  const value = (arg(argv, 'connection') ?? process.env.DATABASE_CONNECTION_STRING ?? '').trim();
  if (!value) {
    throw new Error(
      'No connection string. Set DATABASE_CONNECTION_STRING in web/.env.local, or pass --connection="Server=...;Database=...;User Id=...;Password=...".',
    );
  }
  return value;
}

/** Safe to print: hides Password/Pwd values. */
export function redactConnectionString(value) {
  return String(value).replace(/(password|pwd)\s*=\s*([^;]*)/gi, '$1=***');
}

/**
 * @param {string[]} argv
 * @returns {Promise<import('mssql').ConnectionPool>}
 */
export async function connect(argv) {
  return sql.connect(resolveConnectionString(argv));
}

/**
 * @param {string} schema
 * @returns {Promise<string>}
 */
export async function readDdl(schema) {
  const file = path.join(WEB_ROOT, 'lib', 'db', 'ddl.sql');
  const text = await fs.readFile(file, 'utf8');
  if (!text.includes('${SCHEMA}')) throw new Error('lib/db/ddl.sql is missing its ${SCHEMA} placeholder.');
  return text.replaceAll('${SCHEMA}', schema);
}

/**
 * sqlcmd-style GO separators are not T-SQL; they mark batch boundaries, which
 * CREATE SCHEMA requires to be first in its batch.
 * @param {string} text
 * @returns {string[]}
 */
export function splitBatches(text) {
  return text
    .split(/^[ \t]*GO[ \t]*$/gim)
    .map((batch) => batch.trim())
    .filter(Boolean);
}

/**
 * @param {import('mssql').ConnectionPool} pool
 * @param {string} schema
 * @returns {Promise<{name: string, rows: number}[]>}
 */
export async function tableInventory(pool, schema) {
  const result = await pool
    .request()
    .input('schema', sql.NVarChar(128), schema)
    .query(`
      SELECT t.name AS name, SUM(p.rows) AS [rows]
      FROM sys.tables t
      JOIN sys.schemas s ON s.schema_id = t.schema_id
      JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
      WHERE s.name = @schema
      GROUP BY t.name
      ORDER BY t.name`);
  return result.recordset.map((row) => ({ name: row.name, rows: Number(row.rows) }));
}

/**
 * Collation of a content key column. Must end in _BIN2 so keys stay
 * case-sensitive like the JSON object keys they replace.
 * @param {import('mssql').ConnectionPool} pool
 * @param {string} schema
 * @returns {Promise<string | null>}
 */
export async function keyCollation(pool, schema) {
  const result = await pool
    .request()
    .input('schema', sql.NVarChar(128), schema)
    .query(`
      SELECT c.collation_name AS collation
      FROM sys.columns c
      JOIN sys.tables t ON t.object_id = c.object_id
      JOIN sys.schemas s ON s.schema_id = t.schema_id
      WHERE s.name = @schema AND t.name = N'ContentText' AND c.name = N'Key'`);
  return result.recordset[0]?.collation ?? null;
}

/**
 * Turn driver errors into something actionable.
 * @param {unknown} error
 * @returns {string}
 */
export function describeError(error) {
  const raw = error instanceof Error ? error.message : String(error);
  if (/ELOGIN|Login failed/i.test(raw)) {
    return `${raw}\n  Hint: check the SQL login/password, that the database exists, and that it accepts TCP connections.`;
  }
  if (/self[- ]signed|certificate chain|certificate verify/i.test(raw)) {
    return `${raw}\n  Hint: for a local/dev server append TrustServerCertificate=true (or Encrypt=false) to the connection string.`;
  }
  if (/ECONNREFUSED|ESOCKET|ETIMEOUT|Failed to connect|Could not connect/i.test(raw)) {
    return `${raw}\n  Hint: is SQL Server running, TCP/IP enabled, port 1433 open, and the host/instance name correct?`;
  }
  if (/permission|CREATE TABLE|CREATE SCHEMA|denied/i.test(raw)) {
    return `${raw}\n  Hint: the login needs CREATE TABLE, and CREATE SCHEMA if DB_SCHEMA is not dbo.`;
  }
  if (/Incorrect syntax near 'GO'/i.test(raw)) {
    return `${raw}\n  Hint: the DDL must be split on GO lines; use scripts/db-migrate.mjs rather than pasting it into the driver.`;
  }
  return raw;
}

// Scripts are run directly (npm run db:migrate), so load web/.env here rather
// than relying on a runner flag.
await loadEnvFiles();
