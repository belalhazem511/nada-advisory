// Image lifecycle on file storage, with the JSON driver in a temp folder:
// failed save, upload, serve, replace, clear, gallery add/remove, bad input.
// Files must live in <NADA_DATA_DIR>/media and leave no orphans behind.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-media-'));
const mediaDir = path.join(root, 'media');
process.env.NADA_DATA_DIR = root;
process.env.MEDIA_ROOT = root;
process.env.ADMIN_PASSWORD = 'Test-only-password-123';
process.env.ADMIN_SESSION_SECRET = 'test-only-secret-not-for-production-123456';
delete process.env.SMTP_HOST;
delete process.env.NOTIFY_FROM;
delete process.env.NOTIFY_TO;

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
const files = () => (fs.existsSync(mediaDir) ? fs.readdirSync(mediaDir).sort() : []);
const serve = (name) => mediaRoute.GET(req({}), { params: Promise.resolve({ name }) });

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
    // --- a broken media folder must fail cleanly --------------------------
    fs.writeFileSync(mediaDir, 'not a folder'); // <MEDIA_ROOT>/media must be a folder
    await check('Unwritable media folder returns a clear error and saves nothing', async () => {
      const before = await (await admin.GET().catch(() => ({ json: async () => ({ media: {} }) }))).json();
      const r = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
      assert.equal(r.status, 200);
      cookie = r.cookies.get('nada_admin').value;
      const up = await admin.POST(req({ action: 'media', id: '1', data: dataUrl('art-01.webp') }));
      const body = await up.json();
      assert.equal(up.status, 400);
      assert.match(body.error, /not writable/i);
      assert.equal((await (await admin.GET()).json()).media['1'], undefined);
      assert.equal(before.media?.['1'], undefined);
    });
    fs.unlinkSync(mediaDir);

    await check('Upload stores the file on disk and serves the same bytes', async () => {
      const up = await admin.POST(req({ action: 'media', id: '1', data: dataUrl('art-01.webp') }));
      assert.equal(up.status, 200, JSON.stringify(await up.json()));
      const name = (await (await admin.GET()).json()).media['1'];
      assert.match(name, /^[a-f0-9-]{36}\.webp$/);
      assert.ok(fs.existsSync(path.join(mediaDir, name)), 'file missing on disk');
      const served = await art1();
      assert.equal(served.status, 200);
      const bytes = Buffer.from(await served.arrayBuffer());
      assert.ok(bytes.equals(fs.readFileSync(path.join(__dirname, '../public/art/art-01.webp'))));
    });

    await check('Replace removes the old file and serves the new one', async () => {
      const oldName = (await (await admin.GET()).json()).media['1'];
      // Age the old file so the prune guard treats it as leftover, not in-flight.
      const past = new Date(Date.now() - 10 * 60000);
      fs.utimesSync(path.join(mediaDir, oldName), past, past);

      const up = await admin.POST(req({ action: 'media', id: '1', data: dataUrl('art-02.webp') }));
      assert.equal(up.status, 200, JSON.stringify(await up.json()));
      const name = (await (await admin.GET()).json()).media['1'];
      assert.notEqual(name, oldName);
      assert.ok(fs.existsSync(path.join(mediaDir, name)));
      assert.equal(fs.existsSync(path.join(mediaDir, oldName)), false, 'old file was not deleted');
      assert.deepEqual(files(), [name]);

      const bytes = Buffer.from(await (await art1()).arrayBuffer());
      assert.ok(bytes.equals(fs.readFileSync(path.join(__dirname, '../public/art/art-02.webp'))));
    });

    await check('Clearing the slot deletes its file and falls back to the shipped image', async () => {
      const name = (await (await admin.GET()).json()).media['1'];
      const past = new Date(Date.now() - 10 * 60000);
      fs.utimesSync(path.join(mediaDir, name), past, past);

      const r = await admin.POST(req({ action: 'media', id: '1' }));
      assert.equal(r.status, 200);
      assert.equal((await (await admin.GET()).json()).media['1'], undefined);
      assert.equal(fs.existsSync(path.join(mediaDir, name)), false, 'file was not deleted');
      assert.equal((await art1()).status, 307);
      assert.deepEqual(files(), []);
    });

    await check('Gallery photo add and remove keeps disk and store in sync', async () => {
      const add = await visual.POST(req({ action: 'add-gallery-photo', key: galleryKey, data: dataUrl('art-03.webp') }));
      const addBody = await add.json();
      assert.equal(add.status, 200, JSON.stringify(addBody));
      const src = addBody.galleryPhotos[galleryKey].at(-1);
      const name = src.split('/').pop();
      assert.ok(fs.existsSync(path.join(mediaDir, name)));
      assert.equal((await serve(name)).status, 200);

      const past = new Date(Date.now() - 10 * 60000);
      fs.utimesSync(path.join(mediaDir, name), past, past);
      const remove = await visual.POST(req({ action: 'remove-gallery-photo', key: galleryKey, src }));
      assert.equal(remove.status, 200);
      assert.deepEqual((await remove.json()).galleryPhotos[galleryKey], []);
      assert.equal(fs.existsSync(path.join(mediaDir, name)), false, 'removed photo file stays on disk');
      assert.equal((await serve(name)).status, 404);
      assert.deepEqual(files(), []);
    });

    await check('Invalid image data is rejected and writes no file', async () => {
      const bad = await visual.POST(req({ action: 'image', key: 'home/home-1/image', data: 'data:image/webp;base64,AAAA' }));
      assert.equal(bad.status, 400);
      assert.deepEqual(files(), []);
      const notAnImage = await visual.POST(req({ action: 'image', key: 'home/home-1/image', data: 'hello' }));
      assert.equal(notAnImage.status, 400);
      assert.deepEqual(files(), []);
    });

    await check('Missing file is a 404, not a broken record', async () => {
      const up = await visual.POST(req({ action: 'image', key: 'home/home-1/image', data: dataUrl('art-04.webp') }));
      assert.equal(up.status, 200);
      const src = (await up.json()).visualImages['home/home-1/image'];
      const name = src.split('/').pop();
      assert.equal((await serve(name)).status, 200);
      fs.unlinkSync(path.join(mediaDir, name));
      assert.equal((await serve(name)).status, 404);
    });

    console.log(`${count} media lifecycle tests passed`);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
