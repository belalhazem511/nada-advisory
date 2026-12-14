// Isolated route-handler tests, with the Next request cookie context mocked.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-test-'));
process.env.NADA_DATA_DIR = root;
process.env.MEDIA_ROOT = path.join(root, 'media');
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-key';
process.env.CLOUDINARY_SECRET = 'test-secret';
process.env.CLOUDINARY_FOLDER = 'nada-advisory';
delete process.env.CLOUDINARY_API_SECRET;
globalThis.fetch = async (url, init = {}) => {
  const href = String(url),
    method = (init.method || 'GET').toUpperCase();
  if (href.includes('/resources/image/upload') && method === 'DELETE') {
    const pid = decodeURIComponent(new URL(href).searchParams.get('public_ids[]') || '');
    return Response.json({ deleted: { [pid]: 'deleted' } });
  }
  if (href.includes('/image/upload') && method === 'POST') {
    const form = init.body,
      folder = form.get('folder'),
      pid = form.get('public_id'),
      file = String(form.get('file') || '');
    const ext = file.slice(5, file.indexOf(';')).split('/')[1] || 'webp';
    return Response.json({
      secure_url: `https://res.cloudinary.com/test-cloud/image/upload/v1/${folder}/${pid}.${ext}`,
      public_id: `${folder}/${pid}`,
      bytes: 123,
    });
  }
  throw new Error('unexpected fetch ' + method + ' ' + href);
};
process.env.ADMIN_PASSWORD = 'Test-only-password-123';
process.env.ADMIN_SESSION_SECRET = 'test-only-secret-not-for-production-123456';
delete process.env.SMTP_HOST;
delete process.env.NOTIFY_FROM;
delete process.env.NOTIFY_TO;
let cookie = '';
const load = Module._load;
Module._load = function (id, ...args) {
  if (id === 'next/headers')
    return { cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) };
  return load.call(this, id, ...args);
};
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
const admin = require('../src/app/api/admin/route.ts'),
  visual = require('../src/app/api/visual/route.ts'),
  submissions = require('../src/app/api/submissions/route.ts'),
  media = require('../src/app/api/visual-media/[name]/route.ts'),
  art = require('../src/app/api/art/[id]/route.ts');
