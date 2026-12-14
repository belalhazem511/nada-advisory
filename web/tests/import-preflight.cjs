const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const preflightModulePromise = import('../scripts/lib/import-preflight.mjs');

const mediaName = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp';
const mediaUrl = `https://res.cloudinary.com/test/image/upload/v1/nada/${mediaName}`;
const authMarker = 'AUTH_STATE_SYNTHETIC_MARKER_DO_NOT_IMPORT';
const makeStore = () => ({
  entries: [{
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    kind: 'review',
    name: 'Zoë — مرحباً',
    showName: false,
    email: 'synthetic@example.test',
    message: 'Punctuation: <>& and multiline\ncontent',
    date: '',
    time: '',
    topic: '',
    status: 'Pending',
    created: '2026-12-12T10:20:30.000Z',
    delivery: 'Not applicable',
  }],
  copy: { heading: 'Synthetic text' },
  media: { 1: mediaUrl },
  galleryPhotos: { gallery: [mediaUrl] },
  removedPhotos: { gallery: ['/api/art/1'] },
  restoredPages: { home: true },
  visualCopy: {},
  visualImages: {},
  layouts: { home: [{ id: 'hero', type: 'hero', hidden: false }] },
});
const makeCurrentStore = () => ({
  ...makeStore(),
  authState: { sessionVersion: authMarker },
  authStateInitialized: true,
});

