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
import { validateSqlStore } from './store-sql-validation';
import type { Block, Entry, EntryKind, Store } from './store-common';
import { PersistenceUncertainError, SessionAuthorizationError } from './store-common';
import { getProcessOperationGate, OperationCancelledError } from './operation-gate.mjs';

const empty = (): Store => ({ entries: [], copy: {}, media: {} });
// SQL writes already serialize on sp_getapplock; avoid borrowing many local
// pool connections just to wait for that same process-wide write lock.
const localWriteGate = getProcessOperationGate('sql-store-writes', 1, 8);

/**
 * Inspect unreferenced registry rows without deleting their images. A reference
 * can be added after orphan selection; coordinating a remote delete safely
 * requires durable pending-deletion state or an equivalent write barrier.
 * Retain the assets and registry rows until that coordination exists.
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
  if (rows.length)
    console.warn(
      `[media] deferred automatic deletion for ${rows.length} unreferenced registry row(s); assets and records were retained`,
    );
  return [];
}

const table = (name: string) => `${schemaName()}.${name}`;

const SESSION_VERSION_RE = /^(0|[1-9]\d{0,18})$/;
const MAX_SESSION_VERSION = BigInt('9223372036854775807');

function parseSessionVersion(value: unknown): string {
  const version = String(value ?? '');
  if (!SESSION_VERSION_RE.test(version) || BigInt(version) > MAX_SESSION_VERSION)
    throw new Error('Authentication state is missing or invalid.');
  return version;
}

const AUTH_STATE_SELECT = () =>
  `SELECT CONVERT(varchar(20), SessionVersion) AS SessionVersion FROM ${table('AuthState')} WHERE Id = 1;`;

/**
 * Idempotent self-heal for deployments where the AuthState migration has not
 * been applied yet. Creates only the missing AuthState table/row with a random
 * initial version and never resets an existing version, preserving revocation.
 */
async function ensureAuthState(): Promise<void> {
  const schema = schemaName();
  await (await getPool()).request().query(`
    IF OBJECT_ID(N'${schema}.AuthState', N'U') IS NULL
    BEGIN
      CREATE TABLE ${table('AuthState')} (
        Id             tinyint      NOT NULL CONSTRAINT PK_AuthState PRIMARY KEY,
        SessionVersion bigint       NOT NULL,
        UpdatedAt      datetime2(3) NOT NULL CONSTRAINT DF_AuthState_UpdatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_AuthState_Singleton CHECK (Id = 1),
        CONSTRAINT CK_AuthState_SessionVersion CHECK (SessionVersion >= 0)
      );
    END;
    IF NOT EXISTS (
      SELECT 1 FROM ${table('AuthState')} WITH (UPDLOCK, HOLDLOCK) WHERE Id = 1
    )
    BEGIN
      DECLARE @InitialSessionVersion bigint =
        CONVERT(bigint, CRYPT_GEN_RANDOM(8)) & CAST(0x7FFFFFFFFFFFFFFF AS bigint);
      INSERT INTO ${table('AuthState')} (Id, SessionVersion, UpdatedAt)
      VALUES (1, @InitialSessionVersion, SYSUTCDATETIME());
    END;`);
}

/** Read the shared SQL singleton on every authorization check; never cache it per process. */
export async function getSessionVersion(): Promise<string> {
  const read = async () => (await getPool()).request().query(AUTH_STATE_SELECT());
  let result;
  try {
    result = await read();
  } catch (error) {
    // Missing table (migration not applied) or transient schema issue: attempt a
    // bounded, idempotent AuthState initialization before failing closed.
    try {
      await ensureAuthState();
    } catch {
      throw error;
    }
    try {
      result = await read();
    } catch {
      throw error;
    }
  }
  if (result.recordset.length !== 1) {
    try {
      await ensureAuthState();
    } catch (ensureError) {
      throw new Error('Authentication state is missing or invalid.');
    }
    result = await read();
    if (result.recordset.length !== 1)
      throw new Error('Authentication state is missing or invalid.');
  }
  return parseSessionVersion(result.recordset[0].SessionVersion);
}

