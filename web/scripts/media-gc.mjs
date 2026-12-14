#!/usr/bin/env node
// Reconcile the SQL Server MediaFile registry with the images it points at:
// Cloudinary links (checked with a HEAD request) and legacy disk files.
//
// Report-only by default. Nothing is deleted unless you ask for it:
//
//   npm run db:gc                             report only
//   npm run db:gc -- --apply                  delete legacy disk files that no row references
//   npm run db:gc -- --delete-missing-rows    remove rows (and their image assignments) whose image is gone
//   npm run db:gc -- --strict                 exit 2 when anything is wrong
//
// Hash drift is checked for legacy disk files only, and is never auto-repaired:
// a changed file usually means it was replaced or restored from a backup, and
// guessing would destroy the evidence.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sql from 'mssql';
import { remoteImageExists } from '../lib/cloudinary.mjs';
import { logSafeError } from '../lib/safe-logging.mjs';
import { MEDIA_NAME, mediaDir, mediaRoot, mediaUrl } from '../lib/media.mjs';
import { connect, describeError, hasFlag, resolveSchema } from './lib/db.mjs';

const HELP = `Usage: node scripts/media-gc.mjs [options]

Cloudinary links are checked with a HEAD request. Set CLOUDINARY_CLOUD_NAME,
CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in web/.env. Legacy disk files are
checked under the same MEDIA_ROOT as the app.

Options:
  --apply                 Delete legacy disk files that no MediaFile row references.
  --delete-missing-rows   Delete MediaFile rows whose image is gone, together with
                          their GalleryPhoto / VisualImage / ArtworkMedia assignments.
  --strict                Exit with code 2 when any issue is found.
  --schema=<name>         Target schema (default: DB_SCHEMA or dbo).
  --connection=<string>   Override DATABASE_CONNECTION_STRING.
  --help                  Show this message.`;

const argv = process.argv.slice(2);
if (hasFlag(argv, 'help')) {
  console.log(HELP);
  process.exit(0);
}

const applyFiles = hasFlag(argv, 'apply');
const deleteRows = hasFlag(argv, 'delete-missing-rows');
const strict = hasFlag(argv, 'strict');
const schema = resolveSchema(argv);
const T = (table) => `${schema}.${table}`;

const LIMIT = 50;
const absolute = (value) => /^https?:\/\//i.test(String(value || '').trim());

const hex = (value) =>
  Buffer.isBuffer(value) ? value.toString('hex') : Buffer.from(value ?? []).toString('hex');

function section(title, items, describe) {
  if (!items.length) return;
  console.log(`\n${title} (${items.length}):`);
  for (const item of items.slice(0, LIMIT)) console.log(`  - ${describe(item)}`);
  if (items.length > LIMIT) console.log(`  ... and ${items.length - LIMIT} more`);
}

