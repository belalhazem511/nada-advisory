#!/usr/bin/env node
// Import an existing JSON store (.nada-data/store.json) into SQL Server, and
// copy its media folder into MEDIA_ROOT with the same GUID file names.
//
//   npm run db:import -- --dry-run
//   npm run db:import
//   npm run db:import -- --dir=D:\backup\.nada-data --force
//
// Files are written before the transaction commits, so a failed import can
// leave unreferenced files behind (never a row pointing at a missing file).
//
// JSON authentication state (authState / authStateInitialized) is recognized
// and ignored. The destination keeps its own AuthState row, so this is not an
// authentication-state recovery tool. Restoring an older database backup
// requires advancing AuthState or rotating the signing secret before traffic
// resumes; see web/README.md.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sql from 'mssql';
import { MEDIA_NAME, contentTypeFor, ensureMediaRoot, mediaPath, mediaRoot, mediaUrl } from '../lib/media.mjs';
import { WEB_ROOT, arg, connect, describeError, hasFlag, resolveSchema, tableInventory } from './lib/db.mjs';
import {
  afterImportPreflight,
  hasDuplicateJsonObjectKeys,
  ImportPreflightError,
  importableStore,
  writeImportedMedia,
} from './lib/import-preflight.mjs';

const HELP = `Usage: node scripts/db-import.mjs [options]

Options:
  --dir=<path>           Folder containing store.json and media/ (default: NADA_DATA_DIR or web/.nada-data)
  --dry-run              Report what would be imported; no writes, no connection.
  --force                Merge into non-empty tables instead of refusing.
  --schema=<name>        Target schema (default: DB_SCHEMA or dbo).
  --connection=<string>  Override DATABASE_CONNECTION_STRING.
  --help                 Show this message.`;

const argv = process.argv.slice(2);
if (hasFlag(argv, 'help')) {
  console.log(HELP);
  process.exit(0);
}

const dryRun = hasFlag(argv, 'dry-run');
const force = hasFlag(argv, 'force');
const schema = resolveSchema(argv);
const T = (table) => `${schema}.${table}`;
// An empty NADA_DATA_DIR (as shipped in .env.example) is not a request to read
// the current working directory; it means "use the web default".
const configuredDir = [arg(argv, 'dir'), process.env.NADA_DATA_DIR]
  .map((value) => (typeof value === 'string' ? value.trim() : ''))
  .find(Boolean);
const sourceDir = path.resolve(configuredDir || path.join(WEB_ROOT, '.nada-data'));

const objectOf = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const arrayOf = (value) => (Array.isArray(value) ? value : []);

