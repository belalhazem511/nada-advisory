// SQL Server driver. Same exports as the JSON driver, so routes and components
// are unaware of the switch. Storage shape:
//
//   Entries         one row per submission (kind discriminates contact/tour/review)
//   ContentText     Store.copy
//   VisualText      Store.visualCopy
//   VisualImage     Store.visualImages  (Key -> MediaFile)
//   GalleryPhoto    Store.galleryPhotos (ordered per Key -> MediaFile)
//   ArtworkMedia    Store.media         (slot -> MediaFile)
//   RemovedPhoto    Store.removedPhotos
//   RestoredPage    Store.restoredPages
//   PageLayoutBlock Store.layouts       (ordered blocks per page)
//   MediaFile       registry of GUID-named images; Url holds the Cloudinary link
//
// change() keeps the read-modify-write contract of the JSON driver, but inside
// a transaction guarded by sp_getapplock, so concurrent writers (including
// several app instances) serialize the same way the in-process queue used to.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sql from 'mssql';
import { getPool, schemaName } from './db/pool';
import { contentTypeFor, mediaPath, mediaUrl } from './media.mjs';
import { remoteImageSize } from './cloudinary.mjs';
import { removeImage } from './media-files';
import type { Block, Entry, EntryKind, Store } from './store-common';

const empty = (): Store => ({ entries: [], copy: {}, media: {} });


/**
 * Remove registry rows that no assignment points at any more, together with
 * their images (a Cloudinary asset, or a file from the old disk layout). Called
 * after a successful image save/replace/remove so a replacement does not leave
 * the old photo behind. A row whose image cannot be deleted is kept, so
 * `npm run db:gc` still reports it instead of losing track. Only rows are
 * considered: an image uploaded by a change that never committed has no row yet
 * and is not touched.
 */
export async function pruneMedia(): Promise<string[]> {
  const pool = await getPool();
  const rows = (
    await new sql.Request(pool).query(`
      SELECT m.Id, m.FileName, m.Url FROM ${table('MediaFile')} m
      WHERE NOT EXISTS (SELECT 1 FROM ${table('VisualImage')}  v WHERE v.MediaId = m.Id)
        AND NOT EXISTS (SELECT 1 FROM ${table('GalleryPhoto')} g WHERE g.MediaId = m.Id)
        AND NOT EXISTS (SELECT 1 FROM ${table('ArtworkMedia')} a WHERE a.MediaId = m.Id);`)
  ).recordset;
  const removed: string[] = [];
  for (const row of rows) {
    const fileName = String(row.FileName);
    try {
      await removeImage(String(row.Url || fileName));
    } catch (error) {
      console.error('[media] could not delete', fileName, error instanceof Error ? error.message : error);
      continue;
    }
    await new sql.Request(pool)
      .input('Id', sql.UniqueIdentifier, row.Id)
      .query(`DELETE FROM ${table('MediaFile')} WHERE Id = @Id;`);
    removed.push(fileName);
  }
  return removed;
}

const table = (name: string) => `${schemaName()}.${name}`;

type Row = Record<string, any>;

const SELECT_ALL = () => `
  SELECT Id, Kind, Name, ShowName, Email, Message,
         CONVERT(varchar(10), PreferredDate, 23) AS PreferredDate,
         PreferredTime, Topic, Status, Delivery, CreatedAt
  FROM ${table('Entries')} ORDER BY CreatedAt DESC;

  SELECT [Key], [Value] FROM ${table('ContentText')};
  SELECT [Key], [Value] FROM ${table('VisualText')};

  SELECT i.[Key], m.Url
  FROM ${table('VisualImage')} i JOIN ${table('MediaFile')} m ON m.Id = i.MediaId;

  SELECT g.[Key], m.Url, g.SortOrder
  FROM ${table('GalleryPhoto')} g JOIN ${table('MediaFile')} m ON m.Id = g.MediaId
  ORDER BY g.[Key], g.SortOrder;

  SELECT [Key], Src FROM ${table('RemovedPhoto')};
  SELECT Page FROM ${table('RestoredPage')};

  SELECT Page, BlockId, [Type], Hidden
  FROM ${table('PageLayoutBlock')} ORDER BY Page, SortOrder;

  SELECT a.SlotId, m.Url
  FROM ${table('ArtworkMedia')} a JOIN ${table('MediaFile')} m ON m.Id = a.MediaId;`;