async function revokeSessionsOnce(): Promise<void> {
  const release = await localWriteGate.acquire();
  try {
    const tx = new sql.Transaction(await getPool());
    await tx.begin();
    try {
      // All store mutations take the application lock before touching
      // AuthState. Keeping logout in that order makes revocation and writes
      // linearizable across processes and avoids lock-order deadlocks.
      await new sql.Request(tx).query(`
        DECLARE @lock int;
        EXEC @lock = sp_getapplock @Resource = N'nada:store', @LockMode = N'Exclusive',
                                   @LockOwner = N'Transaction', @LockTimeout = 10000;
        IF @lock < 0 THROW 50100, 'Could not lock the store; try again.', 1;`);
      const result = await new sql.Request(tx).query(`
        UPDATE ${table('AuthState')}
        SET SessionVersion = SessionVersion + CONVERT(bigint, 1), UpdatedAt = SYSUTCDATETIME()
        OUTPUT CONVERT(varchar(20), inserted.SessionVersion) AS SessionVersion
        WHERE Id = 1;`);
      if (result.recordset.length !== 1) throw new Error('Authentication state is missing or invalid.');
      parseSessionVersion(result.recordset[0].SessionVersion);
      try {
        await tx.commit();
      } catch (commitError) {
        throw new PersistenceUncertainError(commitError);
      }
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    }
  } finally {
    release();
  }
}

/** Revoke sessions in the same lock order as protected store writes. */
export async function revokeSessions(): Promise<void> {
  try {
    await revokeSessionsOnce();
  } catch (error) {
    if (error instanceof PersistenceUncertainError) throw error;
    // If AuthState is missing (migration not applied), initialize it and retry
    // once so logout can be acknowledged only after revocation actually commits.
    try {
      await ensureAuthState();
      await revokeSessionsOnce();
    } catch {
      throw error;
    }
  }
}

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
    // An empty block list is persisted as one sentinel row. A page with no
    // rows means "not customized"; a sentinel means "explicitly empty".
    if (String(row.BlockId) === '') {
      layouts[page] = [];
      continue;
    }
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