// ---------------------------------------------------------------------------
// Source
// ---------------------------------------------------------------------------
async function loadStoreFile() {
  const file = path.join(sourceDir, 'store.json');
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new Error(
        `No store.json in ${sourceDir}.\n` +
          'Nothing to import. Pass --dir=<folder containing store.json> if it lives elsewhere,\n' +
          'or run npm run db:migrate only (a fresh site has no JSON data yet).',
      );
    }
    throw error;
  }
  try {
    if (hasDuplicateJsonObjectKeys(raw)) {
      throw new Error('store.json contains duplicate object keys; no data was imported.');
    }
    return JSON.parse(raw);
  } catch (error) {
    if (error?.message === 'store.json contains duplicate object keys; no data was imported.') throw error;
    if (error?.message === 'duplicate_json_key') {
      throw new Error('store.json contains duplicate object keys; no data was imported.');
    }
    throw new Error(`${file} is not valid JSON.`);
  }
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------
async function buildPlan(store, mediaHashes) {
  const media = new Map(); // fileName -> row
  const stagedCache = new Map(); // `${root}/${originalName}` -> fileName | null

  async function stage(root, rawReference) {
    const original = path.basename(String(rawReference ?? '').trim().split(/[?#]/, 1)[0]);
    if (!original || !MEDIA_NAME.test(original)) throw new Error('Import preflight became stale: media reference changed.');
    const cacheKey = `${root}/${original}`;
    if (stagedCache.has(cacheKey)) return stagedCache.get(cacheKey);

    const source = path.join(sourceDir, 'media', original);
    let size;
    try {
      const stat = await fs.lstat(source);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('not a regular file');
      const resolvedSource = await fs.realpath(source);
      if (path.dirname(resolvedSource) !== await fs.realpath(path.join(sourceDir, 'media'))) {
        throw new Error('source path outside media directory');
      }
      size = stat.size;
    } catch {
      throw new Error('Import preflight became stale: a referenced media file is unavailable.');
    }

    const fileName = original;

    stagedCache.set(cacheKey, fileName);

    // Planning only: no file is copied and no hash is computed here. The bytes
    // are read and written in apply(), after the connection is open.
    const existing = media.get(fileName);
    if (!existing) {
      media.set(fileName, {
        id: fileName.slice(0, 36),
        fileName,
        url: mediaUrl(fileName, process.env),
        contentType: contentTypeFor(fileName),
        byteLength: size,
        root,
        sourcePath: source,
        expectedSha256: mediaHashes.get(fileName),
      });
    }
    return fileName;
  }

  // --- submissions ---------------------------------------------------------
  const entries = [];
  arrayOf(store.entries).forEach((entry) => {
    const kind = entry.kind;
    const id = entry.id;
    const date = entry.date || null;
    const time = entry.time || null;
    const created = new Date(entry.created);

    entries.push({
      id,
      kind,
      name: entry.name,
      showName: kind === 'review' ? (entry.showName === undefined ? true : entry.showName) : null,
      email: entry.email,
      message: entry.message,
      date,
      time,
      topic: entry.topic,
      status: entry.status,
      delivery: entry.delivery,
      createdAt: created,
    });
  });

  // --- editable text -------------------------------------------------------
  function textRows(source, label) {
    const rows = [];
    for (const [key, value] of Object.entries(objectOf(source))) {
      if (typeof value !== 'string') throw new Error(`Import preflight became stale: ${label} data changed.`);
      rows.push({ key, value });
    }
    return rows;
  }
  const copy = textRows(store.copy, 'copy');
  const visualCopy = textRows(store.visualCopy, 'visualCopy');

  // --- images --------------------------------------------------------------
  const artwork = [];
  for (const [slot, fileName] of Object.entries(objectOf(store.media))) {
    const staged = await stage('artwork', fileName);
    if (staged) artwork.push({ slot, fileName: staged });
  }

  const gallery = [];
  for (const [key, urls] of Object.entries(objectOf(store.galleryPhotos))) {
    let order = 0;
    for (const url of arrayOf(urls)) {
      const staged = await stage('uploads', url);
      if (staged) gallery.push({ key, fileName: staged, order: order++ });
      else throw new Error('Import preflight became stale: a gallery media reference changed.');
    }
  }

  const visualImages = [];
  for (const [key, url] of Object.entries(objectOf(store.visualImages))) {
    const staged = await stage('uploads', url);
    if (staged) visualImages.push({ key, fileName: staged });
    else throw new Error('Import preflight became stale: a visual media reference changed.');
  }

  // --- removal flags -------------------------------------------------------
  const removedPhotos = [];
  for (const [key, srcs] of Object.entries(objectOf(store.removedPhotos))) {
    for (const src of arrayOf(srcs)) {
      if (typeof src !== 'string') throw new Error('Import preflight became stale: removed photo data changed.');
      removedPhotos.push({ key, src });
    }
  }

  const restoredPages = Object.entries(objectOf(store.restoredPages))
    .filter(([, value]) => value === true)
    .map(([page]) => ({ page }));

  // --- layouts -------------------------------------------------------------
  const layoutBlocks = [];
  const layoutPages = [];
  for (const [page, blocks] of Object.entries(objectOf(store.layouts))) {
    const list = arrayOf(blocks);
    let order = 0;
    for (const block of list) {
      layoutBlocks.push({
        page,
        blockId: block.id,
        type: block.type,
        hidden: block.hidden,
        order: order++,
      });
    }
    layoutPages.push(page);
  }

  return {
    entries,
    copy,
    visualCopy,
    artwork,
    gallery,
    visualImages,
    removedPhotos,
    restoredPages,
    layoutBlocks,
    layoutPages: [...new Set(layoutPages)],
    media: [...media.values()],
  };
}

// ---------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------
const SQL_MEDIA = `
IF NOT EXISTS (SELECT 1 FROM ${T('MediaFile')} WHERE FileName = @FileName)
  INSERT INTO ${T('MediaFile')} (Id, FileName, Url, ContentType, ByteLength, Sha256, Root)
  VALUES (@Id, @FileName, @Url, @ContentType, @ByteLength, @Sha256, @Root);`;

const SQL_ENTRY = `
IF NOT EXISTS (SELECT 1 FROM ${T('Entries')} WHERE Id = @Id)
  INSERT INTO ${T('Entries')} (Id, Kind, Name, ShowName, Email, Message, PreferredDate, PreferredTime, Topic, Status, Delivery, CreatedAt)
  VALUES (@Id, @Kind, @Name, @ShowName, @Email, @Message, @PreferredDate, @PreferredTime, @Topic, @Status, @Delivery, @CreatedAt);`;

const mergeTextSql = (table, touchUpdatedAt) => `
MERGE ${T(table)} AS target
USING (SELECT @Key AS [Key], @Value AS [Value]) AS source
  ON target.[Key] = source.[Key]
WHEN MATCHED THEN UPDATE SET [Value] = source.[Value]${touchUpdatedAt ? ', UpdatedAt = SYSUTCDATETIME()' : ''}
WHEN NOT MATCHED THEN INSERT ([Key], [Value]) VALUES (source.[Key], source.[Value]);`;

async function apply(plan) {
  // Connect and validate the target BEFORE copying any media: a bad connection
  // string or a non-empty target must not leave unreferenced files on disk.
  const pool = await connect(argv);
  try {
    const before = await tableInventory(pool, schema);
    // Migrations seed the singleton AuthState row. It is authentication state,
    // never imported, so it must not make a fresh database look populated.
    const populated = before.filter((table) => table.rows > 0 && table.name !== 'AuthState');
    if (populated.length && !force) {
      throw new Error(
        `Target tables already contain data: ${populated.map((table) => `${table.name}(${table.rows})`).join(', ')}.\n` +
          'Re-run with --force to merge into them, or point at an empty database.',
      );
    }

    await ensureMediaRoot(process.env);
    console.log(`Media root: ${mediaRoot()}`);

    const tx = new sql.Transaction(pool);
    await tx.begin();
    const request = () => new sql.Request(tx);
    let newlyCopiedMedia = 0;
    let commitAttempted = false;
    try {
      for (const row of plan.media) {
        // Never overwrite an existing asset: another database row may reference it.
        const bytes = await fs.readFile(row.sourcePath);
        const sourceHash = createHash('sha256').update(bytes).digest('hex');
        if (sourceHash !== row.expectedSha256) {
          throw new Error('Import source media changed after preflight; no database changes were committed.');
        }
        const stored = await writeImportedMedia(row.fileName, bytes, process.env);
        if (stored.created) newlyCopiedMedia += 1;
        await request()
          .input('Id', sql.UniqueIdentifier, row.id)
          .input('FileName', sql.NVarChar(80), row.fileName)
          .input('Url', sql.NVarChar(400), row.url)
          .input('ContentType', sql.VarChar(20), stored.contentType)
          .input('ByteLength', sql.Int, stored.byteLength)
          .input('Sha256', sql.VarBinary(32), stored.sha256)
          .input('Root', sql.VarChar(20), row.root)
          .query(SQL_MEDIA);
      }
      console.log(`MediaFile: ${plan.media.length} row(s).`);

      for (const row of plan.entries) {
        await request()
          .input('Id', sql.UniqueIdentifier, row.id)
          .input('Kind', sql.VarChar(10), row.kind)
          .input('Name', sql.NVarChar(120), row.name)
          .input('ShowName', sql.Bit, row.showName)
          .input('Email', sql.NVarChar(254), row.email)
          .input('Message', sql.NVarChar(sql.MAX), row.message)
          .input('PreferredDate', sql.Date, row.date)
          .input('PreferredTime', sql.VarChar(5), row.time)
          .input('Topic', sql.NVarChar(150), row.topic)
          .input('Status', sql.VarChar(20), row.status)
          .input('Delivery', sql.VarChar(20), row.delivery)
          .input('CreatedAt', sql.DateTime2(3), row.createdAt)
          .query(SQL_ENTRY);
      }
      console.log(`Entries: ${plan.entries.length} row(s).`);

      const mergeContent = mergeTextSql('ContentText', true);
      for (const row of plan.copy) {
        await request()
          .input('Key', sql.NVarChar(350), row.key)
          .input('Value', sql.NVarChar(sql.MAX), row.value)
          .query(mergeContent);
      }
      console.log(`ContentText: ${plan.copy.length} row(s).`);

      const mergeVisual = mergeTextSql('VisualText', false);
      for (const row of plan.visualCopy) {
        await request()
          .input('Key', sql.NVarChar(350), row.key)
          .input('Value', sql.NVarChar(sql.MAX), row.value)
          .query(mergeVisual);
      }
      console.log(`VisualText: ${plan.visualCopy.length} row(s).`);

      for (const row of plan.artwork) {
        await request()
          .input('SlotId', sql.VarChar(2), row.slot)
          .input('MediaId', sql.UniqueIdentifier, row.fileName.slice(0, 36))
          .query(`
            MERGE ${T('ArtworkMedia')} AS target
            USING (SELECT @SlotId AS SlotId, @MediaId AS MediaId) AS source
              ON target.SlotId = source.SlotId
            WHEN MATCHED THEN UPDATE SET MediaId = source.MediaId
            WHEN NOT MATCHED THEN INSERT (SlotId, MediaId) VALUES (source.SlotId, source.MediaId);`);
      }
      console.log(`ArtworkMedia: ${plan.artwork.length} row(s).`);

      for (const key of [...new Set(plan.gallery.map((row) => row.key))]) {
        await request()
          .input('Key', sql.NVarChar(350), key)
          .query(`DELETE FROM ${T('GalleryPhoto')} WHERE [Key] = @Key;`);
      }
      for (const row of plan.gallery) {
        await request()
          .input('Key', sql.NVarChar(350), row.key)
          .input('MediaId', sql.UniqueIdentifier, row.fileName.slice(0, 36))
          .input('SortOrder', sql.Int, row.order)
          .query(`INSERT INTO ${T('GalleryPhoto')} ([Key], MediaId, SortOrder) VALUES (@Key, @MediaId, @SortOrder);`);
      }
      console.log(`GalleryPhoto: ${plan.gallery.length} row(s).`);

      for (const row of plan.visualImages) {
        await request()
          .input('Key', sql.NVarChar(350), row.key)
          .input('MediaId', sql.UniqueIdentifier, row.fileName.slice(0, 36))
          .query(`
            MERGE ${T('VisualImage')} AS target
            USING (SELECT @Key AS [Key], @MediaId AS MediaId) AS source
              ON target.[Key] = source.[Key]
            WHEN MATCHED THEN UPDATE SET MediaId = source.MediaId
            WHEN NOT MATCHED THEN INSERT ([Key], MediaId) VALUES (source.[Key], source.MediaId);`);
      }
      console.log(`VisualImage: ${plan.visualImages.length} row(s).`);

      for (const row of plan.removedPhotos) {
        await request()
          .input('Key', sql.NVarChar(350), row.key)
          .input('Src', sql.NVarChar(40), row.src)
          .query(`
            IF NOT EXISTS (SELECT 1 FROM ${T('RemovedPhoto')} WHERE [Key] = @Key AND Src = @Src)
              INSERT INTO ${T('RemovedPhoto')} ([Key], Src) VALUES (@Key, @Src);`);
      }
      console.log(`RemovedPhoto: ${plan.removedPhotos.length} row(s).`);

      for (const row of plan.restoredPages) {
        await request()
          .input('Page', sql.VarChar(40), row.page)
          .query(`
            IF NOT EXISTS (SELECT 1 FROM ${T('RestoredPage')} WHERE Page = @Page)
              INSERT INTO ${T('RestoredPage')} (Page) VALUES (@Page);`);
      }
      console.log(`RestoredPage: ${plan.restoredPages.length} row(s).`);

      for (const page of plan.layoutPages) {
        await request()
          .input('Page', sql.NVarChar(40), page)
          .query(`DELETE FROM ${T('PageLayoutBlock')} WHERE Page = @Page;`);
        // A page with zero blocks needs a marker row: no rows would mean
        // "restore the defaults", not "the owner saved an empty layout".
        if (!plan.layoutBlocks.some((block) => block.page === page)) {
          await request()
            .input('Page', sql.NVarChar(40), page)
            .input('BlockId', sql.NVarChar(100), '')
            .input('Type', sql.NVarChar(60), '')
            .input('Hidden', sql.Bit, false)
            .input('SortOrder', sql.Int, 0)
            .query(`
              INSERT INTO ${T('PageLayoutBlock')} (Page, BlockId, [Type], Hidden, SortOrder)
              VALUES (@Page, @BlockId, @Type, @Hidden, @SortOrder);`);
        }
      }
      for (const row of plan.layoutBlocks) {
        await request()
          .input('Page', sql.NVarChar(40), row.page)
          .input('BlockId', sql.NVarChar(100), row.blockId)
          .input('Type', sql.NVarChar(60), row.type)
          .input('Hidden', sql.Bit, row.hidden)
          .input('SortOrder', sql.Int, row.order)
          .query(`
            INSERT INTO ${T('PageLayoutBlock')} (Page, BlockId, [Type], Hidden, SortOrder)
            VALUES (@Page, @BlockId, @Type, @Hidden, @SortOrder);`);
      }
      console.log(`PageLayoutBlock: ${plan.layoutBlocks.length} row(s) across ${plan.layoutPages.length} page(s).`);

      // A lost commit acknowledgement is not evidence of a rollback. Keep the
      // copied files and report the outcome as unknown instead of claiming that
      // either commit or rollback succeeded.
      commitAttempted = true;
      await tx.commit();
    } catch (error) {
      if (!commitAttempted) {
        await tx.rollback().catch(() => {});
        if (newlyCopiedMedia) {
          console.error(
            `SQL transaction rolled back; ${newlyCopiedMedia} imported media file(s) remain for recovery. ` +
              'The source dataset was preserved; review media references before any cleanup.',
          );
        }
      } else {
        console.error(
          `\nSQL commit outcome unknown; no rollback is assumed. ` +
            `${newlyCopiedMedia} imported media file(s) were copied before the commit and were left in place ` +
            'for recovery. Check MediaFile references before any cleanup.',
        );
      }
      throw error;
    }

    const after = await tableInventory(pool, schema);
    console.log('\nImport complete. Tables:');
    for (const table of after) console.log(`  ${table.name.padEnd(18)} ${String(table.rows).padStart(8)} row(s)`);
  } finally {
    await pool.close();
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
function report(plan) {
  const byKind = plan.entries.reduce((acc, row) => {
    acc[row.kind] = (acc[row.kind] ?? 0) + 1;
    return acc;
  }, {});
  const uploads = plan.media.filter((row) => row.root === 'uploads').length;
  const artworkRows = plan.media.filter((row) => row.root === 'artwork').length;
  const bytes = plan.media.reduce((sum, row) => sum + row.byteLength, 0);

  console.log(`Source: ${sourceDir}`);
  console.log(`Target: schema "${schema}"${dryRun ? ' (dry run - nothing written)' : ''}`);
  console.log('');
  console.log(`Entries          ${plan.entries.length}  (contact ${byKind.contact ?? 0}, tour ${byKind.tour ?? 0}, review ${byKind.review ?? 0})`);
  console.log(`ContentText      ${plan.copy.length}`);
  console.log(`VisualText       ${plan.visualCopy.length}`);
  console.log(`ArtworkMedia     ${plan.artwork.length}`);
  console.log(`GalleryPhoto     ${plan.gallery.length} across ${new Set(plan.gallery.map((row) => row.key)).size} key(s)`);
  console.log(`VisualImage      ${plan.visualImages.length}`);
  console.log(`RemovedPhoto     ${plan.removedPhotos.length}`);
  console.log(`RestoredPage     ${plan.restoredPages.length}`);
  console.log(`PageLayoutBlock  ${plan.layoutBlocks.length} across ${plan.layoutPages.length} page(s)`);
  console.log(`MediaFile        ${plan.media.length}  (uploads ${uploads}, artwork ${artworkRows}, ${(bytes / 1024 / 1024).toFixed(2)} MB)`);

}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
try {
  const store = await loadStoreFile();
  const plan = await afterImportPreflight(
    store,
    { sourceMediaDir: path.join(sourceDir, 'media'), targetEnv: process.env },
    (mediaHashes) => buildPlan(importableStore(store), mediaHashes),
  );
  report(plan);
  if (dryRun) {
    console.log('\nDry run: no files written, no database connection opened.');
  } else {
    console.log('');
    await apply(plan);
  }
} catch (error) {
  const diagnostic = error instanceof ImportPreflightError ? error.message : describeError(error);
  console.error(`\nImport failed.\n${diagnostic}`);
  process.exitCode = 1;
}
