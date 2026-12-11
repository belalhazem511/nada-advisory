// Image lifecycle with Cloudinary as the store, using the JSON driver in a temp
// folder and a fake Cloudinary endpoint (global fetch is stubbed, no network).
// Covers: missing keys, upload, replace, clear, gallery add/remove, bad input,
// failed upload, artwork redirect, and serving a legacy disk file.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { publicIdFrom } = require('../lib/cloudinary.mjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-media-'));
const mediaDir = path.join(root, 'media');
process.env.NADA_DATA_DIR = root;
process.env.MEDIA_ROOT = root;
process.env.ADMIN_PASSWORD = 'Test-only-password-123';
process.env.ADMIN_SESSION_SECRET = 'test-only-secret-not-for-production-123456';
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-key';
process.env.CLOUDINARY_SECRET = 'test-secret';
process.env.CLOUDINARY_FOLDER = 'nada-advisory';
delete process.env.CLOUDINARY_API_SECRET;
delete process.env.SMTP_HOST;
delete process.env.NOTIFY_FROM;
delete process.env.NOTIFY_TO;

// --- fake Cloudinary ---------------------------------------------------------
const cloud = new Map(); // public_id -> secure_url
let uploadCalls = 0;
let failUploads = false;

globalThis.fetch = async (url, init = {}) => {
  const href = String(url);
  const method = (init.method || 'GET').toUpperCase();
  if (href.includes('/resources/image/upload') && method === 'DELETE') {
    const publicId = decodeURIComponent(new URL(href).searchParams.get('public_ids[]') || '');
    const existed = cloud.delete(publicId);
    return Response.json({ deleted: { [publicId]: existed ? 'deleted' : 'not_found' } });
  }
  if (href.includes('/image/upload') && method === 'POST') {
    uploadCalls += 1;
    if (failUploads) {
      return Response.json({ error: { message: 'Upload rejected by test' } }, { status: 400 });
    }
    const form = init.body;
    const folder = form.get('folder');
    const id = form.get('public_id');
    const file = String(form.get('file') || '');
    const ext = (file.slice(5, file.indexOf(';')).split('/')[1] || 'png').replace('jpeg', 'jpeg');
    const publicId = `${folder}/${id}`;
    const secureUrl = `https://res.cloudinary.com/test-cloud/image/upload/v1700000000/${publicId}.${ext}`;
    cloud.set(publicId, secureUrl);
    return Response.json({ secure_url: secureUrl, public_id: publicId, bytes: 1234 });
  }
  throw new Error(`unexpected fetch ${method} ${href}`);
};

let cookie = '';
const load = Module._load;
Module._load = function (id, ...args) {
  if (id === 'next/headers') return { cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) };
  return load.call(this, id, ...args);
};
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText,
    f,
  );