function toEntry(row: Row): Entry {
  return {
    // SQL Server returns uniqueidentifier in uppercase; the app (and the JSON
    // driver) use lowercase UUIDs, and route code compares ids with ===.
    id: String(row.Id).toLowerCase(),
    kind: row.Kind as EntryKind,
    name: String(row.Name ?? ''),
    showName:
      row.ShowName === null || row.ShowName === undefined ? undefined : Boolean(row.ShowName),
    email: String(row.Email ?? ''),
    message: String(row.Message ?? ''),
    date: row.PreferredDate ? String(row.PreferredDate) : '',
    time: row.PreferredTime ? String(row.PreferredTime) : '',
    topic: String(row.Topic ?? ''),
    status: String(row.Status ?? ''),
    created: new Date(row.CreatedAt).toISOString(),
    delivery: String(row.Delivery ?? 'Not applicable'),
  };
}

async function load(tx?: sql.Transaction): Promise<Store> {
  const request = tx ? new sql.Request(tx) : (await getPool()).request();
  const result = await request.query(SELECT_ALL());
  const [
    entryRows,
    copyRows,
    visualCopyRows,
    visualImageRows,
    galleryRows,
    removedRows,
    restoredRows,
    layoutRows,
    artworkRows,
  ] = result.recordsets as unknown as Row[][];

  const store = empty();
  store.entries = entryRows.map(toEntry);

  for (const row of copyRows) store.copy[String(row.Key)] = String(row.Value ?? '');

  const visualCopy: Record<string, string> = {};
  for (const row of visualCopyRows) visualCopy[String(row.Key)] = String(row.Value ?? '');
  store.visualCopy = visualCopy;

  const visualImages: Record<string, string> = {};
  for (const row of visualImageRows) visualImages[String(row.Key)] = String(row.Url ?? '');
  store.visualImages = visualImages;

  const galleryPhotos: Record<string, string[]> = {};
  for (const row of galleryRows) {
    const key = String(row.Key);
    (galleryPhotos[key] ??= []).push(String(row.Url ?? ''));
  }
  store.galleryPhotos = galleryPhotos;

  const removedPhotos: Record<string, string[]> = {};
  for (const row of removedRows) {
    const key = String(row.Key);
    (removedPhotos[key] ??= []).push(String(row.Src));
  }
  store.removedPhotos = removedPhotos;

  const restoredPages: Record<string, boolean> = {};
  for (const row of restoredRows) restoredPages[String(row.Page)] = true;
  store.restoredPages = restoredPages;

  const layouts: Record<string, Block[]> = {};
  for (const row of layoutRows) {
    const page = String(row.Page);
    (layouts[page] ??= []).push({
      id: String(row.BlockId),
      type: String(row.Type),
      hidden: Boolean(row.Hidden),
    });
  }
  store.layouts = layouts;

  for (const row of artworkRows) store.media[String(row.SlotId)] = String(row.Url ?? '');

  return store;
}

export function read(): Promise<Store> {
  return load();
}

export function change<T>(fn: (s: Store) => T | Promise<T>): Promise<T> {
  return (async () => {
    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).query(`
        DECLARE @lock int;
        EXEC @lock = sp_getapplock @Resource = N'nada:store', @LockMode = N'Exclusive',
                                   @LockOwner = N'Transaction', @LockTimeout = 10000;
        IF @lock < 0 THROW 50100, 'Could not lock the store; try again.', 1;`);

      const before = await load(tx);
      const draft: Store = structuredClone(before);
      const result = await fn(draft);
      await persist(tx, before, draft);
      await tx.commit();
      return result;
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    }
  })();
}

const changed = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);

const absolute = (value: string) => /^https?:\/\//i.test(value);

/**
 * Split a stored reference into the GUID file name (the MediaFile key) and the
 * link to show on the site: a Cloudinary link, or an old local one.
 *
 * The link's extension can differ from the upload (Cloudinary turns many files
 * into `.jpg`). Only the GUID identifies the image, so the file name always
 * uses `.jpeg` for `.jpg`, which is what MEDIA_NAME and the schema allow.
 */
const MEDIA_REF = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpe?g|png|webp)$/i;
function imageRef(reference: string): { fileName: string; url: string } | null {
  const value = String(reference || '').trim();
  const match = (value.split('/').pop() ?? '').match(MEDIA_REF);
  if (!match) return null;
  const ext = match[2].toLowerCase() === 'jpg' ? 'jpeg' : match[2].toLowerCase();
  const fileName = `${match[1].toLowerCase()}.${ext}`;
  return { fileName, url: absolute(value) ? value : mediaUrl(fileName) };
}

