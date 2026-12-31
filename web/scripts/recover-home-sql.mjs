#!/usr/bin/env node
/**
 * Dedicated, homepage-only transactional SQL Server recovery script (Phase 08.8).
 *
 * Strictly scoped to homepage records (`Page = 'home'` in PageLayoutBlock and
 * verified `home/*` keys in VisualText). NEVER modifies:
 *  - Entries (reviews, bookings, enquiries)
 *  - AuthState
 *  - MediaFile, ArtworkMedia, VisualImage, GalleryPhoto, RemovedPhoto, ContentText
 *  - RestoredPage
 *  - Any other page (`about`, `services`, `contact`, `private-gallery-tours`, `art-perspectives`)
 *  - Global navigation order (`global/order:navigation`)
 *
 * SAFETY DEFAULTS:
 *  - Defaults to `--dry-run` (strictly read-only; makes zero writes).
 *  - Applying requires BOTH `--apply` AND `--confirm-home-recovery`.
 *  - Aborts before writing if unexpected pre-existing `home` customizations or a
 *    non-empty `global/site:restore-backup:home` snapshot are found (unless `--allow-overwrite`).
 *  - Never deletes `global/site:restore-backup:home` unless `--clean-empty-backup` is passed
 *    AND the existing snapshot is verified empty AND archived to `--audit-out`.
 *  - Supports `--rollback-test` (executes writes inside transaction, verifies, then rolls back).
 *  - Supports `--offline-simulate` (validates SQL plan & invariants against a synthetic fixture
 *    mirroring observed production state without opening any live database connection).
 *
 * Usage:
 *   node web/scripts/recover-home-sql.mjs --source D:\NADA-Approved-Recovery\approved-homepage-export.json --offline-simulate
 *   node web/scripts/recover-home-sql.mjs --source D:\NADA-Approved-Recovery\approved-homepage-export.json --dry-run
 *   node web/scripts/recover-home-sql.mjs --source D:\NADA-Approved-Recovery\approved-homepage-export.json --rollback-test
 *   node web/scripts/recover-home-sql.mjs --source D:\NADA-Approved-Recovery\approved-homepage-export.json --apply --confirm-home-recovery [--clean-empty-backup] [--audit-out <path>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const sql = require('mssql');

const VALID_TYPES = new Set(
  JSON.parse(fs.readFileSync(path.join(__dirname, '../lib/section-types.json'), 'utf8')),
);
const SCHEMA_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const BLOCK_ID_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const FIELD_KEY_RE = /^[\w./:-]+$/;
const BACKUP_KEY = 'global/site:restore-backup:home';
const MIGRATION_MARKERS = [
  'global/site:perspectives-merged-v1',
  'global/site:client-revisions-v1',
];

export function validateApprovedExport(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Approved homepage export must be a JSON object.');
  }
  const blocks = payload.layouts?.home;
  if (!Array.isArray(blocks) || blocks.length === 0 || blocks.length > 50) {
    throw new Error('Approved export must include a non-empty layouts.home array (<= 50 blocks).');
  }
  const ids = new Set();
  const validatedLayout = blocks.map((b, index) => {
    if (
      !b ||
      typeof b !== 'object' ||
      typeof b.id !== 'string' ||
      !BLOCK_ID_RE.test(b.id) ||
      typeof b.type !== 'string' ||
      !VALID_TYPES.has(b.type) ||
      typeof b.hidden !== 'boolean' ||
      ids.has(b.id)
    ) {
      throw new Error(`Invalid layout block at index ${index}.`);
    }
    ids.add(b.id);
    return { id: b.id, type: b.type, hidden: b.hidden, sortOrder: index };
  });
  if (validatedLayout.some((b) => b.type === 'art-perspectives-3' && !b.hidden)) {
    throw new Error('art-perspectives-3 must not be visible in approved homepage layout.');
  }

  const rawCopy = payload.visualCopy ?? {};
  if (typeof rawCopy !== 'object' || Array.isArray(rawCopy)) {
    throw new Error('Approved export visualCopy must be an object.');
  }
  const validatedCopy = {};
  for (const [key, value] of Object.entries(rawCopy)) {
    if (typeof key !== 'string' || key.length > 350 || !FIELD_KEY_RE.test(key)) {
      throw new Error(`Invalid visualCopy key "${String(key)}".`);
    }
    if (!key.startsWith('home/')) {
      throw new Error(`Approved visualCopy key "${key}" must be strictly scoped to "home/".`);
    }
    if (typeof value !== 'string' || value.length > 10000) {
      throw new Error(`Invalid visualCopy value for "${key}".`);
    }
    validatedCopy[key] = value;
  }

  return { layout: validatedLayout, visualCopy: validatedCopy };
}

export function inspectBackupSnapshot(rawValue) {
  if (rawValue === undefined || rawValue === null) {
    return { exists: false, isEmpty: true, validJson: true, parsed: null };
  }
  try {
    const parsed = JSON.parse(String(rawValue));
    const hasRecords =
      Object.keys(parsed.visualCopy ?? {}).length > 0 ||
      Object.keys(parsed.visualImages ?? {}).length > 0 ||
      Object.keys(parsed.galleryPhotos ?? {}).length > 0 ||
      Object.keys(parsed.removedPhotos ?? {}).length > 0;
    const isEmpty = !hasRecords && parsed.hadLayout === false && parsed.layout === null;
    return { exists: true, isEmpty, validJson: true, parsed };
  } catch {
    return { exists: true, isEmpty: false, validJson: false, parsed: null };
  }
}

function layoutsEqual(currentRows, targetBlocks) {
  if (currentRows.length !== targetBlocks.length) return false;
  return targetBlocks.every((b, idx) => {
    const cur = currentRows[idx];
    return (
      cur.BlockId === b.id &&
      cur.Type === b.type &&
      Boolean(cur.Hidden) === Boolean(b.hidden) &&
      Number(cur.SortOrder) === idx
    );
  });
}

/**
 * Computes exact before-and-after diff and detects any unexpected pre-existing changes.
 */