try {
  const pool = await connect(argv);

  try {
    const rows = (
      await pool.request().query(`
        SELECT Id, FileName, Url, ContentType, ByteLength, Sha256, Root
        FROM ${T('MediaFile')}
        ORDER BY Root, FileName`)
    ).recordset;

    console.log(`Media root (legacy files): ${mediaRoot()}`);
    console.log(`Registry: ${rows.length} row(s) in ${T('MediaFile')}`);

    // --- what is actually on disk (legacy layout) -------------------------
    const dir = mediaDir(process.env);
    const onDisk = new Map(); // fileName -> absolute path
    const unexpected = [];
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error; // folder may not exist any more
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        unexpected.push(`${entry.name}/ (directory)`);
        continue;
      }
      if (!entry.isFile()) {
        unexpected.push(`${entry.name} (not a regular file)`);
        continue;
      }
      if (!MEDIA_NAME.test(entry.name)) {
        unexpected.push(`${entry.name} (not a GUID file name)`);
        continue;
      }
      onDisk.set(entry.name, path.join(dir, entry.name));
    }

    // --- reconcile ---------------------------------------------------------
    const missing = []; // row without image
    let unknownRemote = 0;
    const drift = []; // legacy file exists, size/hash differs
    let cloud = 0;
    for (const row of rows) {
      const key = String(row.FileName);
      const url = String(row.Url ?? '').trim();
      // An imported legacy file can have an absolute MEDIA_URL_BASE URL. Only
      // the URL derived from this file name is a disk reference; anything else
      // absolute belongs to a remote provider.
      const legacyDiskUrl =
        url === mediaUrl(key, process.env) || url === `/api/visual-media/${key}`;

      if (!legacyDiskUrl && absolute(url)) {
        cloud += 1;
        const exists = await remoteImageExists(url);
        if (exists === false) missing.push(row);
        else if (exists === null) unknownRemote += 1;
        continue; // no hash for CDN assets
      }

      const file = onDisk.get(key);
      if (!file) {
        missing.push(row);
        continue;
      }
      onDisk.delete(key); // claimed by a row

      const bytes = await fs.readFile(file);
      const sha256 = createHash('sha256').update(bytes).digest();
      const stored = Buffer.isBuffer(row.Sha256) ? row.Sha256 : Buffer.from(row.Sha256 ?? []);
      if (bytes.length !== Number(row.ByteLength) || !stored.equals(sha256)) {
        drift.push({ row, size: bytes.length, sha256 });
      }
    }
    const orphans = [...onDisk.entries()].map(([key, file]) => ({ key, file }));

    // --- report ------------------------------------------------------------
    section('Rows whose image is gone', missing, (row) => `${row.FileName}  [${row.Root}]  (${row.Url})`);
    if (unknownRemote)
      console.log(
        `\n${unknownRemote} Cloudinary URL(s) could not be verified safely; their rows and assignments were left untouched.`,
      );
    section('Legacy files with no registry row', orphans, (item) => item.key);
    section(
      'Size or hash drift (legacy files)',
      drift,
      (item) =>
        `${item.row.FileName}  [${item.row.Root}]  row=${Number(item.row.ByteLength)}B/${hex(item.row.Sha256).slice(0, 12)}  disk=${item.size}B/${item.sha256.toString('hex').slice(0, 12)}`,
    );
    section('Unexpected entries (ignored)', unexpected, (item) => item);

    if (!missing.length && !orphans.length && !drift.length && !unknownRemote) {
      console.log(
        `\nNo issues: ${cloud} Cloudinary link(s) answer, every legacy row has a file, every file has a row, hashes match.`,
      );
    }

    // --- actions ------------------------------------------------------------
    let failedDeletes = 0;
    if (applyFiles && orphans.length) {
      let removed = 0;
      for (const item of orphans) {
        try {
          await fs.unlink(item.file);
          removed += 1;
        } catch (error) {
          if (error?.code === 'ENOENT') {
            removed += 1; // already gone: the desired end state holds
            continue;
          }
          failedDeletes += 1;
          logSafeError('media-gc', 'delete orphan file', error);
        }
      }
      console.log(
        `\nDeleted ${removed} unreferenced legacy file(s).` +
          (failedDeletes ? ` ${failedDeletes} deletion(s) failed and remain for review.` : ''),
      );
    } else if (!applyFiles && orphans.length) {
      console.log('\nFiles are untouched. Re-run with --apply to delete the unreferenced files above.');
    }

    if (deleteRows && missing.length) {
      const tx = new sql.Transaction(pool);
      await tx.begin();
      try {
        for (const row of missing) {
          const request = () => new sql.Request(tx).input('Id', sql.UniqueIdentifier, row.Id);
          await request().query(`DELETE FROM ${T('GalleryPhoto')} WHERE MediaId = @Id;`);
          await request().query(`DELETE FROM ${T('VisualImage')}  WHERE MediaId = @Id;`);
          await request().query(`DELETE FROM ${T('ArtworkMedia')} WHERE MediaId = @Id;`);
          await request().query(`DELETE FROM ${T('MediaFile')}    WHERE Id = @Id;`);
        }
        await tx.commit();
      } catch (error) {
        await tx.rollback().catch(() => {});
        throw error;
      }
      console.log(`\nRemoved ${missing.length} registry row(s) and their image assignments.`);
    } else if (!deleteRows && missing.length) {
      console.log('\nRows are untouched. Re-run with --delete-missing-rows to remove them and their assignments.');
    }

    const remainingOrphans = applyFiles ? failedDeletes : orphans.length;
    const remainingMissing = deleteRows ? 0 : missing.length;
    const issues = remainingMissing + remainingOrphans + drift.length + unknownRemote;
    console.log(
      `\nSummary: ${rows.length} row(s) checked (${cloud} Cloudinary); ${remainingOrphans} orphan file(s), ` +
        `${remainingMissing} missing image(s), ${unknownRemote} unverified remote image(s), ` +
        `${drift.length} drifted file(s) -> ${issues} remaining issue(s).`,
    );
    if (strict && issues) process.exitCode = 2;
  } finally {
    await pool.close();
  }
} catch (error) {
  console.error(`\nMedia GC failed.\n${describeError(error)}`);
  process.exitCode = 1;
}
