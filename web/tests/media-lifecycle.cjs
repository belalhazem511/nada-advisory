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
const sharp = require('sharp');
const { publicIdFrom } = require('../lib/cloudinary.mjs');
const { mediaPath, readMedia } = require('../lib/media.mjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-media-'));
const mediaDir = path.join(root, 'media');
process.env.NADA_DATA_DIR = root;
process.env.MEDIA_ROOT = root;
process.env.STORE_DRIVER = 'json';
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
const uploadedPayloads = [];

globalThis.fetch = async (url, init = {}) => {
  const href = String(url);
  assert.equal(new URL(href).origin, 'https://api.cloudinary.com');
  const method = (init.method || 'GET').toUpperCase();
  if (href.includes('/resources/image/upload') && method === 'DELETE') {
    const publicId = decodeURIComponent(new URL(href).searchParams.get('public_ids[]') || '');
    const existed = cloud.delete(publicId);
    return Response.json({ deleted: { [publicId]: existed ? 'deleted' : 'not_found' } });
  }
  if (href.includes('/image/upload') && method === 'POST') {
    uploadCalls += 1;
    if (failUploads) {
      return Response.json(
        { error: { message: 'SYNTHETIC_PROVIDER_SECRET_MARKER_do-not-expose' } },
        { status: 400 },
      );
    }
    const form = init.body;
    const folder = form.get('folder');
    const id = form.get('public_id');
    const file = String(form.get('file') || '');
    const comma = file.indexOf(',');
    assert.ok(comma > 0, 'Cloudinary receives a data URL');
    uploadedPayloads.push(Buffer.from(file.slice(comma + 1), 'base64'));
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
const { sanitizeImageMetadata } = require('../lib/image-metadata.ts');

const admin = require('../src/app/api/admin/route.ts');
const visual = require('../src/app/api/visual/route.ts');
const art = require('../src/app/api/art/[id]/route.ts');
const mediaRoute = require('../src/app/api/visual-media/[name]/route.ts');
const jsonStore = require('../lib/store-json.ts');
const req = (body) =>
  new Request('http://localhost:3000/api/test', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      host: 'localhost:3000',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
const dataUrl = (file) =>
  'data:image/webp;base64,' +
  fs.readFileSync(path.join(__dirname, '../public/art', file)).toString('base64');
const art1 = () => art.GET(req({}), { params: Promise.resolve({ id: '1' }) });
const galleryKey = 'home/home-2/gallery-photos';
const serve = (name) => mediaRoute.GET(req({}), { params: Promise.resolve({ name }) });
const state = async () => (await admin.GET()).json();
const cloudUrl =
  /^https:\/\/res\.cloudinary\.com\/test-cloud\/image\/upload\/v\d+\/nada-advisory\/[a-f0-9-]{36}\.webp$/;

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

    await check('Busy validation returns retry guidance without uploading', async () => {
      const gate = globalThis[Symbol.for('nada-advisory.image-validation-gate')];
      const before = uploadCalls;
      const releaseActive = await gate.acquire();
      const queued = gate.acquire();
      const response = await visual.POST(
        req({ action: 'image', key: 'home/home-1/image', data: dataUrl('art-04.webp') }),
      );
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('retry-after'), '1');
      assert.equal(uploadCalls, before);
      releaseActive();
      const releaseQueued = await queued;
      releaseQueued();
    });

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
      assert.deepEqual(
        uploadedPayloads.at(-1),
        fs.readFileSync(path.join(__dirname, '../public/art/art-01.webp')),
        'validation passes the original compressed bytes through unchanged',
      );
    });

    await check('A failed replacement upload leaves the existing artwork available', async () => {
      failUploads = true;
      try {
        const up = await admin.POST(
          req({ action: 'media', id: '1', data: dataUrl('art-02.webp') }),
        );
        assert.equal(up.status, 400);
      } finally {
        failUploads = false;
      }
      assert.equal((await state()).media['1'], firstUrl);
      assert.deepEqual([...cloud.values()], [firstUrl]);
    });

    await check('A failed JSON persistence discards only the new upload', async () => {
      const originalChange = jsonStore.change;
      jsonStore.change = async () => {
        throw new Error('Simulated test persistence failure');
      };
      try {
        const up = await admin.POST(
          req({ action: 'media', id: '1', data: dataUrl('art-02.webp') }),
        );
        assert.equal(up.status, 400);
      } finally {
        jsonStore.change = originalChange;
      }
      assert.equal((await state()).media['1'], firstUrl);
      assert.deepEqual([...cloud.values()], [firstUrl]);
    });

    await check('The artwork route redirects to the Cloudinary link', async () => {
      const res = await art1();
      assert.equal(res.status, 307);
      assert.equal(res.headers.get('location'), firstUrl);
    });

    await check('Replace stores the new link and retains the old asset for safe cleanup', async () => {
      const up = await admin.POST(req({ action: 'media', id: '1', data: dataUrl('art-02.webp') }));
      assert.equal(up.status, 200, JSON.stringify(await up.json()));
      const next = (await state()).media['1'];
      assert.match(next, cloudUrl);
      assert.notEqual(next, firstUrl);
      assert.equal(cloud.size, 2, 'old asset should remain until coordinated cleanup');
      assert.ok([...cloud.values()].includes(next));
      assert.ok([...cloud.values()].includes(firstUrl));
    });

    await check(
      'Clearing the slot preserves its asset and falls back to the shipped image',
      async () => {
        const r = await admin.POST(req({ action: 'media', id: '1' }));
        assert.equal(r.status, 200);
        assert.equal((await state()).media['1'], undefined);
        assert.equal(cloud.size, 2, 'unreferenced asset remains for coordinated cleanup');
        const res = await art1();
        assert.equal(res.status, 307);
        assert.equal(new URL(res.headers.get('location')).pathname, '/art/art-01.webp');
      },
    );

    await check('Gallery photo add and remove keeps Cloudinary and the store in sync', async () => {
      const add = await visual.POST(
        req({ action: 'add-gallery-photo', key: galleryKey, data: dataUrl('art-03.webp') }),
      );
      const addBody = await add.json();
      assert.equal(add.status, 200, JSON.stringify(addBody));
      const src = addBody.galleryPhotos[galleryKey].at(-1);
      assert.match(src, cloudUrl);
      assert.equal(cloud.size, 3);
      const served = await serve(src.split('/').pop());
      assert.equal(served.status, 307); // redirect to the CDN
      assert.equal(served.headers.get('location'), src);

      const remove = await visual.POST(
        req({ action: 'remove-gallery-photo', key: galleryKey, src }),
      );
      assert.equal(remove.status, 200);
      assert.deepEqual((await remove.json()).galleryPhotos[galleryKey], []);
      assert.equal(cloud.size, 3, 'removed photo remains for coordinated cleanup');
    });

    await check('Invalid image data is rejected and uploads nothing', async () => {
      const before = uploadCalls;
      const cloudBefore = cloud.size;
      const bad = await visual.POST(
        req({ action: 'image', key: 'home/home-1/image', data: 'data:image/webp;base64,AAAA' }),
      );
      assert.equal(bad.status, 400);
      const notAnImage = await visual.POST(
        req({ action: 'image', key: 'home/home-1/image', data: 'hello' }),
      );
      assert.equal(notAnImage.status, 400);
      const validWebp = dataUrl('art-04.webp').split(',')[1];
      const malformedBase64 = await admin.POST(
        req({ action: 'media', id: '2', data: `data:image/webp;base64,${validWebp}=` }),
      );
      assert.equal(malformedBase64.status, 400);
      const mismatchedMime = await visual.POST(
        req({ action: 'image', key: 'home/home-1/image', data: `data:image/png;base64,${validWebp}` }),
      );
      assert.equal(mismatchedMime.status, 400);
      const tinyPng = await sharp({
        create: { width: 2, height: 2, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } },
      }).png().toBuffer();
      const missingIend = await visual.POST(
        req({
          action: 'image',
          key: 'home/home-1/image',
          data: `data:image/png;base64,${tinyPng.subarray(0, tinyPng.length - 12).toString('base64')}`,
        }),
      );
      assert.equal(missingIend.status, 400);
      assert.equal(uploadCalls, before);
      assert.equal(cloud.size, cloudBefore);
    });

    await check('A failed Cloudinary upload saves no reference', async () => {
      const cloudBefore = cloud.size;
      failUploads = true;
      try {
        const up = await visual.POST(
          req({ action: 'image', key: 'home/home-1/image', data: dataUrl('art-04.webp') }),
        );
        const body = await up.json();
        assert.equal(up.status, 400);
        assert.match(body.error, /Cloudinary upload failed/i);
        assert.equal(body.error.includes('SYNTHETIC_PROVIDER_SECRET_MARKER_do-not-expose'), false);
      } finally {
        failUploads = false;
      }
      assert.equal((await state()).visualImages['home/home-1/image'], undefined);
      assert.equal(cloud.size, cloudBefore);
    });

    await check('Session is revalidated after upload and the asset is discarded on revocation', async () => {
      const storeModule = require('../lib/store.ts');
      const originalAuthorized = storeModule.authorized;
      const cloudBefore = cloud.size;
      let calls = 0;
      storeModule.authorized = async () => {
        calls += 1;
        return calls === 1;
      };
      try {
        const up = await admin.POST(
          req({ action: 'media', id: '2', data: dataUrl('art-03.webp') }),
        );
        assert.equal(up.status, 401);
      } finally {
        storeModule.authorized = originalAuthorized;
      }
      assert.equal(calls >= 2, true, 'session must be revalidated before persistence');
      assert.equal((await state()).media['2'], undefined);
      assert.equal(cloud.size, cloudBefore, 'unreferenced upload from a revoked request is discarded');
    });

    await check('An uncertain persistence outcome retains the uploaded asset', async () => {
      const { PersistenceUncertainError } = require('../lib/store.ts');
      const originalChange = jsonStore.change;
      const cloudBefore = cloud.size;
      jsonStore.change = async () => {
        throw new PersistenceUncertainError();
      };
      try {
        const up = await admin.POST(
          req({ action: 'media', id: '3', data: dataUrl('art-04.webp') }),
        );
        assert.equal(up.status, 503);
        assert.match((await up.json()).error, /could not be confirmed/i);
      } finally {
        jsonStore.change = originalChange;
      }
      assert.equal((await state()).media['3'], undefined);
      assert.equal(
        cloud.size,
        cloudBefore + 1,
        'asset is retained when the commit outcome cannot be proven',
      );
    });

    await check('Concurrent editor writes preserve store data and both media references', async () => {
      const before = await state();
      const [firstUpdate, secondUpdate] = await Promise.all([
        admin.POST(req({ action: 'media', id: '4', data: dataUrl('art-01.webp') })),
        admin.POST(req({ action: 'media', id: '5', data: dataUrl('art-02.webp') })),
      ]);
      assert.equal(firstUpdate.status, 200, JSON.stringify(await firstUpdate.json()));
      assert.equal(secondUpdate.status, 200, JSON.stringify(await secondUpdate.json()));
      const after = await state();
      assert.match(after.media['4'], cloudUrl);
      assert.match(after.media['5'], cloudUrl);
      assert.notEqual(after.media['4'], after.media['5']);
      assert.deepEqual(after.entries, before.entries);
      assert.deepEqual(after.visualImages, before.visualImages);
      assert.deepEqual(after.copy, before.copy);
    });

    await check('A cancelled request cannot start a queued write and its upload is discarded', async () => {
      const cloudBefore = cloud.size;
      const uploadsBefore = uploadCalls;
      let beginBlocker;
      const blockerStarted = new Promise((resolve) => { beginBlocker = resolve; });
      let releaseBlocker;
      const blockerHeld = new Promise((resolve) => { releaseBlocker = resolve; });
      const blocker = jsonStore.change(async () => {
        beginBlocker();
        await blockerHeld;
      });
      await blockerStarted;

      const controller = new AbortController();
      const request = new Request('http://localhost:3000/api/admin', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          host: 'localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ action: 'media', id: '6', data: dataUrl('art-05.webp') }),
        signal: controller.signal,
      });
      const pending = admin.POST(request);
      for (let attempt = 0; attempt < 200 && uploadCalls === uploadsBefore; attempt += 1)
        await new Promise((resolve) => setTimeout(resolve, 2));
      assert.equal(uploadCalls, uploadsBefore + 1, 'upload completes before cancellation');
      controller.abort();
      releaseBlocker();
      await blocker;

      const response = await pending;
      assert.equal(response.status, 408);
      assert.equal((await state()).media['6'], undefined);
      assert.equal(cloud.size, cloudBefore, 'upload from a cancelled request is discarded');
    });

    await check('A .jpg CDN link resolves to the right Cloudinary id', async () => {
      const id = '59d0100b-13f0-4bf2-9994-e530b3b5791b';
      assert.equal(
        publicIdFrom(
          `https://res.cloudinary.com/test-cloud/image/upload/v1/nada-advisory/${id}.jpg`,
        ),
        `nada-advisory/${id}`,
      );
    });

    await check('Admin and visual uploads send only sanitized image bytes to Cloudinary', async () => {
      const source = await sharp({
        create: { width: 5, height: 4, channels: 3, background: '#324354' },
      })
        .withExif({ IFD0: { Orientation: '1', Artist: 'Synthetic Upload Artist', Make: 'Synthetic Upload Camera' } })
        .jpeg({ quality: 90 })
        .toBuffer();
      const expected = sanitizeImageMetadata(source, 'jpeg');
      assert.notDeepEqual(expected, source, 'fixture contains metadata to remove');
      const encoded = `data:image/jpeg;base64,${source.toString('base64')}`;

      const adminUpload = await admin.POST(req({ action: 'media', id: '19', data: encoded }));
      assert.equal(adminUpload.status, 200, JSON.stringify(await adminUpload.json()));
      assert.deepEqual(uploadedPayloads.at(-1), expected);

      const visualUpload = await visual.POST(
        req({ action: 'image', key: 'home/home-1/image', data: encoded }),
      );
      assert.equal(visualUpload.status, 200, JSON.stringify(await visualUpload.json()));
      assert.deepEqual(uploadedPayloads.at(-1), expected);
      assert.equal(uploadedPayloads.at(-1).includes(Buffer.from('Synthetic Upload Camera')), false);
      assert.equal(uploadedPayloads.at(-1).includes(Buffer.from('Synthetic Upload Artist')), true);
    });

    await check('A legacy disk image is still served by /api/visual-media', async () => {
      const name = '11111111-2222-3333-4444-555555555555.webp';
      fs.mkdirSync(mediaDir, { recursive: true });
      fs.copyFileSync(path.join(__dirname, '../public/art/art-05.webp'), path.join(mediaDir, name));
      fs.writeFileSync(
        path.join(root, 'store.json'),
        JSON.stringify({
          entries: [],
          copy: {},
          media: {},
          visualImages: { 'home/home-1/image': '/api/visual-media/' + name },
        }),
      );
      const res = await serve(name);
      assert.equal(res.status, 200);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.ok(bytes.equals(fs.readFileSync(path.join(__dirname, '../public/art/art-05.webp'))));
    });

    await check('Media paths reject traversal names before filesystem access', async () => {
      for (const name of [
        '../store.json',
        '..\\store.json',
        '/etc/passwd',
        'C:\\Windows\\win.ini',
        'not-a-guid.webp',
      ]) {
        assert.throws(() => mediaPath(name), /Invalid media file name/);
        await assert.rejects(readMedia(name), /Invalid media file name/);
      }
      const name = '22222222-3333-4444-5555-666666666666.webp';
      assert.equal(path.dirname(mediaPath(name)), mediaDir);
    });

    await check('JSON cleanup defers deletion and retains orphan and replacement candidates', async () => {
      fs.mkdirSync(mediaDir, { recursive: true });
      const old = new Date(Date.now() - 120000);
      const orphan = path.join(mediaDir, '33333333-4444-5555-6666-777777777777.webp');
      const unrelated = path.join(mediaDir, 'keep-notes.txt');
      const directory = path.join(mediaDir, 'keep-folder');
      fs.writeFileSync(orphan, 'synthetic orphan image');
      fs.writeFileSync(unrelated, 'synthetic unrelated file');
      fs.mkdirSync(directory);
      fs.utimesSync(orphan, old, old);
      fs.utimesSync(unrelated, old, old);
      fs.utimesSync(directory, old, old);

      await jsonStore.pruneMedia([path.basename(orphan)]);

      assert.equal(fs.existsSync(orphan), true);
      assert.equal(fs.existsSync(unrelated), true);
      assert.equal(fs.statSync(directory).isDirectory(), true);
    });

    console.log(`${count} media lifecycle tests passed`);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