const admin = require('../src/app/api/admin/route.ts');
const visual = require('../src/app/api/visual/route.ts');
const art = require('../src/app/api/art/[id]/route.ts');
const mediaRoute = require('../src/app/api/visual-media/[name]/route.ts');
const req = (body) =>
  new Request('http://localhost:3000/api/test', {
    method: 'POST',
    headers: { origin: 'http://localhost:3000', host: 'localhost:3000', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const dataUrl = (file) =>
  'data:image/webp;base64,' + fs.readFileSync(path.join(__dirname, '../public/art', file)).toString('base64');
const art1 = () => art.GET(req({}), { params: Promise.resolve({ id: '1' }) });
const galleryKey = 'home/home-2/gallery-photos';
const serve = (name) => mediaRoute.GET(req({}), { params: Promise.resolve({ name }) });
const state = async () => (await admin.GET()).json();
const cloudUrl = /^https:\/\/res\.cloudinary\.com\/test-cloud\/image\/upload\/v\d+\/nada-advisory\/[a-f0-9-]{36}\.webp$/;

let count = 0;
const check = (label, fn) =>
  Promise.resolve()
    .then(fn)
    .then(() => {
      count += 1;
      console.log('PASS ' + label);
    });

(async () => {
  try {
    const login = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
    assert.equal(login.status, 200);
    cookie = login.cookies.get('nada_admin').value;

    await check('Missing Cloudinary keys give a clear error and save nothing', async () => {
      const name = process.env.CLOUDINARY_CLOUD_NAME;
      delete process.env.CLOUDINARY_CLOUD_NAME;
      const up = await admin.POST(req({ action: 'media', id: '1', data: dataUrl('art-01.webp') }));
      const body = await up.json();
      process.env.CLOUDINARY_CLOUD_NAME = name;
      assert.equal(up.status, 400);
      assert.match(body.error, /not configured/i);
      assert.match(body.error, /CLOUDINARY_CLOUD_NAME/);
      assert.equal((await state()).media['1'], undefined);
    });

    let firstUrl = '';
    await check('Upload sends the image to Cloudinary and stores the link', async () => {
      const before = uploadCalls;
      const up = await admin.POST(req({ action: 'media', id: '1', data: dataUrl('art-01.webp') }));
      assert.equal(up.status, 200, JSON.stringify(await up.json()));
      firstUrl = (await state()).media['1'];
      assert.match(firstUrl, cloudUrl);
      assert.equal(uploadCalls, before + 1);
      assert.equal(cloud.size, 1);
      assert.equal([...cloud.values()][0], firstUrl);
    });

    await check('The artwork route redirects to the Cloudinary link', async () => {
      const res = await art1();
      assert.equal(res.status, 307);
      assert.equal(res.headers.get('location'), firstUrl);
    });

    await check('Replace deletes the old asset and stores the new link', async () => {
      const up = await admin.POST(req({ action: 'media', id: '1', data: dataUrl('art-02.webp') }));
      assert.equal(up.status, 200, JSON.stringify(await up.json()));
      const next = (await state()).media['1'];
      assert.match(next, cloudUrl);
      assert.notEqual(next, firstUrl);
      assert.equal(cloud.size, 1, 'old asset was not deleted');
      assert.equal([...cloud.values()][0], next);
    });

    await check('Clearing the slot deletes its asset and falls back to the shipped image', async () => {
      const r = await admin.POST(req({ action: 'media', id: '1' }));
      assert.equal(r.status, 200);
      assert.equal((await state()).media['1'], undefined);
      assert.equal(cloud.size, 0, 'asset stays on Cloudinary');
      const res = await art1();
      assert.equal(res.status, 307);
      assert.equal(new URL(res.headers.get('location')).pathname, '/art/art-01.webp');
    });

    await check('Gallery photo add and remove keeps Cloudinary and the store in sync', async () => {
      const add = await visual.POST(req({ action: 'add-gallery-photo', key: galleryKey, data: dataUrl('art-03.webp') }));
      const addBody = await add.json();
      assert.equal(add.status, 200, JSON.stringify(addBody));
      const src = addBody.galleryPhotos[galleryKey].at(-1);
      assert.match(src, cloudUrl);
      assert.equal(cloud.size, 1);
      const served = await serve(src.split('/').pop());
      assert.equal(served.status, 307); // redirect to the CDN
      assert.equal(served.headers.get('location'), src);

      const remove = await visual.POST(req({ action: 'remove-gallery-photo', key: galleryKey, src }));
      assert.equal(remove.status, 200);
      assert.deepEqual((await remove.json()).galleryPhotos[galleryKey], []);
      assert.equal(cloud.size, 0, 'removed photo stays on Cloudinary');
    });

    await check('Invalid image data is rejected and uploads nothing', async () => {
      const before = uploadCalls;
      const bad = await visual.POST(req({ action: 'image', key: 'home/home-1/image', data: 'data:image/webp;base64,AAAA' }));
      assert.equal(bad.status, 400);
      const notAnImage = await visual.POST(req({ action: 'image', key: 'home/home-1/image', data: 'hello' }));
      assert.equal(notAnImage.status, 400);
      assert.equal(uploadCalls, before);
      assert.equal(cloud.size, 0);
    });

    await check('A failed Cloudinary upload saves no reference', async () => {
      failUploads = true;
      try {
        const up = await visual.POST(req({ action: 'image', key: 'home/home-1/image', data: dataUrl('art-04.webp') }));
        const body = await up.json();
        assert.equal(up.status, 400);
        assert.match(body.error, /Cloudinary upload failed/i);
      } finally {
        failUploads = false;
      }
      assert.equal((await state()).visualImages['home/home-1/image'], undefined);
      assert.equal(cloud.size, 0);
    });

    await check('A .jpg CDN link resolves to the right Cloudinary id', async () => {
      const id = '59d0100b-13f0-4bf2-9994-e530b3b5791b';
      assert.equal(
        publicIdFrom(`https://res.cloudinary.com/test-cloud/image/upload/v1/nada-advisory/${id}.jpg`),
        `nada-advisory/${id}`,
      );
    });

    await check('A legacy disk image is still served by /api/visual-media', async () => {
      const name = '11111111-2222-3333-4444-555555555555.webp';
      fs.mkdirSync(mediaDir, { recursive: true });
      fs.copyFileSync(path.join(__dirname, '../public/art/art-05.webp'), path.join(mediaDir, name));
      fs.writeFileSync(
        path.join(root, 'store.json'),
        JSON.stringify({ entries: [], copy: {}, media: {}, visualImages: { 'home/home-1/image': '/api/visual-media/' + name } }),
      );
      const res = await serve(name);
      assert.equal(res.status, 200);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.ok(bytes.equals(fs.readFileSync(path.join(__dirname, '../public/art/art-05.webp'))));
    });

    console.log(`${count} media lifecycle tests passed`);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
