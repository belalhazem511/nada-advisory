const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  module._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-session-revocation-'));
const tempRoots = [root];
process.env.STORE_DRIVER = 'json';
process.env.NADA_DATA_DIR = root;
process.env.ADMIN_PASSWORD = 'synthetic-session-test-password';
process.env.ADMIN_SESSION_SECRET = 'synthetic-session-test-secret-32-characters';
process.env.NODE_ENV = 'test';

let cookieValue = '';
const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === 'next/headers')
    return { cookies: async () => ({ get: () => (cookieValue ? { value: cookieValue } : undefined) }) };
  return originalLoad.call(this, id, ...args);
};

const storePath = path.resolve(__dirname, '../lib/store.ts');
const jsonStorePath = path.resolve(__dirname, '../lib/store-json.ts');
let store = require(storePath);
let jsonStore = require(jsonStorePath);
const { publicVisualData } = require('../lib/store-common.ts');
let checks = 0;
async function check(name, run) {
  await run();
  checks += 1;
  console.log(`PASS ${name}`);
}

async function runJsonChecks() {
  await check('New tokens use a persisted session version and authorize normally', async () => {
    const token = await store.session();
    assert.equal(token.split('.').length, 4);
    cookieValue = token;
    assert.equal(await store.authorized(), true);
    assert.equal(typeof (await store.read()).authState.sessionVersion, 'string');
    assert.equal((await store.read()).authStateInitialized, true);
  });

  await check('Legacy JSON state initializes once, while missing established state fails closed', async () => {
    const legacyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-session-legacy-'));
    tempRoots.push(legacyRoot);
    process.env.NADA_DATA_DIR = legacyRoot;
    fs.writeFileSync(path.join(legacyRoot, 'store.json'), JSON.stringify({ entries: [], copy: { 'legacy': 'kept' }, media: {} }));
    delete require.cache[storePath];
    delete require.cache[jsonStorePath];
    store = require(storePath);
    jsonStore = require(jsonStorePath);
    const token = await store.session();
    const established = await store.read();
    assert.equal(established.copy.legacy, 'kept');
    assert.equal(established.authStateInitialized, true);
    await jsonStore.change((value) => { delete value.authState; });
    cookieValue = token;
    assert.equal(await store.authorized(), false);
    await assert.rejects(store.session(), store.AuthStateUnavailableError);
    assert.equal((await store.read()).authState, undefined);
    process.env.NADA_DATA_DIR = root;
    delete require.cache[storePath];
    delete require.cache[jsonStorePath];
    store = require(storePath);
    jsonStore = require(jsonStorePath);
  });

  await check('Ordinary and concurrent content writes preserve auth state and revocation', async () => {
    const token = await store.session();
    const before = BigInt((await store.read()).authState.sessionVersion);
    await Promise.all([
      store.change((value) => { (value.visualCopy ??= {})['home/test/title'] = 'synthetic editor write'; }),
      store.change((value) => { (value.copy ??= {})['synthetic'] = 'concurrent content write'; }),
      store.revokeSessions(),
    ]);
    const after = await store.read();
    assert.equal(after.authStateInitialized, true);
    assert.equal(BigInt(after.authState.sessionVersion), before + 1n);
    assert.equal(after.visualCopy['home/test/title'], 'synthetic editor write');
    assert.equal(after.copy.synthetic, 'concurrent content write');
    cookieValue = token;
    assert.equal(await store.authorized(), false);
  });

  await check('Expired, tampered, malformed, and legacy versionless tokens are rejected', async () => {
    const valid = await store.session();
    const parts = valid.split('.');
    cookieValue = `${parts[0]}.${parts[1]}.${parts[2] === '0' ? '1' : '0'}.${parts[3]}`;
    assert.equal(await store.authorized(), false);
    cookieValue = 'malformed.token';
    assert.equal(await store.authorized(), false);
    const expiry = String(Date.now() + 8 * 3600000);
    const nonce = crypto.randomUUID();
    const legacyBody = `${expiry}.${nonce}`;
    const legacyMac = crypto
      .createHmac('sha256', process.env.ADMIN_SESSION_SECRET)
      .update(legacyBody)
      .digest('hex');
    cookieValue = `${legacyBody}.${legacyMac}`;
    assert.equal(await store.authorized(), false);
    const now = Date.now;
    Date.now = () => now() - 9 * 3600000;
    try {
      cookieValue = await store.session();
    } finally {
      Date.now = now;
    }
    assert.equal(await store.authorized(), false);
    cookieValue = '';
  });

  await check('Logout revokes multiple issued sessions and a fresh login succeeds', async () => {
    const first = await store.session();
    const second = await store.session();
    const before = BigInt((await store.read()).authState.sessionVersion);
    cookieValue = first;
    await store.revokeSessions();
    assert.equal(BigInt((await store.read()).authState.sessionVersion), before + 1n);
    assert.equal(await store.authorized(), false);
    cookieValue = second;
    assert.equal(await store.authorized(), false);
    cookieValue = await store.session();
    assert.equal(await store.authorized(), true);
  });

  await check('JSON revocation persists across a simulated module and process restart', async () => {
    const oldCookie = cookieValue;
    delete require.cache[storePath];
    delete require.cache[jsonStorePath];
    store = require(storePath);
    jsonStore = require(jsonStorePath);
    cookieValue = oldCookie;
    assert.equal(await store.authorized(), true);
    await store.revokeSessions();
    assert.equal(await store.authorized(), false);
    const newCookie = await store.session();
    delete require.cache[storePath];
    delete require.cache[jsonStorePath];
    store = require(storePath);
    jsonStore = require(jsonStorePath);
    cookieValue = newCookie;
    assert.equal(await store.authorized(), true);
  });

  await check('Concurrent JSON logouts serialize and cannot undo revocation', async () => {
    const token = await store.session();
    const before = BigInt((await store.read()).authState.sessionVersion);
    await Promise.all([store.revokeSessions(), store.revokeSessions()]);
    assert.equal(BigInt((await store.read()).authState.sessionVersion), before + 2n);
    cookieValue = token;
    assert.equal(await store.authorized(), false);
  });

  await check('JSON protected writes queued after logout reject the revoked session', async () => {
    const token = await store.session();
    cookieValue = token;
    let unblock;
    let started;
    const didStart = new Promise((resolve) => { started = resolve; });
    const hold = new Promise((resolve) => { unblock = resolve; });
    const blocker = jsonStore.change(async () => {
      started();
      await hold;
    });
    await didStart;
    const logout = store.revokeSessions();
    const lateWrite = store.changeAuthorized((value) => {
      value.copy.afterRevocation = 'must not persist';
    });
    unblock();
    await blocker;
    await logout;
    await assert.rejects(lateWrite, store.SessionAuthorizationError);
    assert.equal((await store.read()).copy.afterRevocation, undefined);
  });

  await check('Corrupt auth state fails closed without silently reinitializing', async () => {
    const oldToken = await store.session();
    await jsonStore.change((value) => {
      value.authState.sessionVersion = 'not-a-version';
    });
    cookieValue = oldToken;
    assert.equal(await store.authorized(), false);
    await assert.rejects(store.session(), store.AuthStateUnavailableError);
    await assert.rejects(store.revokeSessions(), store.AuthStateUnavailableError);
    const projection = publicVisualData(await store.read());
    assert.equal(Object.hasOwn(projection, 'authState'), false);
  });

  await check('Failed JSON revocation is not acknowledged and leaves prior state unchanged', async () => {
    const isolatedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-session-failed-write-'));
    tempRoots.push(isolatedRoot);
    process.env.NADA_DATA_DIR = isolatedRoot;
    delete require.cache[storePath];
    delete require.cache[jsonStorePath];
    store = require(storePath);
    jsonStore = require(jsonStorePath);
    const token = await store.session();
    const version = (await store.read()).authState.sessionVersion;
    const fsPromises = require('node:fs/promises');
    const originalRename = fsPromises.rename;
    fsPromises.rename = async () => {
      throw new Error('synthetic disk failure marker');
    };
    try {
      await assert.rejects(store.revokeSessions(), store.AuthStateUnavailableError);
    } finally {
      fsPromises.rename = originalRename;
    }
    assert.equal((await store.read()).authState.sessionVersion, version);
    assert.equal((await store.read()).authStateInitialized, true);
    cookieValue = token;
    assert.equal(await store.authorized(), true);
    process.env.NADA_DATA_DIR = root;
  });
}