const req = (body, origin = 'http://localhost:3000') =>
  new Request('http://localhost:3000/api/test', {
    method: 'POST',
    headers: { origin, host: 'localhost:3000', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
let count = 0;
const check = (label, fn) =>
  Promise.resolve()
    .then(fn)
    .then(() => {
      count++;
      console.log('PASS ' + label);
    });
(async () => {
  try {
    await check('Anonymous admin blocked', async () =>
      assert.equal((await admin.GET()).status, 401),
    );
    await check('Anonymous visual edit blocked', async () =>
      assert.equal(
        (await visual.POST(req({ action: 'text', key: 'home/test', value: 'x' }))).status,
        403,
      ),
    );
    await check('Cross-origin login blocked', async () =>
      assert.equal(
        (
          await admin.POST(
            req({ action: 'login', password: process.env.ADMIN_PASSWORD }, 'https://example.com'),
          )
        ).status,
        403,
      ),
    );
    await check('Wrong password blocked', async () =>
      assert.equal((await admin.POST(req({ action: 'login', password: 'wrong' }))).status, 401),
    );
    await check('Login and session', async () => {
      let r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r.status, 200);
      cookie = r.cookies.get('nada_admin').value;
      assert.equal((await admin.GET()).status, 200);
    });
    const base = {
      name: 'QA Client',
      email: 'qa@example.com',
      message: 'QA message',
      consent: true,
    };
    await check('Invalid form rejected', async () =>
      assert.equal((await submissions.POST(req({ kind: 'contact' }))).status, 400),
    );
    await check('Contact and tour stored', async () => {
      assert.equal((await submissions.POST(req({ ...base, kind: 'contact' }))).status, 200);
      assert.equal(
        (await submissions.POST(req({ ...base, kind: 'tour', date: '2099-01-01', time: '12:00' })))
          .status,
        200,
      );
    });
    let id;
    await check('Pending review not public', async () => {
      assert.equal((await submissions.POST(req({ ...base, kind: 'review' }))).status, 200);
      assert.deepEqual(await (await submissions.GET()).json(), []);
      id = (await (await admin.GET()).json()).entries.find((e) => e.kind === 'review').id;
    });
    await check('Review approval and name privacy', async () => {
      assert.equal(
        (await admin.POST(req({ action: 'status', id, status: 'Published', showName: false })))
          .status,
        200,
      );
      const rows = await (await submissions.GET()).json();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].name, '');
      assert.ok(!('email' in rows[0]));
    });
    await check('Rejected review hidden', async () => {
      assert.equal(
        (await admin.POST(req({ action: 'status', id, status: 'Rejected' }))).status,
        200,
      );
      assert.deepEqual(await (await submissions.GET()).json(), []);
    });
    await check('Visual text persistence', async () => {
      let r = await visual.POST(req({ action: 'text', key: 'home/test/title', value: 'Updated' }));
      assert.equal(r.status, 200);
      assert.equal((await r.json()).visualCopy['home/test/title'], 'Updated');
    });
    const key = 'home/home-2/gallery-photos';
    const image =
      'data:image/webp;base64,' +
      fs.readFileSync(path.join(__dirname, '../public/art/art-01.webp')).toString('base64');
    let src;
    await check('Navigation order persisted and validated', async () => {
      const items = ['/about', '/services', '/private-gallery-tours', '/contact', '/'];
      const key = 'global/order:navigation';
      const r = await visual.POST(req({ action: 'order', key, items }));
      assert.equal(r.status, 200);
      assert.deepEqual(JSON.parse((await r.json()).visualCopy[key]), items);
      assert.deepEqual(JSON.parse((await (await admin.GET()).json()).visualCopy[key]), items);
      assert.equal(
        (await visual.POST(req({ action: 'order', key, items: ['/', '/'] }))).status,
        400,
      );
      assert.equal(
        (await visual.POST(req({ action: 'order', key, items }, 'https://example.com'))).status,
        403,
      );
    });
    await check('Single-image sections reject gallery additions', async () =>
      assert.equal(
        (
          await visual.POST(
            req({ action: 'add-gallery-photo', key: 'home/home-1/gallery-photos', data: image }),
          )
        ).status,
        400,
      ),
    );
    await check('Text and photo order saved by section', async () => {
      const key = 'home/home-2/order:gallery';
      const items = ['/api/art/18', '/api/art/13'];
      const r = await visual.POST(req({ action: 'order', key, items }));
      assert.equal(r.status, 200);
      assert.deepEqual(JSON.parse((await r.json()).visualCopy[key]), items);
      assert.equal(
        (await visual.POST(req({ action: 'order', key, items: ['x', 'x'] }))).status,
        400,
      );
      const flow = 'about/about-3/order:story-1';
      assert.equal(
        (await visual.POST(req({ action: 'order', key: flow, items: ['2', '0', '1'] }))).status,
        200,
      );
    });
    await check('Artwork media survives Visual Editor saves', async () => {
      assert.equal((await admin.POST(req({ action: 'media', id: '1', data: image }))).status, 200);
      const saved = await visual.POST(
        req({ action: 'text', key: 'home/test/title', value: 'Media map check' }),
      );
      assert.equal(saved.status, 200);
      assert.match(
        (await saved.json()).media['1'],
        /^https:\/\/res\.cloudinary\.com\/test-cloud\/image\/upload\/v1\/nada-advisory\/[a-f0-9-]{36}\.webp$/,
      );
      const uploaded = await art.GET(req({}), { params: Promise.resolve({ id: '1' }) });
      assert.equal(uploaded.status, 307);
      assert.match(uploaded.headers.get('location'), /^https:\/\/res\.cloudinary\.com\//);
      assert.equal((await admin.POST(req({ action: 'media', id: '1' }))).status, 200);
    });
    await check('Gallery upload and public retrieval', async () => {
      let r = await visual.POST(req({ action: 'add-gallery-photo', key, data: image }));
      assert.equal(r.status, 200);
      src = (await r.json()).galleryPhotos[key][0];
      let m = await media.GET(req({}), { params: Promise.resolve({ name: src.split('/').pop() }) });
      assert.equal(m.status, 307);
      assert.match(m.headers.get('location'), /^https:\/\/res\.cloudinary\.com\//);
    });
    await check('Gallery added photo deletion', async () => {
      let r = await visual.POST(req({ action: 'remove-gallery-photo', key, src }));
      assert.equal(r.status, 200);
      assert.deepEqual((await r.json()).galleryPhotos[key], []);
      assert.equal(
        (await media.GET(req({}), { params: Promise.resolve({ name: src.split('/').pop() }) }))
          .status,
        404,
      );
    });
    await check('Original photo removal and reset', async () => {
      let r = await visual.POST(req({ action: 'remove-gallery-photo', key, src: '/api/art/1' }));
      assert.equal(r.status, 200);
      assert.deepEqual((await r.json()).removedPhotos[key], ['/api/art/1']);
      r = await visual.POST(req({ action: 'restore-page', page: 'home' }));
      assert.equal(r.status, 200);
      let s = await r.json();
      assert.equal(s.visualCopy['home/test/title'], undefined);
      assert.equal(s.removedPhotos[key], undefined);
      assert.equal(s.visualCopy['home/home-2/order:gallery'], undefined);
      assert.ok(s.visualCopy['global/order:navigation']);
      assert.equal((await (await admin.GET()).json()).entries.length, 3);
    });
    await check('Invalid artwork id rejected', async () =>
      assert.equal((await art.GET(req({}), { params: Promise.resolve({ id: '20' }) })).status, 404),
    );
    await check('Original artwork redirect', async () =>
      assert.equal((await art.GET(req({}), { params: Promise.resolve({ id: '1' }) })).status, 307),
    );
    await check('Tampered session blocked', async () => {
      cookie += 'x';
      assert.equal((await admin.GET()).status, 401);
    });
    await check('Section type constants match lib/section-types.json', async () => {
      const declared = [
        ...fs
          .readFileSync(path.join(__dirname, '../src/shared/constants/sections.ts'), 'utf8')
          .matchAll(/'([a-z-]+-[0-9])'/g),
      ].map((m) => m[1]);
      const stored = JSON.parse(
        fs.readFileSync(path.join(__dirname, '../lib/section-types.json'), 'utf8'),
      );
      assert.deepEqual(declared, stored);
    });
    console.log(`${count} tests passed`);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
