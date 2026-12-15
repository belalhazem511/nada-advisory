const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-login-session-'));
process.env.STORE_DRIVER = 'json';
process.env.NADA_DATA_DIR = root;
process.env.MEDIA_ROOT = path.join(root, 'media');
process.env.ADMIN_PASSWORD = 'Test-only-password-123';
process.env.ADMIN_SESSION_SECRET = 'test-only-secret-not-for-production-123456';
delete process.env.SMTP_HOST; delete process.env.NOTIFY_FROM; delete process.env.NOTIFY_TO;
delete process.env.CLOUDINARY_CLOUD_NAME; delete process.env.CLOUDINARY_API_KEY; delete process.env.CLOUDINARY_SECRET;

let cookie = '';
const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === 'next/headers') return { cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) };
  return originalLoad.call(this, id, ...args);
};
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, f);
const admin = require('../src/app/api/admin/route.ts');
const store = require('../lib/store.ts');
const jsonStore = require('../lib/store-json.ts');
const { verifiedSessionVersion } = require('../lib/store-common.ts');

const req = (body) => new Request('http://localhost:3000/api/admin', { method: 'POST', headers: { origin: 'http://localhost:3000', host: 'localhost:3000', 'content-type': 'application/json' }, body: JSON.stringify(body) });
let checks = 0;
const check = async (name, fn) => { await fn(); checks++; console.log('PASS ' + name); };

(async () => {
  try {
    await check('Login succeeds without an existing session cookie', async () => {
      cookie = '';
      const r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r.status, 200);
      cookie = r.cookies.get('nada_admin').value;
      assert.equal((await admin.GET()).status, 200);
    });

    await check('Login succeeds with an expired session cookie', async () => {
      const expiry = String(Date.now() - 1);
      const nonce = '00000000-0000-4000-8000-000000000001';
      const mac = require('node:crypto').createHmac('sha256', process.env.ADMIN_SESSION_SECRET).update(`${expiry}.${nonce}.0`).digest('hex');
      cookie = `${expiry}.${nonce}.0.${mac}`;
      const r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r.status, 200);
      cookie = r.cookies.get('nada_admin').value;
      assert.equal((await admin.GET()).status, 200);
    });

    await check('Login succeeds with a revoked session cookie', async () => {
      const revoked = cookie;
      await store.revokeSessions();
      cookie = revoked;
      assert.equal((await admin.GET()).status, 401);
      const r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r.status, 200);
      cookie = r.cookies.get('nada_admin').value;
      assert.equal((await admin.GET()).status, 200);
    });

    await check('Login succeeds with an invalid session cookie', async () => {
      cookie = 'not-a-real-session';
      const r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r.status, 200);
      cookie = r.cookies.get('nada_admin').value;
      assert.equal((await admin.GET()).status, 200);
    });

    await check('Login succeeds with an existing valid session', async () => {
      const r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r.status, 200);
      cookie = r.cookies.get('nada_admin').value;
      assert.equal((await admin.GET()).status, 200);
      assert.ok(verifiedSessionVersion(cookie));
    });

    await check('Session verification failure fails closed and does not mint a session', async () => {
      cookie = await store.session();
      await jsonStore.change((s) => { s.authState.sessionVersion = 'broken'; });
      assert.equal((await admin.GET()).status, 401);
      const r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r.status, 503);
      await jsonStore.change((s) => { s.authState.sessionVersion = '5'; s.authStateInitialized = true; });
      cookie = '';
    });

    await check('Session revocation failure returns 503 and does not clear cookie', async () => {
      cookie = await store.session();
      const original = store.revokeSessions;
      store.revokeSessions = async () => { throw new store.AuthStateUnavailableError(); };
      try {
        const r = await admin.POST(req({ action: 'logout' }));
        assert.equal(r.status, 503);
        const body = await r.json();
        assert.match(body.error, /Unable to verify or end this session/);
        assert.doesNotMatch(r.headers.get('set-cookie') || '', /Max-Age=0/i);
        assert.equal((await admin.GET()).status, 200);
      } finally { store.revokeSessions = original; }
    });

    await check('Database unavailable during session state read fails closed for auth and login', async () => {
      cookie = await store.session();
      const original = jsonStore.getSessionVersion;
      jsonStore.getSessionVersion = async () => { throw new Error('synthetic db unavailable'); };
      try {
        assert.equal((await admin.GET()).status, 401);
        const r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
        assert.equal(r.status, 503);
      } finally { jsonStore.getSessionVersion = original; }
    });

    await check('Successful session creation returns signed versioned cookie', async () => {
      cookie = '';
      const r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r.status, 200);
      const ver = verifiedSessionVersion(r.cookies.get('nada_admin').value);
      assert.ok(ver !== null);
      assert.match(ver, /^(0|[1-9]\d{0,18})$/);
    });

    await check('Logout revokes session and subsequent session is rejected', async () => {
      const r1 = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      cookie = r1.cookies.get('nada_admin').value;
      assert.equal((await admin.GET()).status, 200);
      const out = await admin.POST(req({ action: 'logout' }));
      assert.equal(out.status, 200);
      assert.match(out.headers.get('set-cookie') || '', /Max-Age=0|Expires=Thu, 01 Jan 1970/i);
      assert.equal((await admin.GET()).status, 401);
      const r2 = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r2.status, 200);
    });

    console.log(`${checks} auth session login checks passed`);
  } finally {
    Module._load = originalLoad;
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
