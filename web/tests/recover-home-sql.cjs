// Offline tests for web/scripts/recover-home-sql.mjs (Phase 08.8).
// Verifies schema validation, drift/conflict detection, non-empty backup preservation,
// transactional rollback, idempotency, and preservation of unrelated records with zero live SQL calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const mod = await import(
    pathToFileURL(path.join(__dirname, '../scripts/recover-home-sql.mjs')).href
  );
  const candidatePath = path.join(
    __dirname,
    '../../artifacts/recovery/isolated-preview-data/store.json',
  );
  const approvedExport = fs.existsSync(candidatePath)
    ? (() => {
        const rawStore = JSON.parse(fs.readFileSync(candidatePath, 'utf8'));
        return {
          layouts: { home: rawStore.layouts.home },
          visualCopy: Object.fromEntries(
            Object.entries(rawStore.visualCopy).filter(([k]) => k.startsWith('home/')),
          ),
        };
      })()
    : {
        layouts: {
          home: [
            { id: 'home-1', type: 'home-1', hidden: false },
            { id: 'home-2', type: 'home-2', hidden: true },
            { id: 'home-3', type: 'home-3', hidden: true },
            { id: 'home-4', type: 'home-4', hidden: true },
            { id: 'home-5', type: 'home-5', hidden: false },
            { id: 'home-6', type: 'home-6', hidden: true },
            { id: 'art-perspectives-1', type: 'art-perspectives-1', hidden: false },
            { id: 'art-perspectives-2', type: 'art-perspectives-2', hidden: false },
            { id: 'home-7', type: 'home-7', hidden: false },
            { id: 'home-booking', type: 'private-gallery-tours-3', hidden: false },
            { id: 'home-8', type: 'home-8', hidden: false },
          ],
        },
        visualCopy: {
          'home/home-5/service.0.title': 'Art procurement for the office',
          'home/home-5/service.1.title': 'Collaboration with design projects',
          'home/home-2/order:gallery':
            '["/api/art/13","/api/art/18","/api/art/12","/api/art/17","/api/art/2","/api/art/10","/api/art/14"]',
          'home/art-perspectives-2/app/art-perspectives/page:1': 'Finding the right artwork',
          'home/art-perspectives-2/app/art-perspectives/page:2': 'Contemporary art ',
          'home/art-perspectives-2/app.art-perspectives.page.extra.1': 'specializations.',
          'home/art-perspectives-2/interest.0': 'Emerging artists',
          'home/art-perspectives-2/interest.1': 'Contemporary Canadian art',
          'home/art-perspectives-2/interest.2': 'Inuit art',
          'home/art-perspectives-2/interest.3': 'Contemporary photography',
          'home/art-perspectives-2/interest.4': 'Sculpture and three-dimensional works',
        },
      };

  // 1. Validate approved export
  const approved = mod.validateApprovedExport(approvedExport);
  assert.equal(approved.layout.length, 11);
  assert.equal(Object.keys(approved.visualCopy).length, 11);
  console.log('PASS approved homepage export validated cleanly');

  // 2. Reject non-home keys or visible art-perspectives-3
  assert.throws(
    () =>
      mod.validateApprovedExport({
        layouts: { home: approved.layout },
        visualCopy: { 'about/about-1/title': 'bad' },
      }),
    /strictly scoped to "home\/"/,
  );
  assert.throws(
    () =>
      mod.validateApprovedExport({
        layouts: { home: [{ id: 'art-perspectives-3', type: 'art-perspectives-3', hidden: false }] },
        visualCopy: {},
      }),
    /art-perspectives-3/,
  );
  console.log('PASS out-of-scope keys and visible art-perspectives-3 rejected');

  // 3. Offline simulation: dry-run, rollback-test, apply, and idempotent second apply
  const sim = await mod.runOfflineSimulation(approved);
  assert.equal(sim.dryRun.committed, false);
  assert.equal(sim.dryRun.blockedByConflicts, false);
  assert.equal(sim.dryRun.plan.layoutAction, 'REPLACE_HOME_BLOCKS');
  assert.equal(sim.dryRun.plan.textUpserts.length, 11);
  assert.equal(sim.dryRun.plan.backupSnapshot.isEmpty, true);
  assert.equal(sim.dryRun.plan.backupSnapshot.action, 'ARCHIVE_AND_DELETE_EMPTY_BACKUP');

  assert.equal(sim.rollbackTest.committed, false);
  assert.equal(sim.rollbackTest.rolledBack, true);
  assert.equal(sim.rollbackTest.afterHomeLayoutCount, 11);
  assert.equal(sim.rollbackTest.afterHomeTextCount, 11);

  assert.equal(sim.firstApply.committed, true);
  assert.equal(sim.firstApply.rolledBack, false);
  assert.equal(sim.firstApply.afterHomeLayoutCount, 11);
  assert.equal(sim.firstApply.afterHomeTextCount, 11);

  // Second run must be an exact idempotent no-op!
  assert.equal(sim.secondApplyIdempotent.committed, true);
  assert.equal(sim.secondApplyIdempotent.plan.idempotentNoOp, true);
  assert.equal(sim.secondApplyIdempotent.plan.layoutAction, 'NOOP_ALREADY_MATCHES');
  assert.equal(sim.secondApplyIdempotent.plan.textUpserts.length, 0);

  // Unrelated records preserved identically
  assert.equal(sim.finalMockState.otherBlocks, 2);
  assert.equal(sim.finalMockState.otherTextKeys, 4);
  assert.equal(sim.finalMockState.entriesCount, 3);
  assert.equal(sim.finalMockState.mediaFileCount, 12);
  assert.equal(sim.finalMockState.authStateCount, 1);
  console.log('PASS offline SQL dry-run, rollback, apply, idempotency, and unrelated-record preservation verified');

  // 4. Conflict detection blocks writes when unexpected home edits or NON-EMPTY restore backup exist
  const planWithConflict = mod.buildRecoveryPlan(
    {
      homeLayout: [{ Page: 'home', BlockId: 'home-1', Type: 'home-1', Hidden: false, SortOrder: 0 }],
      homeVisualText: [
        { Key: 'home/home-5/service.0.title', Value: 'Different owner edit' },
      ],
      globalVisualText: [
        {
          Key: 'global/site:restore-backup:home',
          Value: JSON.stringify({
            version: 1,
            page: 'home',
            savedAt: '2026-12-31T12:15:59.512Z',
            hadLayout: true,
            layout: [{ id: 'home-1', type: 'home-1', hidden: false }],
            restoredBefore: false,
            visualCopy: { 'home/home-1/x': 'precious backup' },
            visualImages: {},
            galleryPhotos: {},
            removedPhotos: {},
          }),
        },
      ],
    },
    approved,
    { cleanEmptyBackup: true },
  );
  assert.equal(planWithConflict.unexpectedConflicts.length, 3);
  assert.equal(planWithConflict.backupSnapshot.isEmpty, false);
  assert.equal(planWithConflict.backupSnapshot.action, 'PRESERVE');
  console.log('PASS unexpected edits and non-empty backup snapshot trigger safety block and preserve backup');

  console.log('4 SQL recovery safety checks passed');
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
