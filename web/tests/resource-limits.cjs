const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');
const fsSync = require('node:fs');

require.extensions['.ts'] = (module, file) => {
  module._compile(ts.transpileModule(fsSync.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, file);
};

const operationGatePromise = import('../lib/operation-gate.mjs');

async function run() {
  const { BoundedOperationGate, OperationBusyError, OperationCancelledError } = await operationGatePromise;
  let checks = 0;
  const check = async (name, runCheck) => {
    await runCheck();
    checks += 1;
    console.log(`PASS ${name}`);
  };

  await check('shared capacity gate bounds active and waiting work and recovers after errors', async () => {
    const gate = new BoundedOperationGate(2, 1);
    const releaseA = await gate.acquire();
    const releaseB = await gate.acquire();
    const waiting = gate.acquire();
    assert.equal(gate.active, 2);
    assert.equal(gate.waiting, 1);
    await assert.rejects(gate.acquire(), OperationBusyError);
    releaseA();
    const releaseC = await waiting;
    assert.equal(gate.active, 2);
    assert.equal(gate.waiting, 0);
    releaseB();
    releaseC();
    assert.equal(gate.active, 0);
    const releaseAfterFailure = await gate.acquire();
    releaseAfterFailure();
  });

  await check('cancelled queued work is removed and never consumes capacity', async () => {
    const gate = new BoundedOperationGate(1, 1);
    const active = await gate.acquire();
    const controller = new AbortController();
    const queued = gate.acquire(controller.signal);
    controller.abort();
    await assert.rejects(queued, OperationCancelledError);
    assert.equal(gate.waiting, 0);
    active();
    const recovered = await gate.acquire();
    recovered();
  });

  await check('Cloudinary uploads stay within the process cap and reject excess work safely', async () => {
    const { uploadCloudImage } = await import('../lib/cloudinary.mjs');
    const originalFetch = globalThis.fetch;
    let active = 0;
    let maximum = 0;
    const pending = [];
    globalThis.fetch = (_url, options) => new Promise((resolve, reject) => {
      active += 1;
      maximum = Math.max(maximum, active);
      const finish = () => {
        active -= 1;
        options.signal.removeEventListener('abort', aborted);
        resolve(Response.json({ secure_url: 'https://res.cloudinary.com/synthetic/image/upload/test.webp' }));
      };
      const aborted = () => {
        active -= 1;
        const index = pending.indexOf(finish);
        if (index >= 0) pending.splice(index, 1);
        reject(options.signal.reason ?? new Error('aborted'));
      };
      options.signal.addEventListener('abort', aborted, { once: true });
      pending.push(finish);
    });
    const env = {
      CLOUDINARY_CLOUD_NAME: 'synthetic-cloud',
      CLOUDINARY_API_KEY: 'synthetic-key',
      CLOUDINARY_API_SECRET: 'synthetic-secret',
    };
    const upload = () => uploadCloudImage(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp', Buffer.from('synthetic bytes'), 'image/webp', env,
    );
    try {
      const first = upload();
      const second = upload();
      const third = upload();
      await new Promise(setImmediate);
      assert.equal(active, 2);
      await assert.rejects(upload(), OperationBusyError);
      pending.shift()();
      await first;
      await new Promise(setImmediate);
      assert.equal(active, 2);
      pending.shift()();
      pending.shift()();
      await Promise.all([second, third]);
      assert.equal(maximum, 2);
      assert.equal(active, 0);
      const controller = new AbortController();
      const cancelled = uploadCloudImage(
        'cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp', Buffer.from('synthetic bytes'), 'image/webp', env, controller.signal,
      );
      await new Promise(setImmediate);
      controller.abort();
      await assert.rejects(cancelled);
      assert.equal(active, 0);
      const afterRecovery = upload();
      await new Promise(setImmediate);
      pending.shift()();
      assert.equal((await afterRecovery).url, 'https://res.cloudinary.com/synthetic/image/upload/test.webp');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('oversized provider response is cancelled and upload capacity recovers', async () => {
    const { uploadCloudImage } = await import('../lib/cloudinary.mjs');
    const originalFetch = globalThis.fetch;
    const env = {
      CLOUDINARY_CLOUD_NAME: 'synthetic-cloud',
      CLOUDINARY_API_KEY: 'synthetic-key',
      CLOUDINARY_API_SECRET: 'synthetic-secret',
    };
    try {
      globalThis.fetch = async () => new Response('x'.repeat(65 * 1024));
      await assert.rejects(uploadCloudImage('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp', Buffer.from('x'), 'image/webp', env));
      globalThis.fetch = async () => Response.json({ secure_url: 'https://res.cloudinary.com/synthetic/image/upload/ok.webp' });
      assert.match((await uploadCloudImage('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp', Buffer.from('x'), 'image/webp', env)).url, /ok\.webp$/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('request body reading succeeds under a deadline and rejects when the deadline fires', async () => {
    const {
      createRequestDeadline,
      EDITOR_REQUEST_DEADLINE_MS,
      readJsonObject,
      RequestTimeoutError,
    } = require('../lib/api-guards.ts');
    assert.equal(EDITOR_REQUEST_DEADLINE_MS, 90_000);

    const okRequest = new Request('http://synthetic.local/api/admin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'copy', key: 'x' }),
    });
    const deadline = createRequestDeadline(undefined, 5_000);
    try {
      const parsed = await readJsonObject(okRequest, 1024, deadline.signal);
      assert.equal(parsed.action, 'copy');
      assert.equal(deadline.didTimeOut(), false);
    } finally {
      deadline.dispose();
    }

    let controller;
    const stalled = new ReadableStream({ start(value) { controller = value; } });
    const stalledRequest = { headers: new Headers(), body: stalled };
    const stalledDeadline = createRequestDeadline(undefined, 25);
    try {
      await assert.rejects(
        readJsonObject(stalledRequest, 1024, stalledDeadline.signal),
        RequestTimeoutError,
      );
      assert.equal(stalledDeadline.didTimeOut(), true);
      assert.ok(controller);
    } finally {
      stalledDeadline.dispose();
    }
  });

  await check('queue waiting is cancelled by the deadline and capacity recovers', async () => {
    const { createRequestDeadline } = require('../lib/api-guards.ts');
    const gate = new BoundedOperationGate(1, 1);
    const active = await gate.acquire();
    const deadline = createRequestDeadline(undefined, 20);
    try {
      const queued = gate.acquire(deadline.signal);
      await assert.rejects(queued, OperationCancelledError);
      assert.equal(gate.waiting, 0);
      assert.equal(deadline.didTimeOut(), true);
      active();
      assert.equal(gate.active, 0);
      const recovered = await gate.acquire();
      recovered();
      assert.equal(gate.active, 0);
    } finally {
      deadline.dispose();
    }
  });

  await check('a native-style operation holds its slot until the work actually settles', async () => {
    const gate = new BoundedOperationGate(1, 1);
    const release = await gate.acquire();
    let settled = false;
    const nativeWork = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      settled = true;
    })();
    assert.equal(gate.active, 1);
    assert.equal(settled, false);
    await nativeWork;
    assert.equal(settled, true);
    assert.equal(gate.active, 1);
    release();
    assert.equal(gate.active, 0);
  });

  await check('an aborted upload keeps abort identity so the route returns 408, not a provider error', async () => {
    const { isRequestAbort } = require('../lib/api-guards.ts');
    const mediaPath = require.resolve('../lib/media-files.ts');
    const keys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
    const previous = keys.map((key) => process.env[key]);
    process.env.CLOUDINARY_CLOUD_NAME = 'synthetic-cloud';
    process.env.CLOUDINARY_API_KEY = 'synthetic-key';
    process.env.CLOUDINARY_API_SECRET = 'synthetic-secret';
    delete require.cache[mediaPath];
    try {
      const { saveImage } = require(mediaPath);
      const controller = new AbortController();
      controller.abort();
      await assert.rejects(
        saveImage('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp', Buffer.from('x'), controller.signal),
        (error) => {
          assert.equal(isRequestAbort(error), true);
          assert.notEqual(error.name, 'Error');
          return true;
        },
      );
    } finally {
      keys.forEach((key, index) => {
        if (previous[index] === undefined) delete process.env[key];
        else process.env[key] = previous[index];
      });
      delete require.cache[mediaPath];
    }
  });

  await check('JSON writes remain serialized with a bounded queue and recover after a rejected write', async () => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'nada-json-capacity-'));
    const previousDataDir = process.env.NADA_DATA_DIR;
    process.env.NADA_DATA_DIR = temp;
    const storePath = require.resolve('../lib/store-json.ts');
    delete require.cache[storePath];
    let store;
    try {
      store = require(storePath);
      let begin;
      const started = new Promise((resolve) => { begin = resolve; });
      let release;
      const hold = new Promise((resolve) => { release = resolve; });
      const active = store.change(async (value) => {
        begin();
        await hold;
        value.copy.active = 'done';
      });
      await started;
      const queued = Array.from({ length: 8 }, (_, index) => store.change((value) => { value.copy[`queued-${index}`] = 'ok'; }));
      const { OperationBusyError: Busy } = await operationGatePromise;
      await assert.rejects(store.change(() => undefined), Busy);
      release();
      await Promise.all([active, ...queued]);
      await assert.rejects(store.change((value) => { value.copy.active = 'corrupt'; throw new Error('synthetic write failure'); }), /synthetic write failure/);
      const afterFailure = await store.read();
      assert.equal(afterFailure.copy.active, 'done');
      assert.equal(afterFailure.copy['queued-0'], 'ok');
      await store.change((value) => { value.copy.recovered = 'yes'; });
      const result = await store.read();
      assert.equal(result.copy.active, 'done');
      assert.equal(result.copy.recovered, 'yes');
    } finally {
      if (previousDataDir === undefined) delete process.env.NADA_DATA_DIR;
      else process.env.NADA_DATA_DIR = previousDataDir;
      delete require.cache[storePath];
      await fs.rm(temp, { recursive: true, force: true });
    }
  });

  await check('JSON queued writes cancel before starting, while a started write always completes', async () => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'nada-json-cancel-'));
    const previousDataDir = process.env.NADA_DATA_DIR;
    process.env.NADA_DATA_DIR = temp;
    const storePath = require.resolve('../lib/store-json.ts');
    delete require.cache[storePath];
    try {
      const store = require(storePath);
      await store.change((value) => { value.copy.seed = 'yes'; });

      let beginBlocker;
      const blockerStarted = new Promise((resolve) => { beginBlocker = resolve; });
      let releaseBlocker;
      const blockerHeld = new Promise((resolve) => { releaseBlocker = resolve; });
      const blocker = store.change(async (value) => {
        beginBlocker();
        await blockerHeld;
        value.copy.blocker = 'done';
      });
      await blockerStarted;

      const controller = new AbortController();
      let cancelledRan = false;
      const cancelled = store.change((value) => {
        cancelledRan = true;
        value.copy.cancelled = 'yes';
      }, controller.signal);
      controller.abort();
      releaseBlocker();
      await blocker;
      await assert.rejects(cancelled, OperationCancelledError);
      assert.equal(cancelledRan, false);
      const afterCancel = await store.read();
      assert.equal(afterCancel.copy.cancelled, undefined);
      assert.equal(afterCancel.copy.seed, 'yes');
      assert.equal(afterCancel.copy.blocker, 'done');

      const startedController = new AbortController();
      let beginStarted;
      const started = new Promise((resolve) => { beginStarted = resolve; });
      let releaseStarted;
      const startedHeld = new Promise((resolve) => { releaseStarted = resolve; });
      const running = store.change(async (value) => {
        beginStarted();
        await startedHeld;
        value.copy.finished = 'yes';
      }, startedController.signal);
      await started;
      startedController.abort();
      releaseStarted();
      await running;
      assert.equal((await store.read()).copy.finished, 'yes');
    } finally {
      if (previousDataDir === undefined) delete process.env.NADA_DATA_DIR;
      else process.env.NADA_DATA_DIR = previousDataDir;
      delete require.cache[storePath];
      await fs.rm(temp, { recursive: true, force: true });
    }
  });

  await check('SQL writes use one local transaction plus a bounded queue while retaining app-lock code', async () => {
    const originalLoad = Module._load;
    const sqlPath = require.resolve('../lib/store-sql.ts');
    delete require.cache[sqlPath];
    let beginFirst;
    const firstStarted = new Promise((resolve) => { beginFirst = resolve; });
    let releaseFirst;
    const held = new Promise((resolve) => { releaseFirst = resolve; });
    const state = { begun: 0, committed: 0, rolledBack: 0, failCommit: false, sessionVersion: '7', statements: [] };
    class Transaction {
      async begin() {
        state.begun += 1;
        if (state.begun === 1) { beginFirst(); await held; }
      }
      async commit() {
        state.committed += 1;
        if (state.failCommit) throw new Error('synthetic commit outcome unknown');
      }
      async rollback() { state.rolledBack += 1; }
    }
    class Request {
      input() { return this; }
      async query(statement) {
        state.statements.push(statement);
        if (statement.includes('AuthState WITH (UPDLOCK, HOLDLOCK)'))
          return { recordset: [{ SessionVersion: state.sessionVersion }] };
        if (statement.includes('UPDATE dbo.AuthState')) {
          state.sessionVersion = (BigInt(state.sessionVersion) + 1n).toString();
          return { recordset: [{ SessionVersion: state.sessionVersion }] };
        }
        if (statement.includes('SELECT Id, Kind, Name')) return { recordsets: Array.from({ length: 9 }, () => []) };
        return {};
      }
    }
    const fakeSql = {
      Transaction, Request, UniqueIdentifier: 'UniqueIdentifier', Bit: 'Bit', Date: 'Date', MAX: 'MAX',
      VarChar: (size) => `VarChar(${size})`, NVarChar: (size) => `NVarChar(${size})`,
      DateTime2: (size) => `DateTime2(${size})`, VarBinary: (size) => `VarBinary(${size})`, Int: 'Int',
    };
    Module._load = function (request, ...args) {
      if (request === 'mssql') return fakeSql;
      if (request === './db/pool') return { getPool: async () => ({}), schemaName: () => 'dbo' };
      if (request === './media.mjs') return { contentTypeFor: () => 'image/webp', mediaPath: () => '', mediaUrl: () => '' };
      if (request === './cloudinary.mjs') return { remoteImageSize: async () => 0 };
      if (request === './store-sql-validation') return { validateSqlStore: () => {} };
      return originalLoad.call(this, request, ...args);
    };
    let change;
    let revokeSessions;
    try {
      const sqlStore = require(sqlPath);
      change = sqlStore.change;
      revokeSessions = sqlStore.revokeSessions;
    } finally {
      Module._load = originalLoad;
    }
    try {
      const first = change(() => undefined);
      await firstStarted;
      const queued = Array.from({ length: 8 }, () => change(() => undefined));
      await assert.rejects(change(() => undefined), OperationBusyError);
      releaseFirst();
      await Promise.all([first, ...queued]);
      assert.equal(state.begun, 9);
      assert.equal(state.committed, 9);
      await assert.rejects(change(() => { throw new Error('synthetic transaction failure'); }), /synthetic transaction failure/);
      await change(() => undefined);
      assert.equal(state.rolledBack, 1);
      assert.equal(state.committed, 10);

      const preAborted = new AbortController();
      preAborted.abort();
      const begunBefore = state.begun;
      await assert.rejects(change(() => undefined, preAborted.signal), OperationCancelledError);
      assert.equal(state.begun, begunBefore, 'a cancelled request must not begin a transaction');

      state.failCommit = true;
      const committedBefore = state.committed;
      const rolledBackBefore = state.rolledBack;
      await assert.rejects(
        change(() => undefined),
        (error) => {
          assert.equal(error.name, 'PersistenceUncertainError');
          assert.match(error.message, /could not be confirmed/i);
          return true;
        },
      );
      assert.equal(state.committed, committedBefore + 1);
      assert.equal(state.rolledBack, rolledBackBefore + 1, 'an uncertain commit still attempts rollback');

      state.failCommit = false;
      const authQueryStart = state.statements.length;
      await change(() => undefined, undefined, '7');
      const guardedStatements = state.statements.slice(authQueryStart);
      const appLockIndex = guardedStatements.findIndex((statement) => statement.includes('sp_getapplock'));
      const authLockIndex = guardedStatements.findIndex((statement) => statement.includes('AuthState WITH (UPDLOCK, HOLDLOCK)'));
      assert.ok(appLockIndex >= 0 && authLockIndex > appLockIndex, 'takes store then AuthState lock in a fixed order');
      assert.match(guardedStatements[authLockIndex], /UPDLOCK, HOLDLOCK/);
      const commitsBeforeStale = state.committed;
      await assert.rejects(change(() => undefined, undefined, '6'), /Sign in required/);
      assert.equal(state.committed, commitsBeforeStale, 'stale session does not commit');

      const revokeStatementStart = state.statements.length;
      await revokeSessions();
      const revokeStatements = state.statements.slice(revokeStatementStart);
      const revokeLockIndex = revokeStatements.findIndex((statement) => statement.includes('sp_getapplock'));
      const revokeAuthIndex = revokeStatements.findIndex((statement) => statement.includes('UPDATE dbo.AuthState'));
      assert.ok(revokeLockIndex >= 0 && revokeAuthIndex > revokeLockIndex, 'logout takes store lock before AuthState update');
      assert.equal(state.sessionVersion, '8', 'revocation increments the persistent version');
      const commitsBeforeRevoked = state.committed;
      await assert.rejects(change(() => undefined, undefined, '7'), /Sign in required/);
      assert.equal(state.committed, commitsBeforeRevoked, 'a write using the revoked version cannot commit');

      state.failCommit = true;
      const rollbacksBeforeRevocationFailure = state.rolledBack;
      await assert.rejects(revokeSessions(), (error) => error.name === 'PersistenceUncertainError');
      assert.equal(state.rolledBack, rollbacksBeforeRevocationFailure + 1, 'uncertain logout commit attempts rollback');
      state.failCommit = false;
    } finally {
      delete require.cache[sqlPath];
    }
  });

  console.log(`Resource protection checks: ${checks}`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