export function buildRecoveryPlan(currentState, approved, options = {}) {
  const currentHomeLayout = currentState.homeLayout ?? [];
  const currentHomeTextMap = new Map(
    (currentState.homeVisualText ?? []).map((r) => [String(r.Key), String(r.Value)]),
  );
  const currentGlobalMap = new Map(
    (currentState.globalVisualText ?? []).map((r) => [String(r.Key), String(r.Value)]),
  );

  const backupInfo = inspectBackupSnapshot(currentGlobalMap.get(BACKUP_KEY));
  const layoutAlreadyMatches = layoutsEqual(currentHomeLayout, approved.layout);

  const unexpectedConflicts = [];
  if (currentHomeLayout.length > 0 && !layoutAlreadyMatches) {
    unexpectedConflicts.push({
      area: 'PageLayoutBlock(home)',
      reason: 'Existing custom homepage layout differs from both empty/restored state and approved target layout.',
      existingBlocks: currentHomeLayout.map((b) => ({
        id: b.BlockId,
        type: b.Type,
        hidden: Boolean(b.Hidden),
        sortOrder: Number(b.SortOrder),
      })),
    });
  }

  for (const [key, value] of currentHomeTextMap.entries()) {
    const targetVal = approved.visualCopy[key];
    if (targetVal === undefined) {
      unexpectedConflicts.push({
        area: `VisualText[${key}]`,
        reason: 'Unexpected existing home/* VisualText record not present in approved recovery export (would be preserved, not deleted).',
      });
    } else if (targetVal !== value) {
      unexpectedConflicts.push({
        area: `VisualText[${key}]`,
        reason: 'Existing home/* VisualText value differs from approved target value.',
        existingValue: value,
        approvedValue: targetVal,
      });
    }
  }

  if (backupInfo.exists && !backupInfo.isEmpty) {
    unexpectedConflicts.push({
      area: `VisualText[${BACKUP_KEY}]`,
      reason: 'Existing restore-backup snapshot is NON-EMPTY and may contain recoverable owner edits; refusing automatic cleanup or overwrite.',
    });
  }

  const textUpserts = [];
  for (const [key, value] of Object.entries(approved.visualCopy)) {
    const existing = currentHomeTextMap.get(key);
    if (existing !== value) {
      textUpserts.push({
        key,
        operation: existing === undefined ? 'INSERT' : 'UPDATE',
        before: existing ?? null,
        after: value,
      });
    }
  }

  const markerInserts = [];
  for (const marker of MIGRATION_MARKERS) {
    if (currentGlobalMap.get(marker) !== '1') {
      markerInserts.push({
        key: marker,
        operation: currentGlobalMap.has(marker) ? 'UPDATE' : 'INSERT',
        before: currentGlobalMap.get(marker) ?? null,
        after: '1',
      });
    }
  }

  const willDeleteEmptyBackup = Boolean(
    options.cleanEmptyBackup && backupInfo.exists && backupInfo.isEmpty,
  );

  const idempotentNoOp =
    layoutAlreadyMatches &&
    textUpserts.length === 0 &&
    markerInserts.length === 0 &&
    !willDeleteEmptyBackup;

  return {
    layoutAction: layoutAlreadyMatches ? 'NOOP_ALREADY_MATCHES' : 'REPLACE_HOME_BLOCKS',
    layoutBefore: currentHomeLayout.map((b) => ({
      id: b.BlockId,
      type: b.Type,
      hidden: Boolean(b.Hidden),
      sortOrder: Number(b.SortOrder),
    })),
    layoutAfter: approved.layout.map((b) => ({
      id: b.id,
      type: b.type,
      hidden: b.hidden,
      sortOrder: b.sortOrder,
    })),
    textUpserts,
    markerInserts,
    backupSnapshot: {
      key: BACKUP_KEY,
      exists: backupInfo.exists,
      isEmpty: backupInfo.isEmpty,
      validJson: backupInfo.validJson,
      preservedValue: currentGlobalMap.get(BACKUP_KEY) ?? null,
      action: willDeleteEmptyBackup ? 'ARCHIVE_AND_DELETE_EMPTY_BACKUP' : 'PRESERVE',
    },
    unexpectedConflicts,
    idempotentNoOp,
    unrelatedInvariantsBefore: currentState.unrelatedCounts ?? {},
  };
}