/** Register any newly referenced images before rows that point at them. */
async function syncMedia(tx: sql.Transaction, store: Store) {
  const referenced = new Map<string, { url: string; root: 'uploads' | 'artwork' }>();
  const claim = (reference: string | null, root: 'uploads' | 'artwork') => {
    const ref = imageRef(reference ?? '');
    if (ref && !referenced.has(ref.fileName)) referenced.set(ref.fileName, { url: ref.url, root });
  };

  for (const url of Object.values(store.media ?? {})) claim(url, 'artwork');
  for (const url of Object.values(store.visualImages ?? {})) claim(url, 'uploads');
  for (const list of Object.values(store.galleryPhotos ?? {})) {
    for (const url of list) claim(url, 'uploads');
  }
  if (!referenced.size) return;

  const existing = new Set(
    (await new sql.Request(tx).query(`SELECT FileName FROM ${table('MediaFile')}`)).recordset.map(
      (row: Row) => String(row.FileName),
    ),
  );

  for (const [fileName, { url, root }] of referenced) {
    if (existing.has(fileName)) continue;
    let byteLength = 0;
    let sha256 = Buffer.alloc(32);
    if (absolute(url)) {
      // A CDN asset: ask Cloudinary for its size. Its hash is not known, so the
      // row keeps zeroes and db:gc skips the hash check for CDN rows.
      byteLength = await remoteImageSize(url);
    } else {
      try {
        const bytes = await fs.readFile(mediaPath(fileName));
        byteLength = bytes.length;
        sha256 = createHash('sha256').update(bytes).digest();
      } catch {
        // File missing: register the row with zeroes so the GC reports it instead
        // of silently dropping the reference.
      }
    }
    await new sql.Request(tx)
      .input('Id', sql.UniqueIdentifier, fileName.slice(0, 36))
      .input('FileName', sql.NVarChar(80), fileName)
      .input('Url', sql.NVarChar(400), url)
      .input('ContentType', sql.VarChar(20), contentTypeFor(fileName))
      .input('ByteLength', sql.Int, byteLength)
      .input('Sha256', sql.VarBinary(32), sha256)
      .input('Root', sql.VarChar(20), root)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM ${table('MediaFile')} WHERE FileName = @FileName)
          INSERT INTO ${table('MediaFile')} (Id, FileName, Url, ContentType, ByteLength, Sha256, Root)
          VALUES (@Id, @FileName, @Url, @ContentType, @ByteLength, @Sha256, @Root);`);
  }
}

async function insertEntry(tx: sql.Transaction, entry: Entry) {
  await new sql.Request(tx)
    .input('Id', sql.UniqueIdentifier, entry.id)
    .input('Kind', sql.VarChar(10), entry.kind)
    .input('Name', sql.NVarChar(120), (entry.name ?? '').slice(0, 120))
    .input('ShowName', sql.Bit, entry.kind === 'review' ? entry.showName !== false : null)
    .input('Email', sql.NVarChar(254), (entry.email ?? '').slice(0, 254))
    .input('Message', sql.NVarChar(sql.MAX), entry.message ?? '')
    .input(
      'PreferredDate',
      sql.Date,
      /^\d{4}-\d{2}-\d{2}$/.test(entry.date ?? '') ? entry.date : null,
    )
    .input(
      'PreferredTime',
      sql.VarChar(5),
      /^\d{2}:\d{2}$/.test(entry.time ?? '') ? entry.time : null,
    )
    .input('Topic', sql.NVarChar(150), (entry.topic ?? '').slice(0, 150))
    .input('Status', sql.VarChar(20), (entry.status || 'New').slice(0, 20))
    .input('Delivery', sql.VarChar(20), (entry.delivery || 'Not applicable').slice(0, 20))
    .input('CreatedAt', sql.DateTime2(3), new Date(entry.created))
    .query(`
      INSERT INTO ${table('Entries')}
        (Id, Kind, Name, ShowName, Email, Message, PreferredDate, PreferredTime, Topic, Status, Delivery, CreatedAt)
      VALUES
        (@Id, @Kind, @Name, @ShowName, @Email, @Message, @PreferredDate, @PreferredTime, @Topic, @Status, @Delivery, @CreatedAt);`);
}

async function persist(tx: sql.Transaction, before: Store, after: Store) {
  const request = () => new sql.Request(tx);

  // Media rows first: the rest reference them by id.
  await syncMedia(tx, after);

  if (changed(before.entries, after.entries)) {
    await request().query(`DELETE FROM ${table('Entries')};`);
    for (const entry of after.entries) await insertEntry(tx, entry);
  }

  if (changed(before.copy, after.copy)) {
    await request().query(`DELETE FROM ${table('ContentText')};`);
    for (const [key, value] of Object.entries(after.copy ?? {})) {
      if (!value) continue;
      await request()
        .input('Key', sql.NVarChar(350), key)
        .input('Value', sql.NVarChar(sql.MAX), value)
        .query(
          `INSERT INTO ${table('ContentText')} ([Key], [Value]) VALUES (@Key, @Value);`,
        );
    }
  }

  if (changed(before.visualCopy, after.visualCopy)) {
    await request().query(`DELETE FROM ${table('VisualText')};`);
    for (const [key, value] of Object.entries(after.visualCopy ?? {})) {
      await request()
        .input('Key', sql.NVarChar(350), key)
        .input('Value', sql.NVarChar(sql.MAX), value)
        .query(`INSERT INTO ${table('VisualText')} ([Key], [Value]) VALUES (@Key, @Value);`);
    }
  }

  if (changed(before.media, after.media)) {
    await request().query(`DELETE FROM ${table('ArtworkMedia')};`);
    for (const [slot, reference] of Object.entries(after.media ?? {})) {
      const name = imageRef(reference)?.fileName;
      if (!name) continue;
      await request()
        .input('SlotId', sql.VarChar(2), slot)
        .input('MediaId', sql.UniqueIdentifier, name.slice(0, 36))
        .query(
          `INSERT INTO ${table('ArtworkMedia')} (SlotId, MediaId) VALUES (@SlotId, @MediaId);`,
        );
    }
  }

  if (changed(before.visualImages, after.visualImages)) {
    await request().query(`DELETE FROM ${table('VisualImage')};`);
    for (const [key, url] of Object.entries(after.visualImages ?? {})) {
      const name = imageRef(url)?.fileName;
      if (!name) continue;
      await request()
        .input('Key', sql.NVarChar(350), key)
        .input('MediaId', sql.UniqueIdentifier, name.slice(0, 36))
        .query(`INSERT INTO ${table('VisualImage')} ([Key], MediaId) VALUES (@Key, @MediaId);`);
    }
  }

  if (changed(before.galleryPhotos, after.galleryPhotos)) {
    await request().query(`DELETE FROM ${table('GalleryPhoto')};`);
    for (const [key, urls] of Object.entries(after.galleryPhotos ?? {})) {
      let order = 0;
      for (const url of urls ?? []) {
        const name = imageRef(url)?.fileName;
        if (!name) continue;
        await request()
          .input('Key', sql.NVarChar(350), key)
          .input('MediaId', sql.UniqueIdentifier, name.slice(0, 36))
          .input('SortOrder', sql.Int, order++)
          .query(
            `INSERT INTO ${table('GalleryPhoto')} ([Key], MediaId, SortOrder) VALUES (@Key, @MediaId, @SortOrder);`,
          );
      }
    }
  }

  if (changed(before.removedPhotos, after.removedPhotos)) {
    await request().query(`DELETE FROM ${table('RemovedPhoto')};`);
    for (const [key, srcs] of Object.entries(after.removedPhotos ?? {})) {
      for (const src of srcs ?? []) {
        await request()
          .input('Key', sql.NVarChar(350), key)
          .input('Src', sql.NVarChar(40), String(src).slice(0, 40))
          .query(`INSERT INTO ${table('RemovedPhoto')} ([Key], Src) VALUES (@Key, @Src);`);
      }
    }
  }

  if (changed(before.restoredPages, after.restoredPages)) {
    await request().query(`DELETE FROM ${table('RestoredPage')};`);
    for (const [page, restored] of Object.entries(after.restoredPages ?? {})) {
      if (!restored) continue;
      await request()
        .input('Page', sql.VarChar(40), page)
        .query(`INSERT INTO ${table('RestoredPage')} (Page) VALUES (@Page);`);
    }
  }

  if (changed(before.layouts, after.layouts)) {
    await request().query(`DELETE FROM ${table('PageLayoutBlock')};`);
    for (const [page, blocks] of Object.entries(after.layouts ?? {})) {
      let order = 0;
      for (const block of blocks ?? []) {
        await request()
          .input('Page', sql.NVarChar(40), page)
          .input('BlockId', sql.NVarChar(100), block.id)
          .input('Type', sql.NVarChar(60), block.type)
          .input('Hidden', sql.Bit, Boolean(block.hidden))
          .input('SortOrder', sql.Int, order++)
          .query(`
            INSERT INTO ${table('PageLayoutBlock')} (Page, BlockId, [Type], Hidden, SortOrder)
            VALUES (@Page, @BlockId, @Type, @Hidden, @SortOrder);`);
      }
    }
  }
}
