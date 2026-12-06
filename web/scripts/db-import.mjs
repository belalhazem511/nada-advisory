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
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sql from 'mssql';
import { MEDIA_NAME, contentTypeFor, ensureMediaRoot, mediaRoot, mediaUrl, writeMedia } from '../lib/media.mjs';
import { WEB_ROOT, arg, connect, describeError, hasFlag, resolveSchema, tableInventory } from './lib/db.mjs';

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
const sourceDir = path.resolve(arg(argv, 'dir') ?? process.env.NADA_DATA_DIR ?? path.join(WEB_ROOT, '.nada-data'));

const KIND_STATUS = {
  contact: ['New', 'In progress', 'Resolved'],
  tour: ['New', 'Contacted', 'Confirmed', 'Declined', 'Cancelled'],
  review: ['Pending', 'Published', 'Rejected', 'Draft'],
};
const DELIVERIES = ['Pending', 'Sent', 'Failed', 'Not configured', 'Not applicable'];
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const objectOf = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const arrayOf = (value) => (Array.isArray(value) ? value : []);
const clip = (value, max) => {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value);
  return text.length > max ? text.slice(0, max) : text;
};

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
    return JSON.parse(raw);
  } catch {
    throw new Error(`${file} is not valid JSON.`);
  }
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------
async function buildPlan(store) {
  const warnings = [];
  const missingFiles = [];
  const media = new Map(); // fileName -> row
  const stagedCache = new Map(); // `${root}/${originalName}` -> fileName | null

  async function stage(root, rawReference) {
    const original = path.basename(String(rawReference ?? '').trim().split('?')[0]);
    if (!original) return null;
    const cacheKey = `${root}/${original}`;
    if (stagedCache.has(cacheKey)) return stagedCache.get(cacheKey);

    const source = path.join(sourceDir, 'media', original);
    let size;
    try {
      const stat = await fs.stat(source);
      if (!stat.isFile()) throw new Error('not a regular file');
      size = stat.size;
    } catch {
      missingFiles.push(`${root}/${original}`);
      stagedCache.set(cacheKey, null);
      return null;
    }

    let fileName = original;
    if (!MEDIA_NAME.test(fileName)) {
      const ext = path.extname(original).slice(1).toLowerCase();
      fileName = `${randomUUID()}.${['jpeg', 'png', 'webp'].includes(ext) ? ext : 'webp'}`;
      warnings.push(`Renamed "${original}" -> "${fileName}" (not a GUID file name).`);
    }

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
      });
    } else if (existing.root !== root) {
      warnings.push(
        `"${fileName}" is referenced as both ${existing.root} and ${root}; keeping ${existing.root} as its provenance (one registry row per file).`,
      );
    }
    return fileName;
  }

  // --- submissions ---------------------------------------------------------
  const entries = [];
  arrayOf(store.entries).forEach((entry, index) => {
    const kind = entry?.kind;
    if (!KIND_STATUS[kind]) {
      warnings.push(`Skipped entry #${index}: unknown kind "${String(kind)}".`);
      return;
    }
    const id = typeof entry.id === 'string' && GUID.test(entry.id) ? entry.id : randomUUID();
    if (id !== entry.id) warnings.push(`Entry #${index} had no valid GUID; assigned ${id}.`);

    const status = KIND_STATUS[kind].includes(entry.status) ? entry.status : KIND_STATUS[kind][0];
    if (status !== entry.status) {
      warnings.push(`Entry ${id}: status "${String(entry.status)}" invalid for ${kind}; used "${status}".`);
    }

    const date = /^\d{4}-\d{2}-\d{2}$/.test(entry.date ?? '') ? entry.date : null;
    if (entry.date && !date) warnings.push(`Entry ${id}: dropped unparseable date "${entry.date}".`);
    const time = /^\d{2}:\d{2}$/.test(entry.time ?? '') ? entry.time : null;
    if (entry.time && !time) warnings.push(`Entry ${id}: dropped unparseable time "${entry.time}".`);

    const created = new Date(entry.created ?? '');
    if (Number.isNaN(created.getTime())) warnings.push(`Entry ${id}: invalid created timestamp; using now.`);

    entries.push({
      id,
      kind,
      name: clip(entry.name, 120),
      showName: kind === 'review' ? (typeof entry.showName === 'boolean' ? entry.showName : true) : null,
      email: clip(entry.email, 254),
      message: clip(entry.message, 4_000_000),
      date,
      time,
      topic: clip(entry.topic, 150),
      status,
      delivery: DELIVERIES.includes(entry.delivery) ? entry.delivery : 'Not applicable',
      createdAt: Number.isNaN(created.getTime()) ? new Date() : created,
    });
  });

  // --- editable text -------------------------------------------------------
  function textRows(source, label) {
    const rows = [];
    for (const [key, value] of Object.entries(objectOf(source))) {
      if (typeof value !== 'string' || value === '') continue;
      if (key.length > 350) {
        warnings.push(`${label}: skipped key longer than 350 chars ("${key.slice(0, 40)}...").`);
        continue;
      }
      rows.push({ key, value });
    }
    return rows;
  }
  const copy = textRows(store.copy, 'copy');
  const visualCopy = textRows(store.visualCopy, 'visualCopy');

  // --- images --------------------------------------------------------------
  const artwork = [];
  for (const [slot, fileName] of Object.entries(objectOf(store.media))) {
    if (!/^([1-9]|1[0-9])$/.test(slot)) {
      warnings.push(`media: skipped invalid artwork slot "${slot}".`);
      continue;
    }
    const staged = await stage('artwork', fileName);
    if (staged) artwork.push({ slot, fileName: staged });
    else warnings.push(`media: slot ${slot} -> "${String(fileName)}" has no file in ${path.join(sourceDir, 'media')}.`);
  }

  const gallery = [];
  for (const [key, urls] of Object.entries(objectOf(store.galleryPhotos))) {
    if (key.length > 350) {
      warnings.push(`galleryPhotos: skipped key longer than 350 chars.`);
      continue;
    }
    let order = 0;
    for (const url of arrayOf(urls)) {
      const staged = await stage('uploads', url);
      if (staged) gallery.push({ key, fileName: staged, order: order++ });
      else warnings.push(`galleryPhotos[${key}]: missing file for "${String(url)}".`);
    }
  }

  const visualImages = [];
  for (const [key, url] of Object.entries(objectOf(store.visualImages))) {
    if (key.length > 350) {
      warnings.push('visualImages: skipped key longer than 350 chars.');
      continue;
    }
    const staged = await stage('uploads', url);
    if (staged) visualImages.push({ key, fileName: staged });
    else warnings.push(`visualImages[${key}]: missing file for "${String(url)}".`);
  }

  // --- removal flags -------------------------------------------------------
  const removedPhotos = [];
  for (const [key, srcs] of Object.entries(objectOf(store.removedPhotos))) {
    if (key.length > 350) {
      warnings.push('removedPhotos: skipped key longer than 350 chars.');
      continue;
    }
    for (const src of arrayOf(srcs)) {
      if (typeof src !== 'string' || !src) continue;
      removedPhotos.push({ key, src: clip(src, 40) });
    }
  }

  const restoredPages = Object.entries(objectOf(store.restoredPages))
    .filter(([, value]) => value === true)
    .map(([page]) => ({ page: clip(page, 40) }));

  // --- layouts -------------------------------------------------------------
  const layoutBlocks = [];
  const layoutPages = [];
  for (const [page, blocks] of Object.entries(objectOf(store.layouts))) {
    if (page.length > 40) {
      warnings.push(`layouts: skipped page name longer than 40 chars ("${page.slice(0, 30)}...").`);
      continue;
    }
    const list = arrayOf(blocks).slice(0, 50);
    if (arrayOf(blocks).length > 50) warnings.push(`layouts[${page}]: kept the first 50 of ${blocks.length} blocks.`);
    let order = 0;
    for (const block of list) {
      if (!block || typeof block.id !== 'string' || !block.id || block.id.length > 100 || typeof block.type !== 'string') {
        warnings.push(`layouts[${page}]: skipped an invalid block.`);
        continue;
      }
      layoutBlocks.push({
        page,
        blockId: block.id,
        type: clip(block.type, 60),
        hidden: block.hidden === true,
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
    missingFiles,
    warnings,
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
    const populated = before.filter((table) => table.rows > 0);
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
    try {
      for (const row of plan.media) {
        // Copy inside the transaction, then register the hashed bytes.
        const bytes = await fs.readFile(row.sourcePath);
        const stored = await writeMedia(row.fileName, bytes, process.env);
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

      await tx.commit();
    } catch (error) {
      await tx.rollback().catch(() => {});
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

  if (plan.missingFiles.length) {
    console.log(`\nMissing media files (skipped, ${plan.missingFiles.length}):`);
    for (const item of plan.missingFiles.slice(0, 20)) console.log(`  - ${item}`);
    if (plan.missingFiles.length > 20) console.log(`  ... and ${plan.missingFiles.length - 20} more`);
  }
  if (plan.warnings.length) {
    console.log(`\nWarnings (${plan.warnings.length}):`);
    for (const item of plan.warnings.slice(0, 30)) console.log(`  - ${item}`);
    if (plan.warnings.length > 30) console.log(`  ... and ${plan.warnings.length - 30} more`);
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
try {
  const store = await loadStoreFile();
  const plan = await buildPlan(store);
  report(plan);
  if (dryRun) {
    console.log('\nDry run: no files written, no database connection opened.');
  } else {
    console.log('');
    await apply(plan);
  }
} catch (error) {
  console.error(`\nImport failed.\n${describeError(error)}`);
  process.exitCode = 1;
}