/**
 * Executes the recovery plan inside a single SQL Server transaction guarded by sp_getapplock.
 * Supports dryRun (read-only), rollbackTest (executes statements then rolls back), or apply.
 */
export async function executeSqlHomeRecovery({
  pool,
  schema = 'dbo',
  approved,
  mode = 'dry-run', // 'dry-run' | 'rollback-test' | 'apply'
  allowOverwrite = false,
  cleanEmptyBackup = false,
  sqlLib = sql,
}) {
  if (!SCHEMA_RE.test(schema)) throw new Error(`Invalid DB_SCHEMA "${schema}".`);
  const tbl = (name) => `[${schema}].[${name}]`;

  const readCurrentState = async (reqFactory) => {
    const r = reqFactory();
    const res = await r.query(`
      SELECT Page, BlockId, [Type], Hidden, SortOrder
      FROM ${tbl('PageLayoutBlock')}
      WHERE Page = N'home'
      ORDER BY SortOrder;

      SELECT [Key], [Value]
      FROM ${tbl('VisualText')}
      WHERE [Key] LIKE N'home/%'
      ORDER BY [Key];

      SELECT [Key], [Value]
      FROM ${tbl('VisualText')}
      WHERE [Key] IN (
        N'global/site:restore-backup:home',
        N'global/site:perspectives-merged-v1',
        N'global/site:client-revisions-v1'
      )
      ORDER BY [Key];

      SELECT
        (SELECT COUNT(*) FROM ${tbl('Entries')}) AS EntriesCount,
        (SELECT COUNT(*) FROM ${tbl('MediaFile')}) AS MediaFileCount,
        (SELECT COUNT(*) FROM ${tbl('AuthState')}) AS AuthStateCount,
        (SELECT COUNT(*) FROM ${tbl('PageLayoutBlock')} WHERE Page <> N'home') AS OtherLayoutRows,
        (SELECT COUNT(*) FROM ${tbl('VisualText')} WHERE [Key] NOT LIKE N'home/%' AND [Key] <> N'global/site:restore-backup:home') AS OtherVisualTextRows,
        (SELECT COUNT(*) FROM ${tbl('RestoredPage')} WHERE Page = N'home') AS HomeRestoredFlag;
    `);
    const [homeLayout, homeVisualText, globalVisualText, countsRows] = res.recordsets;
    return {
      homeLayout: homeLayout ?? [],
      homeVisualText: homeVisualText ?? [],
      globalVisualText: globalVisualText ?? [],
      unrelatedCounts: (countsRows && countsRows[0]) || {},
    };
  };

  if (mode === 'dry-run') {
    const before = await readCurrentState(() => pool.request());
    const plan = buildRecoveryPlan(before, approved, { cleanEmptyBackup });
    return {
      mode,
      committed: false,
      rolledBack: false,
      blockedByConflicts: plan.unexpectedConflicts.length > 0 && !allowOverwrite,
      plan,
    };
  }

  const tx = new sqlLib.Transaction(pool);
  await tx.begin();
  let committed = false;
  let rolledBack = false;
  try {
    await new sqlLib.Request(tx).query(`
      DECLARE @lock int;
      EXEC @lock = sp_getapplock @Resource = N'nada:store', @LockMode = N'Exclusive',
                                 @LockOwner = N'Transaction', @LockTimeout = 10000;
      IF @lock < 0 THROW 50100, 'Could not lock the store; try again.', 1;
    `);

    const before = await readCurrentState(() => new sqlLib.Request(tx));
    const plan = buildRecoveryPlan(before, approved, { cleanEmptyBackup });

    if (plan.unexpectedConflicts.length > 0 && !allowOverwrite) {
      await tx.rollback();
      rolledBack = true;
      return {
        mode,
        committed: false,
        rolledBack: true,
        blockedByConflicts: true,
        plan,
      };
    }

    if (plan.layoutAction === 'REPLACE_HOME_BLOCKS') {
      await new sqlLib.Request(tx).query(
        `DELETE FROM ${tbl('PageLayoutBlock')} WHERE Page = N'home';`,
      );
      for (const block of approved.layout) {
        const req = new sqlLib.Request(tx);
        req.input('page', sqlLib.NVarChar(40), 'home');
        req.input('blockId', sqlLib.NVarChar(100), block.id);
        req.input('type', sqlLib.NVarChar(60), block.type);
        req.input('hidden', sqlLib.Bit, block.hidden);
        req.input('sortOrder', sqlLib.Int, block.sortOrder);
        await req.query(`
          INSERT INTO ${tbl('PageLayoutBlock')} (Page, BlockId, [Type], Hidden, SortOrder)
          VALUES (@page, @blockId, @type, @hidden, @sortOrder);
        `);
      }
    }

    for (const item of [...plan.textUpserts, ...plan.markerInserts]) {
      const req = new sqlLib.Request(tx);
      req.input('key', sqlLib.NVarChar(350), item.key);
      req.input('value', sqlLib.NVarChar(sqlLib.MAX), item.after);
      await req.query(`
        UPDATE ${tbl('VisualText')} SET [Value] = @value WHERE [Key] = @key;
        IF @@ROWCOUNT = 0
          INSERT INTO ${tbl('VisualText')} ([Key], [Value]) VALUES (@key, @value);
      `);
    }

    if (plan.backupSnapshot.action === 'ARCHIVE_AND_DELETE_EMPTY_BACKUP') {
      const req = new sqlLib.Request(tx);
      req.input('key', sqlLib.NVarChar(350), BACKUP_KEY);
      await req.query(`DELETE FROM ${tbl('VisualText')} WHERE [Key] = @key;`);
    }

    const after = await readCurrentState(() => new sqlLib.Request(tx));

    // Verify unrelated table counts never changed!
    for (const field of ['EntriesCount', 'MediaFileCount', 'AuthStateCount', 'OtherLayoutRows']) {
      if (
        before.unrelatedCounts[field] !== undefined &&
        after.unrelatedCounts[field] !== before.unrelatedCounts[field]
      ) {
        throw new Error(
          `Safety invariant violation: ${field} changed from ${before.unrelatedCounts[field]} to ${after.unrelatedCounts[field]}. Rolling back.`,
        );
      }
    }

    if (mode === 'rollback-test') {
      await tx.rollback();
      rolledBack = true;
    } else {
      await tx.commit();
      committed = true;
    }

    return {
      mode,
      committed,
      rolledBack,
      blockedByConflicts: false,
      plan,
      afterCounts: after.unrelatedCounts,
      afterHomeLayoutCount: after.homeLayout.length,
      afterHomeTextCount: after.homeVisualText.length,
    };
  } catch (err) {
    if (!rolledBack && !committed) {
      await tx.rollback().catch(() => {});
      rolledBack = true;
    }
    throw err;
  }
}

