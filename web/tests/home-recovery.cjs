// Isolated unit tests for web/scripts/apply-home-recovery.mjs (Phase 08.7).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const ts = require('typescript');

require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    f,
  );

const { validateSqlStore } = require('../lib/store-sql-validation.ts');

(async () => {
  const mod = await import(
    pathToFileURL(path.join(__dirname, '../scripts/apply-home-recovery.mjs')).href
  );
  const candidatePath = path.join(
    __dirname,
    '../../artifacts/recovery/NADA_Home_Recovery_Candidate.json',
  );
  const candidate = fs.existsSync(candidatePath)
    ? JSON.parse(fs.readFileSync(candidatePath, 'utf8'))
    : {
        candidateOverlay: {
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
          },
        },
        reviewOnly: {
          perspectivesHeading: ['Finding the right artwork', 'Contemporary art specializations.'],
          interestOrder: [
            'Emerging artists',
            'Contemporary Canadian art',
            'Inuit art',
            'Contemporary photography',
            'Sculpture and three-dimensional works',
          ],
        },
      };

  // 1. Environment safety interlocks
  assert.throws(
    () => mod.assertLocalIsolation({ STORE_DRIVER: 'sqlserver' }),
    /STORE_DRIVER/,
  );
  assert.throws(
    () => mod.assertLocalIsolation({ STORE_DRIVER: 'json', DATABASE_CONNECTION_STRING: 'Server=x' }),
    /DATABASE_CONNECTION_STRING/,
  );
  mod.assertLocalIsolation({ STORE_DRIVER: 'json', DATABASE_CONNECTION_STRING: '' });
  console.log('PASS isolation interlocks reject SQL Server config');

  // 2. Merge preserves unrelated pages, entries, media, and restoredPages.home
  const baseStore = {
    entries: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        kind: 'review',
        name: 'Synthetic Client',
        showName: true,
        email: 'synthetic@example.invalid',
        message: 'Great advisory.',
        date: '',
        time: '',
        topic: '',
        status: 'Published',
        created: '2026-12-20T12:00:00.000Z',
        delivery: 'Not applicable',
      },
    ],
    copy: {},
    media: {},
    restoredPages: { home: true },
    layouts: {
      about: [{ id: 'about-1', type: 'about-1', hidden: false }],
    },
    visualCopy: {
      'about/about-2/app/about/page:3': ' thoughtful process.',
      'global/order:navigation': '["/","/services","/private-gallery-tours","/about","/contact"]',
    },
    visualImages: {},
    galleryPhotos: {},
    removedPhotos: {},
  };

  const { store, summary } = mod.mergeHomeRecovery(baseStore, candidate, {
    includeReviewed: true,
  });
  validateSqlStore(store);

  assert.equal(store.layouts.home.length, 11);
  assert.deepEqual(
    store.layouts.home.filter((b) => !b.hidden).map((b) => b.id),
    ['home-1', 'home-5', 'art-perspectives-1', 'art-perspectives-2', 'home-7', 'home-booking', 'home-8'],
  );
  assert.deepEqual(
    store.layouts.home.filter((b) => b.hidden).map((b) => b.id),
    ['home-2', 'home-3', 'home-4', 'home-6'],
  );
  assert.equal(
    store.layouts.home.some((b) => b.type === 'art-perspectives-3'),
    false,
  );
  assert.equal(store.visualCopy['home/home-5/service.0.title'], 'Art procurement for the office');
  assert.equal(
    store.visualCopy['home/home-5/service.1.title'],
    'Collaboration with design projects',
  );
  assert.equal(
    store.visualCopy['home/art-perspectives-2/app/art-perspectives/page:1'],
    'Finding the right artwork',
  );
  assert.equal(
    store.visualCopy['home/art-perspectives-2/app/art-perspectives/page:2'],
    'Contemporary art ',
  );
  assert.equal(
    store.visualCopy['home/art-perspectives-2/app.art-perspectives.page.extra.1'],
    'specializations.',
  );
  assert.equal(store.visualCopy['home/art-perspectives-2/interest.0'], 'Emerging artists');
  assert.equal(store.visualCopy['home/art-perspectives-2/interest.1'], 'Contemporary Canadian art');
  assert.equal(store.visualCopy['home/art-perspectives-2/interest.2'], 'Inuit art');
  assert.equal(store.visualCopy['home/art-perspectives-2/interest.3'], 'Contemporary photography');
  assert.equal(
    store.visualCopy['home/art-perspectives-2/interest.4'],
    'Sculpture and three-dimensional works',
  );
  // Unrelated records and restoredPages.home preserved intact
  assert.deepEqual(store.entries, baseStore.entries);
  assert.deepEqual(store.layouts.about, baseStore.layouts.about);
  assert.equal(store.visualCopy['about/about-2/app/about/page:3'], ' thoughtful process.');
  assert.deepEqual(store.restoredPages, { home: true });
  assert.equal(summary.layoutBlocks, 11);
  console.log('PASS recovery merge preserves unrelated records, validates SQL limits, and maps fields accurately');

  // 3. Rejects invalid section types, non-home keys, or visible art-perspectives-3
  assert.throws(
    () =>
      mod.mergeHomeRecovery(baseStore, {
        candidateOverlay: {
          layouts: { home: [{ id: 'bad', type: 'unknown-type', hidden: false }] },
          visualCopy: {},
        },
      }),
    /not a supported section type/,
  );
  assert.throws(
    () =>
      mod.mergeHomeRecovery(baseStore, {
        candidateOverlay: {
          layouts: { home: [{ id: 'home-1', type: 'home-1', hidden: false }] },
          visualCopy: { 'about/about-1/title': 'Should fail' },
        },
      }),
    /outside the homepage/,
  );
  assert.throws(
    () =>
      mod.mergeHomeRecovery(baseStore, {
        candidateOverlay: {
          layouts: { home: [{ id: 'art-perspectives-3', type: 'art-perspectives-3', hidden: false }] },
          visualCopy: {},
        },
      }),
    /art-perspectives-3/,
  );
  console.log('PASS invalid section types, non-home keys, and visible art-perspectives-3 rejected');

  // 4. Smoke test atomic file output on disposable temp dir
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-home-rec-test-'));
  try {
    const outFile = path.join(dir, 'store.json');
    fs.writeFileSync(outFile, JSON.stringify(baseStore, null, 2));
    const { store: merged } = mod.mergeHomeRecovery(
      JSON.parse(fs.readFileSync(outFile, 'utf8')),
      candidate,
      { includeReviewed: true },
    );
    fs.writeFileSync(outFile, JSON.stringify(merged, null, 2));
    const persisted = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    assert.equal(persisted.layouts.home.length, 11);
    assert.equal(persisted.visualCopy['about/about-2/app/about/page:3'], ' thoughtful process.');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('PASS disposable JSON persistence round-trip verified');
  console.log('4 home recovery checks passed');
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