async function run() {
  const {
    afterImportPreflight,
    formatPreflightIssues,
    hasDuplicateJsonObjectKeys,
    importableStore,
    NON_IMPORTED_STORE_FIELDS,
    preflightImport,
    writeImportedMedia,
  } = await preflightModulePromise;
  let checks = 0;
  const check = async (label, action) => {
    await action();
    checks += 1;
    console.log(`PASS ${label}`);
  };
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nada-import-preflight-'));
  const sourceMediaDir = path.join(root, 'source', 'media');
  const targetRoot = path.join(root, 'target');
  const targetEnv = { MEDIA_ROOT: targetRoot };
  const originalBytes = Buffer.from('synthetic-small-media-fixture');

  try {
    await fs.mkdir(sourceMediaDir, { recursive: true });
    await fs.writeFile(path.join(sourceMediaDir, mediaName), originalBytes);

    await check('JSON duplicate object keys are detected before parsing', async () => {
      assert.equal(hasDuplicateJsonObjectKeys('{"a":1,"nested":{"x":1,"x":2}}'), true);
      assert.equal(hasDuplicateJsonObjectKeys('{"a":"\\\"x\\\"","b":[1,2]}'), false);
      assert.throws(() => hasDuplicateJsonObjectKeys('{]'), /Invalid JSON/);
    });

    await check('valid synthetic data and referenced media pass read-only preflight', async () => {
      const { issues, mediaHashes } = await preflightImport(makeStore(), { sourceMediaDir, targetEnv });
      assert.deepEqual(issues, []);
      assert.equal(mediaHashes.get(mediaName)?.length, 64);
      await fs.access(path.join(sourceMediaDir, mediaName));
      await assert.rejects(fs.access(path.join(targetRoot, 'media')));
    });

    await check('current stores with authentication-state fields pass preflight', async () => {
      const { issues } = await preflightImport(makeCurrentStore(), { sourceMediaDir, targetEnv });
      assert.deepEqual(issues, []);
      assert.deepEqual(NON_IMPORTED_STORE_FIELDS, ['authState', 'authStateInitialized']);
    });

    await check('authentication state is excluded from the import plan without mutating the source', async () => {
      const store = makeCurrentStore();
      const planStore = importableStore(store);
      assert.equal('authState' in planStore, false);
      assert.equal('authStateInitialized' in planStore, false);
      assert.equal(store.authState.sessionVersion, authMarker);
      assert.equal(store.authStateInitialized, true);
      assert.deepEqual(planStore.entries, store.entries);
      assert.deepEqual(planStore.copy, store.copy);
      assert.deepEqual(planStore.media, store.media);
      assert.deepEqual(planStore.layouts, store.layouts);
    });

    await check('unknown store fields are still rejected alongside authentication fields', async () => {
      const store = makeCurrentStore();
      store.unexpectedBusinessField = { synthetic: true };
      const { issues } = await preflightImport(store, { sourceMediaDir, targetEnv });
      assert.ok(issues.some((entry) => entry.code === 'unsupported_field' && /^store\[\d+\]$/.test(entry.field)));
    });

    await check('authentication fields do not suppress malformed business-data rejection', async () => {
      const store = makeCurrentStore();
      store.entries[0].topic = 'x'.repeat(151);
      const { issues } = await preflightImport(store, { sourceMediaDir, targetEnv });
      assert.ok(issues.some((entry) => entry.field === 'entries[0].topic' && entry.code === 'exceeds_sql_length'));
    });

    await check('importer plan is built from the authentication-stripped store', async () => {
      const source = await fs.readFile(path.resolve(__dirname, '../scripts/db-import.mjs'), 'utf8');
      assert.match(source, /buildPlan\(\s*importableStore\(store\)\s*,/);
    });

    await check('actual importer dry-run accepts current stores without importing authentication state', async () => {
      const cliSource = path.join(root, 'cli-current');
      await fs.mkdir(path.join(cliSource, 'media'), { recursive: true });
      await fs.writeFile(path.join(cliSource, 'store.json'), JSON.stringify(makeCurrentStore()));
      await fs.writeFile(path.join(cliSource, 'media', mediaName), originalBytes);
      const cliTarget = path.join(root, 'cli-current-target');
      const result = spawnSync(process.execPath, [
        path.resolve(__dirname, '../scripts/db-import.mjs'), '--dry-run', `--dir=${cliSource}`,
      ], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: root, MEDIA_ROOT: cliTarget } });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Dry run: no files written, no database connection opened/);
      assert.doesNotMatch(result.stdout, new RegExp(authMarker));
      assert.doesNotMatch(result.stderr, new RegExp(authMarker));
      assert.doesNotMatch(result.stdout, /AuthState/);
      await assert.rejects(fs.access(cliTarget));
    });

    await check('actual importer dry-run reports valid data without opening SQL or writing files', async () => {
      const cliSource = path.join(root, 'cli-valid');
      await fs.mkdir(path.join(cliSource, 'media'), { recursive: true });
      await fs.writeFile(path.join(cliSource, 'store.json'), JSON.stringify(makeStore()));
      await fs.writeFile(path.join(cliSource, 'media', mediaName), originalBytes);
      const result = spawnSync(process.execPath, [
        path.resolve(__dirname, '../scripts/db-import.mjs'), '--dry-run', `--dir=${cliSource}`,
      ], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: root, MEDIA_ROOT: path.join(root, 'cli-target') } });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Dry run: no files written, no database connection opened/);
      await assert.rejects(fs.access(path.join(root, 'cli-target')));
    });

    await check('actual importer rejects invalid input before database or filesystem writes', async () => {
      const cliSource = path.join(root, 'cli-invalid');
      await fs.mkdir(path.join(cliSource, 'media'), { recursive: true });
      const store = makeStore();
      store.entries[0].name = 'PRIVATE_SYNTHETIC_RECORD_MARKER';
      store.entries[0].topic = 'x'.repeat(151);
      await fs.writeFile(path.join(cliSource, 'store.json'), JSON.stringify(store));
      await fs.writeFile(path.join(cliSource, 'media', mediaName), originalBytes);
      const cliTarget = path.join(root, 'cli-invalid-target');
      const result = spawnSync(process.execPath, [
        path.resolve(__dirname, '../scripts/db-import.mjs'), `--dir=${cliSource}`,
      ], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: root, MEDIA_ROOT: cliTarget } });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /entries\[0\]\.topic: exceeds_sql_length/);
      assert.doesNotMatch(result.stderr, /PRIVATE_SYNTHETIC_RECORD_MARKER/);
      await assert.rejects(fs.access(cliTarget));
    });

    await check('invalid values and duplicate IDs prevent the persistence callback', async () => {
      const store = makeStore();
      store.entries.push({ ...store.entries[0] });
      store.entries[0].topic = 'private-synthetic-marker'.repeat(20);
      store.layouts.home.push({ id: 'hero', type: 'hero', hidden: false });
      let persistenceCalls = 0;
      await assert.rejects(
        afterImportPreflight(store, { sourceMediaDir, targetEnv }, () => { persistenceCalls += 1; }),
        /duplicate_identifier|exceeds_sql_length/,
      );
      assert.equal(persistenceCalls, 0);
      const result = await preflightImport(store, { sourceMediaDir, targetEnv });
      const safeReport = formatPreflightIssues(result.issues);
      assert.match(safeReport, /entries\[0\]\.topic: exceeds_sql_length/);
      assert.doesNotMatch(safeReport, /private-synthetic-marker/);
      await assert.rejects(fs.access(path.join(targetRoot, 'media')));
    });

    await check('missing referenced media rejects the complete dataset before persistence', async () => {
      const store = makeStore();
      store.visualImages.hero = mediaUrl.replace(mediaName, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc.png');
      let persistenceCalls = 0;
      await assert.rejects(
        afterImportPreflight(store, { sourceMediaDir, targetEnv }, () => { persistenceCalls += 1; }),
        /media_missing_or_unreadable/,
      );
      assert.equal(persistenceCalls, 0);
    });

    await check('target media conflicts are rejected without replacing existing bytes', async () => {
      const targetMedia = path.join(targetRoot, 'media');
      await fs.mkdir(targetMedia, { recursive: true });
      const existing = Buffer.from('existing-target-asset');
      await fs.writeFile(path.join(targetMedia, mediaName), existing);
      const { issues } = await preflightImport(makeStore(), { sourceMediaDir, targetEnv });
      assert.ok(issues.some((entry) => entry.code === 'target_media_conflict'));
      assert.deepEqual(await fs.readFile(path.join(targetMedia, mediaName)), existing);
      await fs.rm(targetMedia, { recursive: true });
    });

    await check('media installation is create-only and idempotent for identical bytes', async () => {
      const first = await writeImportedMedia(mediaName, originalBytes, targetEnv);
      const second = await writeImportedMedia(mediaName, originalBytes, targetEnv);
      assert.equal(first.created, true);
      assert.equal(second.created, false);
      assert.deepEqual(await fs.readFile(path.join(targetRoot, 'media', mediaName)), originalBytes);
      await assert.rejects(writeImportedMedia(mediaName, Buffer.from('different'), targetEnv), /conflicts/);
      assert.deepEqual(await fs.readFile(path.join(targetRoot, 'media', mediaName)), originalBytes);
    });

    await check('simulated SQL failure preserves source data and copied media for recovery', async () => {
      const sourceSnapshot = await fs.readFile(path.join(sourceMediaDir, mediaName));
      const store = makeStore();
      await assert.rejects(
        afterImportPreflight(store, { sourceMediaDir, targetEnv }, async () => {
          await writeImportedMedia(mediaName, sourceSnapshot, targetEnv);
          throw new Error('synthetic persistence failure');
        }),
        /synthetic persistence failure/,
      );
      assert.deepEqual(await fs.readFile(path.join(sourceMediaDir, mediaName)), originalBytes);
      assert.deepEqual(await fs.readFile(path.join(targetRoot, 'media', mediaName)), originalBytes);
    });

    console.log(`Import preflight checks: ${checks}`);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