async function runSqlChecks() {
  let version = '31';
  let missing = false;
  let unavailable = false;
  const statements = [];
  const fakeSql = {
    Transaction: class {
      async begin() {}
      async commit() {}
      async rollback() {}
    },
    Request: class {
      async query(statement) {
        statements.push(statement);
        if (unavailable) throw new Error('synthetic SQL connection failure');
        if (statement.includes('sp_getapplock')) return {};
        if (statement.includes('CREATE TABLE') && statement.includes('AuthState')) {
          // Idempotent self-heal: create row only when missing; never reset existing version.
          if (missing) {
            missing = false;
            version = '7';
          }
          return {};
        }
        if (statement.includes('UPDATE') && statement.includes('AuthState')) {
          if (missing) return { recordset: [] };
          version = (BigInt(version) + 1n).toString();
          return { recordset: [{ SessionVersion: version }] };
        }
        if (statement.includes('SELECT') && statement.includes('AuthState'))
          return { recordset: missing ? [] : [{ SessionVersion: version }] };
        throw new Error('Unexpected synthetic SQL statement');
      }
    },
  };
  const fakePool = { request: () => new fakeSql.Request() };
  const originalSqlLoad = Module._load;
  const sqlPath = path.resolve(__dirname, '../lib/store-sql.ts');
  delete require.cache[sqlPath];
  Module._load = function (id, ...args) {
    if (id === 'mssql') return fakeSql;
    if (id === './db/pool') return { getPool: async () => fakePool, schemaName: () => 'dbo' };
    return originalSqlLoad.call(this, id, ...args);
  };
  let sqlStore;
  try {
    sqlStore = require(sqlPath);
  } finally {
    Module._load = originalSqlLoad;
  }

  await check('SQL version reads are uncached and use the shared singleton row', async () => {
    assert.equal(await sqlStore.getSessionVersion(), '31');
    assert.equal(await sqlStore.getSessionVersion(), '31');
    assert.equal(statements.length, 2);
    assert.ok(statements.every((statement) => statement.includes('WHERE Id = 1')));
  });

  await check('Concurrent SQL revocations use atomic increments without resetting state', async () => {
    const start = statements.length;
    await Promise.all([sqlStore.revokeSessions(), sqlStore.revokeSessions()]);
    assert.equal(version, '33');
    const revocationStatements = statements.slice(start);
    assert.deepEqual(
      revocationStatements.map((statement) =>
        statement.includes('sp_getapplock') ? 'store-lock' : statement.includes('UPDATE') ? 'auth-update' : 'unexpected',
      ),
      ['store-lock', 'auth-update', 'store-lock', 'auth-update'],
      'each logout takes the shared store lock before updating AuthState',
    );
    assert.ok(statements.every((statement) => !statement.includes('SET SessionVersion = 0')));
  });

  await check('Missing SQL auth state self-heals once with a random version; unavailable DB fails closed', async () => {
    missing = true;
    version = '31';
    const healed = await sqlStore.getSessionVersion();
    assert.match(healed, /^(0|[1-9]\d{0,18})$/);
    assert.ok(statements.some((statement) => statement.includes('CREATE TABLE') && statement.includes('AuthState')));
    assert.ok(statements.some((statement) => statement.includes('INSERT INTO') && statement.includes('AuthState')));
    // Self-heal must not reset an existing version.
    missing = false;
    const start = statements.length;
    const before = await sqlStore.getSessionVersion();
    const after = await sqlStore.getSessionVersion();
    assert.equal(after, before);
    assert.equal(
      statements.slice(start).filter((statement) => statement.includes('INSERT INTO') && statement.includes('AuthState')).length,
      0,
    );
    // Revocation can also self-heal a missing singleton row and still revoke atomically.
    missing = true;
    const revStart = statements.length;
    await sqlStore.revokeSessions();
    const revStatements = statements.slice(revStart);
    assert.ok(revStatements.some((statement) => statement.includes('sp_getapplock')));
    assert.ok(revStatements.some((statement) => statement.includes('UPDATE') && statement.includes('AuthState')));
    missing = false;
    unavailable = true;
    await assert.rejects(sqlStore.getSessionVersion());
    await assert.rejects(sqlStore.revokeSessions());
    unavailable = false;
  });

  await check('AuthState schema initialization is idempotent and does not reset existing versions', async () => {
    const ddl = fs.readFileSync(path.join(__dirname, '../lib/db/ddl.sql'), 'utf8');
    assert.match(ddl, /IF OBJECT_ID\(N'\$\{SCHEMA\}\.AuthState', N'U'\) IS NULL/);
    assert.match(ddl, /IF NOT EXISTS \([\s\S]*?FROM \$\{SCHEMA\}\.AuthState[\s\S]*?\)/);
    assert.match(ddl, /CRYPT_GEN_RANDOM\(8\)/);
    assert.doesNotMatch(ddl, /UPDATE \$\{SCHEMA\}\.AuthState/i);
  });
}

runJsonChecks()
  .then(runSqlChecks)
  .then(() => console.log(`${checks} session revocation checks passed`))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    Module._load = originalLoad;
    for (const tempRoot of tempRoots) fs.rmSync(tempRoot, { recursive: true, force: true });
  });