export function change<T>(
  fn: (s: Store) => T | Promise<T>,
  signal?: AbortSignal,
  expectedSessionVersion?: string,
): Promise<T> {
  return (async () => {
    if (signal?.aborted) throw new OperationCancelledError();
    // Only the wait for local capacity is cancellable. Once the transaction is
    // open, a later abort is ignored so an accepted write finishes atomically.
    const release = await localWriteGate.acquire(signal);
    try {
      if (signal?.aborted) throw new OperationCancelledError();
      const pool = await getPool();
      // getPool() can wait on a shared connection pool. An abort during that
      // wait must not open a transaction that the caller already abandoned.
      if (signal?.aborted) throw new OperationCancelledError();
      const tx = new sql.Transaction(pool);
      await tx.begin();
      try {
        // @LockTimeout bounds how long sp_getapplock waits to acquire the
        // cross-instance store lock. It is not a deadline for the transaction's
        // own reads and writes, which may legitimately run longer.
        await new sql.Request(tx).query(`
          DECLARE @lock int;
          EXEC @lock = sp_getapplock @Resource = N'nada:store', @LockMode = N'Exclusive',
                                     @LockOwner = N'Transaction', @LockTimeout = 10000;
          IF @lock < 0 THROW 50100, 'Could not lock the store; try again.', 1;`);

        if (expectedSessionVersion !== undefined) {
          // Lock the singleton row through commit. Logout updates this same row,
          // so a protected write and revocation have a clear serial order.
          let currentVersion: string;
          try {
            const auth = await new sql.Request(tx).query(`
              SELECT CONVERT(varchar(20), SessionVersion) AS SessionVersion
              FROM ${table('AuthState')} WITH (UPDLOCK, HOLDLOCK)
              WHERE Id = 1;`);
            if (auth.recordset.length !== 1) throw new Error('Missing authentication state.');
            currentVersion = parseSessionVersion(auth.recordset[0].SessionVersion);
          } catch {
            throw new Error('Authentication state is unavailable.');
          }
          if (currentVersion !== expectedSessionVersion) throw new SessionAuthorizationError();
        }

        const before = await load(tx);
        const draft: Store = structuredClone(before);
        const result = await fn(draft);
        validateSqlStore(draft);
        await persist(tx, before, draft);
        try {
          await tx.commit();
        } catch (commitError) {
          // The server may have applied the transaction even if the commit
          // response was lost. Callers must keep any uploaded media asset.
          throw new PersistenceUncertainError(commitError);
        }
        return result;
      } catch (error) {
        await tx.rollback().catch(() => {});
        throw error;
      }
    } finally {
      release();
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
const MEDIA_REF =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpe?g|png|webp)$/i;
function imageRef(reference: string): { fileName: string; url: string } | null {
  const value = String(reference || '').trim();
  const match = (value.split('/').pop() ?? '').match(MEDIA_REF);
  if (!match) return null;
  const ext = match[2].toLowerCase() === 'jpg' ? 'jpeg' : match[2].toLowerCase();
  const fileName = `${match[1].toLowerCase()}.${ext}`;
  const url = absolute(value) ? value : mediaUrl(fileName);
  if (url.length > 400)
    throw new Error('Invalid store data: media URL exceeds the SQL limit of 400 characters.');
  return { fileName, url };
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
  const newRows = [...referenced].filter(([fileName]) => !existing.has(fileName));
  if (!newRows.length) return;

  // Ask Cloudinary for all sizes at once, not one after another.
  const sizes = await Promise.all(
    newRows.map(([, { url }]) => (absolute(url) ? remoteImageSize(url) : Promise.resolve(null))),
  );

  const statements: Statement[] = [];
  for (const [index, [fileName, { url, root }]] of newRows.entries()) {
    let byteLength = sizes[index] ?? 0;
    let sha256 = Buffer.alloc(32);
    if (sizes[index] === null) {
      try {
        const bytes = await fs.readFile(mediaPath(fileName));
        byteLength = bytes.length;
        sha256 = createHash('sha256').update(bytes).digest();
      } catch {
        // File missing: register the row with zeroes so the GC reports it instead
        // of silently dropping the reference.
      }
    }
    statements.push({
      text: `IF NOT EXISTS (SELECT 1 FROM ${table('MediaFile')} WHERE FileName = @m${index}FileName)
        INSERT INTO ${table('MediaFile')} (Id, FileName, Url, ContentType, ByteLength, Sha256, Root)
        VALUES (@m${index}Id, @m${index}FileName, @m${index}Url, @m${index}ContentType, @m${index}ByteLength, @m${index}Sha256, @m${index}Root);`,
      inputs: [
        [`m${index}Id`, sql.UniqueIdentifier, fileName.slice(0, 36)],
        [`m${index}FileName`, sql.NVarChar(80), fileName],
        [`m${index}Url`, sql.NVarChar(400), url],
        [`m${index}ContentType`, sql.VarChar(20), contentTypeFor(fileName)],
        [`m${index}ByteLength`, sql.Int, byteLength],
        [`m${index}Sha256`, sql.VarBinary(32), sha256],
        [`m${index}Root`, sql.VarChar(20), root],
      ],
    });
  }
  await send(tx, statements);
}

type SqlType = sql.ISqlType | sql.ISqlTypeFactoryWithNoParams;
type Input = readonly [name: string, type: SqlType, value: unknown];
type Statement = { text: string; inputs: readonly Input[] };

/** Statements per request. Far below the driver's parameter limit. */
const STATEMENTS_PER_REQUEST = 150;

/**
 * Send many statements in one round trip. The database can be far away: one
 * request costs about 150 ms here, so one request per row made a single 19-row
 * layout change take more than 2 seconds. Requests still run in the same
 * transaction, so the write stays all-or-nothing.
 */
async function send(tx: sql.Transaction, statements: readonly Statement[]) {
  for (let start = 0; start < statements.length; start += STATEMENTS_PER_REQUEST) {
    const request = new sql.Request(tx);
    const group = statements.slice(start, start + STATEMENTS_PER_REQUEST);
    for (const statement of group) {
      for (const [name, type, value] of statement.inputs) request.input(name, type, value);
    }
    await request.query(group.map((statement) => statement.text).join('\n'));
  }
}

/** Record keys whose value differs between the two sides. */
function changedKeys<T>(
  before: Record<string, T> | undefined,
  after: Record<string, T> | undefined,
) {
  const old = before ?? {};
  const next = after ?? {};
  return [...new Set([...Object.keys(old), ...Object.keys(next)])].filter(
    (key) => !Object.is(old[key], next[key]) && changed(old[key], next[key]),
  );
}

async function persist(tx: sql.Transaction, before: Store, after: Store) {
  // Media rows first: the rest reference them by id.
  await syncMedia(tx, after);

  // Unique parameter names across the whole write, so statements can share a request.
  let params = 0;
  const param = (type: SqlType, value: unknown) => {
    const name = `p${params++}`;
    return { token: `@${name}`, input: [name, type, value] as Input };
  };
  const insert = (
    tableName: string,
    columns: readonly string[],
    values: readonly ReturnType<typeof param>[],
  ): Statement => ({
    text: `INSERT INTO ${table(tableName)} (${columns.join(', ')}) VALUES (${values.map((v) => v.token).join(', ')});`,
    inputs: values.map((v) => v.input),
  });
  const remove = (
    tableName: string,
    column: string,
    values: readonly unknown[],
    type: SqlType,
  ): Statement => {
    const all = values.map((value) => param(type, value));
    return {
      text: `DELETE FROM ${table(tableName)} WHERE [${column}] IN (${all.map((v) => v.token).join(', ')});`,
      inputs: all.map((v) => v.input),
    };
  };

  if (changed(before.entries, after.entries)) {
    const statements: Statement[] = [{ text: `DELETE FROM ${table('Entries')};`, inputs: [] }];
    for (const entry of after.entries) {
      statements.push(
        insert(
          'Entries',
          [
            'Id',
            'Kind',
            'Name',
            'ShowName',
            'Email',
            'Message',
            'PreferredDate',
            'PreferredTime',
            'Topic',
            'Status',
            'Delivery',
            'CreatedAt',
          ],
          [
            param(sql.UniqueIdentifier, entry.id),
            param(sql.VarChar(10), entry.kind),
            param(sql.NVarChar(120), entry.name),
            param(sql.Bit, entry.kind === 'review' ? entry.showName !== false : null),
            param(sql.NVarChar(254), entry.email),
            param(sql.NVarChar(sql.MAX), entry.message ?? ''),
            param(sql.Date, entry.date || null),
            param(sql.VarChar(5), entry.time || null),
            param(sql.NVarChar(150), entry.topic),
            param(sql.VarChar(20), entry.status || 'New'),
            param(sql.VarChar(20), entry.delivery || 'Not applicable'),
            param(sql.DateTime2(3), new Date(entry.created)),
          ],
        ),
      );
    }
    await send(tx, statements);
  }

  if (changed(before.copy, after.copy)) {
    const statements: Statement[] = [{ text: `DELETE FROM ${table('ContentText')};`, inputs: [] }];
    for (const [key, value] of Object.entries(after.copy ?? {})) {
      statements.push(
        insert(
          'ContentText',
          ['[Key]', '[Value]'],
          [param(sql.NVarChar(350), key), param(sql.NVarChar(sql.MAX), value)],
        ),
      );
    }
    await send(tx, statements);
  }

  if (changed(before.visualCopy, after.visualCopy)) {
    const statements: Statement[] = [{ text: `DELETE FROM ${table('VisualText')};`, inputs: [] }];
    for (const [key, value] of Object.entries(after.visualCopy ?? {})) {
      statements.push(
        insert(
          'VisualText',
          ['[Key]', '[Value]'],
          [param(sql.NVarChar(350), key), param(sql.NVarChar(sql.MAX), value)],
        ),
      );
    }
    await send(tx, statements);
  }

  if (changed(before.media, after.media)) {
    const statements: Statement[] = [{ text: `DELETE FROM ${table('ArtworkMedia')};`, inputs: [] }];
    for (const [slot, reference] of Object.entries(after.media ?? {})) {
      const name = imageRef(reference)?.fileName;
      if (!name)
        throw new Error(`Invalid store data: media[${slot}] is not a supported image reference.`);
      statements.push(
        insert(
          'ArtworkMedia',
          ['SlotId', 'MediaId'],
          [param(sql.VarChar(2), slot), param(sql.UniqueIdentifier, name.slice(0, 36))],
        ),
      );
    }
    await send(tx, statements);
  }

  if (changed(before.visualImages, after.visualImages)) {
    const oldImages = before.visualImages ?? {};
    const newImages = after.visualImages ?? {};
    const keys = changedKeys(oldImages, newImages);
    if (keys.length) {
      const statements: Statement[] = [remove('VisualImage', 'Key', keys, sql.NVarChar(350))];
      for (const key of keys) {
        // Deleted keys only need the DELETE above; requiring a replacement
        // image here made every image removal fail validation.
        if (!newImages[key]) continue;
        const name = imageRef(newImages[key])?.fileName;
        if (!name)
          throw new Error(
            `Invalid store data: visualImages[${key}] is not a supported image reference.`,
          );
        statements.push(
          insert(
            'VisualImage',
            ['[Key]', 'MediaId'],
            [param(sql.NVarChar(350), key), param(sql.UniqueIdentifier, name.slice(0, 36))],
          ),
        );
      }
      await send(tx, statements);
    }
  }

  if (changed(before.galleryPhotos, after.galleryPhotos)) {
    const oldGallery = before.galleryPhotos ?? {};
    const newGallery = after.galleryPhotos ?? {};
    const keys = changedKeys(oldGallery, newGallery);
    if (keys.length) {
      const statements: Statement[] = [remove('GalleryPhoto', 'Key', keys, sql.NVarChar(350))];
      for (const key of keys) {
        let order = 0;
        for (const url of newGallery[key] ?? []) {
          const name = imageRef(url)?.fileName;
          if (!name)
            throw new Error(
              `Invalid store data: galleryPhotos[${key}] contains an unsupported image reference.`,
            );
          statements.push(
            insert(
              'GalleryPhoto',
              ['[Key]', 'MediaId', 'SortOrder'],
              [
                param(sql.NVarChar(350), key),
                param(sql.UniqueIdentifier, name.slice(0, 36)),
                param(sql.Int, order++),
              ],
            ),
          );
        }
      }
      await send(tx, statements);
    }
  }

  if (changed(before.removedPhotos, after.removedPhotos)) {
    const oldRemoved = before.removedPhotos ?? {};
    const newRemoved = after.removedPhotos ?? {};
    const keys = changedKeys(oldRemoved, newRemoved);
    if (keys.length) {
      const statements: Statement[] = [remove('RemovedPhoto', 'Key', keys, sql.NVarChar(350))];
      for (const key of keys) {
        for (const src of newRemoved[key] ?? []) {
          statements.push(
            insert(
              'RemovedPhoto',
              ['[Key]', 'Src'],
              [param(sql.NVarChar(350), key), param(sql.NVarChar(40), src)],
            ),
          );
        }
      }
      await send(tx, statements);
    }
  }

  if (changed(before.restoredPages, after.restoredPages)) {
    const oldPages = before.restoredPages ?? {};
    const newPages = after.restoredPages ?? {};
    const pages = changedKeys(oldPages, newPages);
    if (pages.length) {
      const statements: Statement[] = [remove('RestoredPage', 'Page', pages, sql.VarChar(40))];
      for (const page of pages) {
        if (!newPages[page]) continue;
        statements.push(insert('RestoredPage', ['Page'], [param(sql.VarChar(40), page)]));
      }
      await send(tx, statements);
    }
  }

  if (changed(before.layouts, after.layouts)) {
    const oldLayouts = before.layouts ?? {};
    const newLayouts = after.layouts ?? {};
    // Only the pages whose block list changed: a hide or a move touches one page.
    const pages = changedKeys(oldLayouts, newLayouts);
    if (pages.length) {
      const statements: Statement[] = [remove('PageLayoutBlock', 'Page', pages, sql.NVarChar(40))];
      for (const page of pages) {
        // A removed page (restore) only needs the DELETE above. A page that is
        // still present with zero blocks needs an explicit empty marker.
        if (!(page in newLayouts)) continue;
        const blocks = newLayouts[page] ?? [];
        if (!blocks.length) {
          // Preserve an explicitly saved empty page. Without a row, the next
          // read would treat the page as untouched and restore its defaults.
          statements.push(
            insert(
              'PageLayoutBlock',
              ['Page', 'BlockId', '[Type]', 'Hidden', 'SortOrder'],
              [
                param(sql.NVarChar(40), page),
                param(sql.NVarChar(100), ''),
                param(sql.NVarChar(60), ''),
                param(sql.Bit, false),
                param(sql.Int, 0),
              ],
            ),
          );
          continue;
        }
        let order = 0;
        for (const block of blocks) {
          statements.push(
            insert(
              'PageLayoutBlock',
              ['Page', 'BlockId', '[Type]', 'Hidden', 'SortOrder'],
              [
                param(sql.NVarChar(40), page),
                param(sql.NVarChar(100), block.id),
                param(sql.NVarChar(60), block.type),
                param(sql.Bit, Boolean(block.hidden)),
                param(sql.Int, order++),
              ],
            ),
          );
        }
      }
      await send(tx, statements);
    }
  }
}