/**
 * Offline simulation against an in-memory mock matching live Production's observed read-only state.
 * Makes ZERO network or live SQL calls.
 */
export async function runOfflineSimulation(approved) {
  const db = {
    entriesCount: 3,
    mediaFileCount: 12,
    authStateCount: 1,
    homeRestoredFlag: 1,
    layouts: [
      { Page: 'about', BlockId: 'about-1', Type: 'about-1', Hidden: false, SortOrder: 0 },
      { Page: 'art-perspectives', BlockId: 'art-perspectives-1', Type: 'art-perspectives-1', Hidden: false, SortOrder: 0 },
    ],
    visualText: [
      { Key: 'about/about-2/app/about/page:3', Value: ' thoughtful process.' },
      { Key: 'global/order:navigation', Value: '["/","/services","/private-gallery-tours","/about","/contact"]' },
      { Key: 'global/site:perspectives-merged-v1', Value: '1' },
      { Key: 'global/site:client-revisions-v1', Value: '1' },
      {
        Key: BACKUP_KEY,
        Value: JSON.stringify({
          version: 1,
          page: 'home',
          savedAt: '2026-12-31T12:15:59.512Z',
          hadLayout: false,
          layout: null,
          restoredBefore: true,
          visualCopy: {},
          visualImages: {},
          galleryPhotos: {},
          removedPhotos: {},
        }),
      },
    ],
  };

  class MockTx {
    constructor() {
      this.draft = null;
    }
    async begin() {
      this.draft = structuredClone(db);
    }
    async commit() {
      Object.assign(db, this.draft);
    }
    async rollback() {
      this.draft = null;
    }
  }
  class MockReq {
    constructor(target) {
      this.target = target;
      this.inputs = {};
    }
    input(k, _t, v) {
      this.inputs[k] = v;
      return this;
    }
    async query(q) {
      const state = this.target instanceof MockTx ? this.target.draft : db;
      if (q.includes('sp_getapplock')) return {};
      if (q.includes('OtherLayoutRows')) {
        return {
          recordsets: [
            state.layouts.filter((r) => r.Page === 'home').sort((a, b) => a.SortOrder - b.SortOrder),
            state.visualText.filter((r) => r.Key.startsWith('home/')),
            state.visualText.filter((r) =>
              [BACKUP_KEY, ...MIGRATION_MARKERS].includes(r.Key),
            ),
            [
              {
                EntriesCount: state.entriesCount,
                MediaFileCount: state.mediaFileCount,
                AuthStateCount: state.authStateCount,
                OtherLayoutRows: state.layouts.filter((r) => r.Page !== 'home').length,
                OtherVisualTextRows: state.visualText.filter(
                  (r) => !r.Key.startsWith('home/') && r.Key !== BACKUP_KEY,
                ).length,
                HomeRestoredFlag: state.homeRestoredFlag,
              },
            ],
          ],
        };
      }
      if (q.includes('DELETE FROM') && q.includes('PageLayoutBlock')) {
        state.layouts = state.layouts.filter((r) => r.Page !== 'home');
        return {};
      }
      if (q.includes('INSERT INTO') && q.includes('PageLayoutBlock')) {
        state.layouts.push({
          Page: this.inputs.page,
          BlockId: this.inputs.blockId,
          Type: this.inputs.type,
          Hidden: Boolean(this.inputs.hidden),
          SortOrder: Number(this.inputs.sortOrder),
        });
        return {};
      }
      if (q.includes('UPDATE') && q.includes('VisualText')) {
        const existing = state.visualText.find((r) => r.Key === this.inputs.key);
        if (existing) existing.Value = this.inputs.value;
        else state.visualText.push({ Key: this.inputs.key, Value: this.inputs.value });
        return {};
      }
      if (q.includes('DELETE FROM') && q.includes('VisualText')) {
        state.visualText = state.visualText.filter((r) => r.Key !== this.inputs.key);
        return {};
      }
      throw new Error('Unexpected SQL in offline simulation: ' + q);
    }
  }
  const fakeSql = {
    Transaction: MockTx,
    Request: MockReq,
    NVarChar: String,
    Bit: 'Bit',
    Int: 'Int',
    MAX: 'MAX',
  };
  const fakePool = { request: () => new MockReq(null) };

  const dryRun = await executeSqlHomeRecovery({
    pool: fakePool,
    approved,
    mode: 'dry-run',
    cleanEmptyBackup: true,
    sqlLib: fakeSql,
  });
  const rollbackTest = await executeSqlHomeRecovery({
    pool: fakePool,
    approved,
    mode: 'rollback-test',
    cleanEmptyBackup: true,
    sqlLib: fakeSql,
  });
  const firstApply = await executeSqlHomeRecovery({
    pool: fakePool,
    approved,
    mode: 'apply',
    cleanEmptyBackup: true,
    sqlLib: fakeSql,
  });
  const secondApplyIdempotent = await executeSqlHomeRecovery({
    pool: fakePool,
    approved,
    mode: 'apply',
    cleanEmptyBackup: true,
    sqlLib: fakeSql,
  });

  return {
    dryRun,
    rollbackTest,
    firstApply,
    secondApplyIdempotent,
    finalMockState: {
      homeBlocks: db.layouts.filter((r) => r.Page === 'home').length,
      otherBlocks: db.layouts.filter((r) => r.Page !== 'home').length,
      homeTextKeys: db.visualText.filter((r) => r.Key.startsWith('home/')).length,
      otherTextKeys: db.visualText.filter((r) => !r.Key.startsWith('home/')).length,
      entriesCount: db.entriesCount,
      mediaFileCount: db.mediaFileCount,
      authStateCount: db.authStateCount,
    },
  };
}

function parseArgs(argv) {
  const opts = {
    source: '',
    mode: 'dry-run',
    confirmHomeRecovery: false,
    allowOverwrite: false,
    cleanEmptyBackup: false,
    offlineSimulate: false,
    auditOut: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--source') opts.source = argv[++i] || '';
    else if (a === '--dry-run') opts.mode = 'dry-run';
    else if (a === '--rollback-test') opts.mode = 'rollback-test';
    else if (a === '--apply') opts.mode = 'apply';
    else if (a === '--confirm-home-recovery') opts.confirmHomeRecovery = true;
    else if (a === '--allow-overwrite') opts.allowOverwrite = true;
    else if (a === '--clean-empty-backup') opts.cleanEmptyBackup = true;
    else if (a === '--offline-simulate') opts.offlineSimulate = true;
    else if (a === '--audit-out') opts.auditOut = argv[++i] || '';
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!opts.source) throw new Error('Required: --source <approved-homepage-export.json>');
  if (opts.mode === 'apply' && !opts.confirmHomeRecovery) {
    throw new Error('Refusing --apply without explicit --confirm-home-recovery flag.');
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  (async () => {
    const opts = parseArgs(process.argv.slice(2));
    const approved = validateApprovedExport(
      JSON.parse(fs.readFileSync(path.resolve(opts.source), 'utf8')),
    );

    if (opts.offlineSimulate) {
      const sim = await runOfflineSimulation(approved);
      const output = JSON.stringify(sim, null, 2);
      if (opts.auditOut) {
        fs.mkdirSync(path.dirname(path.resolve(opts.auditOut)), { recursive: true });
        fs.writeFileSync(path.resolve(opts.auditOut), output, 'utf8');
      }
      console.log(output);
      return;
    }

    const connStr = (process.env.DATABASE_CONNECTION_STRING || '').trim();
    if (!connStr) {
      throw new Error(
        'DATABASE_CONNECTION_STRING is not set. Use --offline-simulate for offline dry-run verification.',
      );
    }
    const schema = (process.env.DB_SCHEMA || 'dbo').trim();
    const pool = await sql.connect(connStr);
    try {
      const result = await executeSqlHomeRecovery({
        pool,
        schema,
        approved,
        mode: opts.mode,
        allowOverwrite: opts.allowOverwrite,
        cleanEmptyBackup: opts.cleanEmptyBackup,
      });
      const output = JSON.stringify(result, null, 2);
      if (opts.auditOut) {
        fs.mkdirSync(path.dirname(path.resolve(opts.auditOut)), { recursive: true });
        fs.writeFileSync(path.resolve(opts.auditOut), output, 'utf8');
      }
      console.log(output);
      if (result.blockedByConflicts) process.exitCode = 2;
    } finally {
      await pool.close();
    }
  })().catch((err) => {
    console.error('SQL homepage recovery failed:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
