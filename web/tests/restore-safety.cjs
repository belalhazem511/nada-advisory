// Isolated regression tests for safe, recoverable page restoration (ISS-02).
// Exercises disposable local JSON storage and mocked SQL transaction validation;
// never touches production databases, live Cloudinary, or SMTP.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-restore-safety-'));
process.env.STORE_DRIVER = 'json';
process.env.NADA_DATA_DIR = root;
process.env.MEDIA_ROOT = path.join(root, 'media');
process.env.ADMIN_PASSWORD = 'Restore-safety-test-password-123';
process.env.ADMIN_SESSION_SECRET = 'restore-safety-test-secret-at-least-32-bytes-long';
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-key';
process.env.CLOUDINARY_SECRET = 'test-secret';
process.env.CLOUDINARY_FOLDER = 'nada-advisory';
delete process.env.NEXT_PUBLIC_SITE_URL;
delete process.env.VERCEL;
delete process.env.VERCEL_ENV;

const cloudinaryDeletes = [];
globalThis.fetch = async (url, init = {}) => {
  const href = String(url);
  const method = (init.method || 'GET').toUpperCase();
  if (href.includes('/resources/image/upload') && method === 'DELETE') {
    cloudinaryDeletes.push(href);
    return Response.json({ deleted: {} });
  }
  throw new Error(`Unexpected network fetch during restore test: ${method} ${href}`);
};

let cookie = '';
let pruneCalls = 0;
let discardCalls = 0;

const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === 'next/headers') {
    return { cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) };
  }
  if (id.endsWith('/lib/media-files')) {
    const mod = originalLoad.call(this, id, ...args);
    return {
      ...mod,
      discardImage: async (url) => {
        discardCalls += 1;
        return mod.discardImage(url);
      },
    };
  }
  return originalLoad.call(this, id, ...args);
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

const store = require('../lib/store.ts');
const origPrune = store.pruneUnusedMedia;
store.pruneUnusedMedia = async (...args) => {
  pruneCalls += 1;
  return origPrune(...args);
};
const { validateSqlStore } = require('../lib/store-sql-validation.ts');
const { publicVisualData } = require('../lib/store-common.ts');
const { restoreBackupKey, restorePageSafely, undoPageRestore } = require('../lib/page-restore.ts');
const { textStyleKey } = require('../src/shared/utils/text-style.ts');
const admin = require('../src/app/api/admin/route.ts');
const visual = require('../src/app/api/visual/route.ts');

const req = (body, origin = 'http://localhost:3000') =>
  new Request('http://localhost:3000/api/visual', {
    method: 'POST',
    headers: { origin, host: 'localhost:3000', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const imgUrl = (uuid) =>
  `https://res.cloudinary.com/test-cloud/image/upload/v1/nada-advisory/${uuid}.webp`;

const IMG_TOURS_HERO = imgUrl('11111111-1111-4111-8111-111111111111');
const IMG_TOURS_STORY = imgUrl('22222222-2222-4222-8222-222222222222');
const IMG_TOURS_BOOKING = imgUrl('33333333-3333-4333-8333-333333333333');
const IMG_HOME_VISIBLE = imgUrl('44444444-4444-4444-8444-444444444444');
const IMG_HOME_GALLERY = imgUrl('55555555-5555-4555-8555-555555555555');
const IMG_HOME_HIDDEN = imgUrl('66666666-6666-4666-8666-666666666666');
const IMG_ABOUT_UNRELATED = imgUrl('77777777-7777-4777-8777-777777777777');
const IMG_LEGACY_SLOT_7 = imgUrl('88888888-8888-4888-8888-888888888888');
const IMG_LEGACY_SLOT_3 = imgUrl('99999999-9999-4999-8999-999999999999');

let count = 0;
const check = async (name, fn) => {
  await fn();
  count += 1;
  console.log(`PASS ${name}`);
};

(async () => {
  try {
    // 1. Seed rich disposable CMS state spanning all supported pages, hidden legacy sections,
    //    custom text/formatting, uploaded images, gallery photos, copied sections, and custom order.
    const loginRes = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
    assert.equal(loginRes.status, 200);
    cookie = loginRes.cookies.get('nada_admin').value;

    await store.change((s) => {
      s.entries = [
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          kind: 'review',
          name: 'Synthetic Reviewer',
          showName: true,
          email: 'reviewer@example.invalid',
          message: 'Wonderful experience.',
          date: '',
          time: '',
          topic: '',
          status: 'Published',
          created: '2026-01-10T12:00:00.000Z',
          delivery: 'Not applicable',
        },
      ];
      s.copy = {
        'app/private-gallery-tours/page:1': 'LEGACY HERO EYEBROW',
        'app/private-gallery-tours/page:5': 'LEGACY STORY EYEBROW',
        'app/private-gallery-tours/page:11': 'LEGACY TESTIMONIALS EYEBROW',
        'end.title': 'LEGACY CLOSING TITLE',
        'app/about/page:1': 'UNRELATED ABOUT LEGACY COPY',
      };
      s.media = {
        '3': IMG_LEGACY_SLOT_3,
        '7': IMG_LEGACY_SLOT_7,
      };
      s.layouts = {
        'private-gallery-tours': [
          { id: 'private-gallery-tours-1', type: 'private-gallery-tours-1', hidden: true },
          { id: 'private-gallery-tours-2', type: 'private-gallery-tours-2', hidden: true },
          { id: 'private-gallery-tours-3', type: 'private-gallery-tours-3', hidden: false },
          { id: 'tours-copied-visible', type: 'about-2', hidden: false },
          { id: 'private-gallery-tours-4', type: 'private-gallery-tours-4', hidden: true },
          { id: 'private-gallery-tours-5', type: 'private-gallery-tours-5', hidden: true },
        ],
        home: [
          { id: 'home-2', type: 'home-2', hidden: false },
          { id: 'home-1', type: 'home-1', hidden: false },
          { id: 'home-copied-visible', type: 'about-3', hidden: false },
          { id: 'art-perspectives-4', type: 'art-perspectives-4', hidden: true },
          { id: 'home-hidden-custom', type: 'about-2', hidden: true },
          { id: 'home-8', type: 'home-8', hidden: false },
        ],
        about: [
          { id: 'about-1', type: 'about-1', hidden: false },
          { id: 'about-2', type: 'about-2', hidden: false },
          { id: 'about-3', type: 'about-3', hidden: false },
          { id: 'about-4', type: 'about-4', hidden: false },
          { id: 'about-5', type: 'about-5', hidden: false },
        ],
      };
      s.visualCopy = {
        'global/site:perspectives-merged-v1': '1',
        'global/site:client-revisions-v1': '1',
        'global/order:navigation': JSON.stringify([
          '/',
          '/services',
          '/private-gallery-tours',
          '/about',
          '/contact',
        ]),
        // Preserved hidden legacy tours sections (-1, -2, -4, -5)
        'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2':
          'Preserved Tours Hero Subtitle',
        [textStyleKey(
          'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2',
        )]: JSON.stringify({ fontSize: 48, italic: true }),
        'private-gallery-tours/private-gallery-tours-2/app/private-gallery-tours/page:6':
          'Preserved Tours Story Heading',
        'private-gallery-tours/private-gallery-tours-4/app/private-gallery-tours/page:12':
          'Preserved Tours Testimonials CTA',
        'private-gallery-tours/private-gallery-tours-5/end.link': 'Preserved Tours Closing Link',
        // Visible booking & visible copied section on tours
        'private-gallery-tours/private-gallery-tours-3/app/private-gallery-tours/page:9':
          'Custom Booking Eyebrow',
        [textStyleKey(
          'private-gallery-tours/private-gallery-tours-3/app/private-gallery-tours/page:9',
        )]: JSON.stringify({ fontSize: 18, bold: true, align: 'center' }),
        'private-gallery-tours/tours-copied-visible/app/about/page:2': 'Copied Philosophy on Tours',
        // Home visible edits + formatting + copied section + hidden sections
        'home/home-1/app/page:1': 'Custom Home Hero',
        [textStyleKey('home/home-1/app/page:1')]: JSON.stringify({
          fontSize: 72,
          bold: true,
          align: 'left',
        }),
        'home/home-copied-visible/app/about/page:6': 'Copied Story on Home',
        'home/art-perspectives-4/end.title': 'Preserved Hidden Perspectives Closing',
        'home/home-hidden-custom/app/about/page:2': 'Preserved Hidden Custom Philosophy',
        // Unrelated page (about)
        'about/about-2/app/about/page:2': 'Unrelated About Text',
        [textStyleKey('about/about-2/app/about/page:2')]: JSON.stringify({ fontSize: 32 }),
      };
      s.visualImages = {
        'private-gallery-tours/private-gallery-tours-1/app.private-gallery-tours.page.image.1//api/art/7':
          IMG_TOURS_HERO,
        'private-gallery-tours/private-gallery-tours-2/app.private-gallery-tours.page.image.4//api/art/3':
          IMG_TOURS_STORY,
        'private-gallery-tours/private-gallery-tours-3/app.private-gallery-tours.page.image.7//api/art/1':
          IMG_TOURS_BOOKING,
        'home/home-1/hero-bg': IMG_HOME_VISIBLE,
        'home/home-hidden-custom/section-background': IMG_HOME_HIDDEN,
        'about/about-2/section-background': IMG_ABOUT_UNRELATED,
      };
      s.galleryPhotos = {
        'home/home-2/gallery-photos': [IMG_HOME_GALLERY],
        'about/about-4/gallery-photos': [IMG_ABOUT_UNRELATED],
      };
      s.removedPhotos = {
        'home/home-2/gallery-photos': ['/api/art/13'],
      };
    });

    validateSqlStore(await store.read());

    await check('Unauthorized and cross-origin restore/undo requests are rejected', async () => {
      const savedCookie = cookie;
      cookie = '';
      assert.equal(
        (await visual.POST(req({ action: 'restore-page', page: 'private-gallery-tours' }))).status,
        403,
      );
      assert.equal(
        (await visual.POST(req({ action: 'undo-restore-page', page: 'private-gallery-tours' })))
          .status,
        403,
      );
      cookie = savedCookie;
      assert.equal(
        (
          await visual.POST(
            req(
              { action: 'restore-page', page: 'private-gallery-tours' },
              'https://evil.example.invalid',
            ),
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await visual.POST(
            req(
              { action: 'undo-restore-page', page: 'private-gallery-tours' },
              'https://evil.example.invalid',
            ),
          )
        ).status,
        403,
      );
      assert.equal(
        (await visual.POST(req({ action: 'restore-page', page: 'not-a-page' }))).status,
        400,
      );
      assert.equal(
        (await visual.POST(req({ action: 'undo-restore-page', page: 'about' }))).status,
        400,
      );
    });

    await check(
      'Restoring Private Gallery Tours preserves all 4 hidden legacy sections, legacy copy/media, and unrelated pages',
      async () => {
        const before = await store.read();
        pruneCalls = 0;
        discardCalls = 0;

        const res = await visual.POST(
          req({ action: 'restore-page', page: 'private-gallery-tours' }),
        );
        assert.equal(res.status, 200);
        const after = await store.read();
        validateSqlStore(after);

        // No media pruning or deletion occurred during restore.
        assert.equal(pruneCalls, 0);
        assert.equal(discardCalls, 0);
        assert.deepEqual(cloudinaryDeletes, []);

        // All 4 hidden legacy tours sections and their text, formatting, images, and legacy copy fallbacks survive.
        assert.equal(
          after.visualCopy[
            'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2'
          ],
          'Preserved Tours Hero Subtitle',
        );
        assert.equal(
          after.visualCopy[
            textStyleKey(
              'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2',
            )
          ],
          JSON.stringify({ fontSize: 48, italic: true }),
        );
        assert.equal(
          after.visualCopy[
            'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:1'
          ],
          'LEGACY HERO EYEBROW',
        );
        assert.equal(
          after.visualCopy[
            'private-gallery-tours/private-gallery-tours-2/app/private-gallery-tours/page:6'
          ],
          'Preserved Tours Story Heading',
        );
        assert.equal(
          after.visualCopy[
            'private-gallery-tours/private-gallery-tours-2/app/private-gallery-tours/page:5'
          ],
          'LEGACY STORY EYEBROW',
        );
        assert.equal(
          after.visualCopy[
            'private-gallery-tours/private-gallery-tours-4/app/private-gallery-tours/page:12'
          ],
          'Preserved Tours Testimonials CTA',
        );
        assert.equal(
          after.visualCopy[
            'private-gallery-tours/private-gallery-tours-4/app/private-gallery-tours/page:11'
          ],
          'LEGACY TESTIMONIALS EYEBROW',
        );
        assert.equal(
          after.visualCopy['private-gallery-tours/private-gallery-tours-5/end.link'],
          'Preserved Tours Closing Link',
        );
        assert.equal(
          after.visualCopy['private-gallery-tours/private-gallery-tours-5/end.title'],
          'LEGACY CLOSING TITLE',
        );
        assert.equal(
          after.visualImages[
            'private-gallery-tours/private-gallery-tours-1/app.private-gallery-tours.page.image.1//api/art/7'
          ],
          IMG_TOURS_HERO,
        );
        assert.equal(
          after.visualImages[
            'private-gallery-tours/private-gallery-tours-2/app.private-gallery-tours.page.image.4//api/art/3'
          ],
          IMG_TOURS_STORY,
        );

        // Visible edits and visible copied section on Private Gallery Tours were reset to default.
        assert.equal(
          after.visualCopy[
            'private-gallery-tours/private-gallery-tours-3/app/private-gallery-tours/page:9'
          ],
          undefined,
        );
        assert.equal(
          after.visualCopy['private-gallery-tours/tours-copied-visible/app/about/page:2'],
          undefined,
        );
        assert.equal(
          after.visualImages[
            'private-gallery-tours/private-gallery-tours-3/app.private-gallery-tours.page.image.7//api/art/1'
          ],
          undefined,
        );
        assert.equal(after.layouts['private-gallery-tours'], undefined);

        // Backup snapshot exists in store, is omitted from publicVisualData, and hidden default tours data stays private.
        assert.ok(after.visualCopy[restoreBackupKey('private-gallery-tours')]);
        const pub = publicVisualData(after);
        assert.equal(pub.visualCopy[restoreBackupKey('private-gallery-tours')], undefined);
        assert.equal(
          pub.visualCopy[
            'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2'
          ],
          undefined,
        );
        assert.equal(
          pub.visualImages[
            'private-gallery-tours/private-gallery-tours-1/app.private-gallery-tours.page.image.1//api/art/7'
          ],
          undefined,
        );

        // Unrelated pages, global nav, entries, copy, and media are completely unchanged.
        assert.deepEqual(after.entries, before.entries);
        assert.deepEqual(after.copy, before.copy);
        assert.deepEqual(after.media, before.media);
        assert.deepEqual(after.layouts.home, before.layouts.home);
        assert.deepEqual(after.layouts.about, before.layouts.about);
        assert.equal(after.visualCopy['about/about-2/app/about/page:2'], 'Unrelated About Text');
        assert.equal(after.visualImages['about/about-2/section-background'], IMG_ABOUT_UNRELATED);
        assert.equal(after.visualCopy['home/home-1/app/page:1'], 'Custom Home Hero');
      },
    );

    await check(
      'Repeated restore requests do not clobber the recoverable backup or damage protected hidden data',
      async () => {
        const beforeSecond = await store.read();
        const backupBefore = beforeSecond.visualCopy[restoreBackupKey('private-gallery-tours')];
        assert.ok(backupBefore);

        const res = await visual.POST(
          req({ action: 'restore-page', page: 'private-gallery-tours' }),
        );
        assert.equal(res.status, 200);
        const afterSecond = await store.read();
        assert.equal(
          afterSecond.visualCopy[restoreBackupKey('private-gallery-tours')],
          backupBefore,
        );
        assert.equal(
          afterSecond.visualCopy[
            'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2'
          ],
          'Preserved Tours Hero Subtitle',
        );
      },
    );

    await check(
      'Undo restore recovers exact pre-restore Tours layout, text, formatting, images, and copied sections',
      async () => {
        const res = await visual.POST(
          req({ action: 'undo-restore-page', page: 'private-gallery-tours' }),
        );
        assert.equal(res.status, 200);
        const recovered = await store.read();
        validateSqlStore(recovered);

        assert.equal(recovered.visualCopy[restoreBackupKey('private-gallery-tours')], undefined);
        assert.equal(recovered.restoredPages['private-gallery-tours'], undefined);
        assert.equal(
          recovered.visualCopy[
            'private-gallery-tours/private-gallery-tours-3/app/private-gallery-tours/page:9'
          ],
          'Custom Booking Eyebrow',
        );
        assert.equal(
          recovered.visualCopy[
            textStyleKey(
              'private-gallery-tours/private-gallery-tours-3/app/private-gallery-tours/page:9',
            )
          ],
          JSON.stringify({ fontSize: 18, bold: true, align: 'center' }),
        );
        assert.equal(
          recovered.visualCopy['private-gallery-tours/tours-copied-visible/app/about/page:2'],
          'Copied Philosophy on Tours',
        );
        assert.equal(
          recovered.visualImages[
            'private-gallery-tours/private-gallery-tours-3/app.private-gallery-tours.page.image.7//api/art/1'
          ],
          IMG_TOURS_BOOKING,
        );
        assert.ok(
          recovered.layouts['private-gallery-tours'].some((b) => b.id === 'tours-copied-visible'),
        );
        // Preserved hidden sections remain intact after undo as well.
        assert.equal(
          recovered.visualCopy[
            'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2'
          ],
          'Preserved Tours Hero Subtitle',
        );
      },
    );

    await check(
      'Restoring Home preserves hidden sections, clears visible edits/gallery/order, and recovers all on undo',
      async () => {
        const beforeHome = await store.read();
        const res = await visual.POST(req({ action: 'restore-page', page: 'home' }));
        assert.equal(res.status, 200);
        const afterHome = await store.read();
        validateSqlStore(afterHome);

        // Hidden sections on Home survive in layout and retain their content + images.
        assert.ok(
          afterHome.layouts.home.some((b) => b.id === 'art-perspectives-4' && b.hidden === true),
        );
        assert.ok(
          afterHome.layouts.home.some((b) => b.id === 'home-hidden-custom' && b.hidden === true),
        );
        assert.equal(
          afterHome.visualCopy['home/art-perspectives-4/end.title'],
          'Preserved Hidden Perspectives Closing',
        );
        assert.equal(
          afterHome.visualCopy['home/home-hidden-custom/app/about/page:2'],
          'Preserved Hidden Custom Philosophy',
        );
        assert.equal(
          afterHome.visualImages['home/home-hidden-custom/section-background'],
          IMG_HOME_HIDDEN,
        );

        // Visible Home customizations, gallery additions, removedPhotos, and copied section were reset.
        assert.equal(afterHome.visualCopy['home/home-1/app/page:1'], undefined);
        assert.equal(afterHome.visualCopy[textStyleKey('home/home-1/app/page:1')], undefined);
        assert.equal(afterHome.visualCopy['home/home-copied-visible/app/about/page:6'], undefined);
        assert.equal(afterHome.visualImages['home/home-1/hero-bg'], undefined);
        assert.equal(afterHome.galleryPhotos['home/home-2/gallery-photos'], undefined);
        assert.equal(afterHome.removedPhotos['home/home-2/gallery-photos'], undefined);
        assert.equal(
          afterHome.layouts.home.some((b) => b.id === 'home-copied-visible'),
          false,
        );
        assert.equal(afterHome.layouts.home[0].id, 'home-1');

        // Unrelated About gallery & copy untouched.
        assert.deepEqual(afterHome.galleryPhotos['about/about-4/gallery-photos'], [
          IMG_ABOUT_UNRELATED,
        ]);
        assert.equal(afterHome.visualCopy['about/about-2/app/about/page:2'], 'Unrelated About Text');

        // Undo Home restore recovers custom order, text, formatting, images, galleryPhotos, removedPhotos, copied section.
        const undoRes = await visual.POST(req({ action: 'undo-restore-page', page: 'home' }));
        assert.equal(undoRes.status, 200);
        const recoveredHome = await store.read();
        validateSqlStore(recoveredHome);

        assert.deepEqual(recoveredHome.layouts.home, beforeHome.layouts.home);
        assert.equal(recoveredHome.visualCopy['home/home-1/app/page:1'], 'Custom Home Hero');
        assert.equal(
          recoveredHome.visualCopy[textStyleKey('home/home-1/app/page:1')],
          JSON.stringify({ fontSize: 72, bold: true, align: 'left' }),
        );
        assert.equal(
          recoveredHome.visualCopy['home/home-copied-visible/app/about/page:6'],
          'Copied Story on Home',
        );
        assert.equal(recoveredHome.visualImages['home/home-1/hero-bg'], IMG_HOME_VISIBLE);
        assert.deepEqual(recoveredHome.galleryPhotos['home/home-2/gallery-photos'], [
          IMG_HOME_GALLERY,
        ]);
        assert.deepEqual(recoveredHome.removedPhotos['home/home-2/gallery-photos'], ['/api/art/13']);
        assert.equal(
          recoveredHome.visualCopy['home/home-hidden-custom/app/about/page:2'],
          'Preserved Hidden Custom Philosophy',
        );
      },
    );

    await check('Failed restore transaction leaves zero partial changes on disk', async () => {
      const beforeFail = await store.read();
      const origRename = fsPromises.rename;
      fsPromises.rename = async () => {
        throw new Error('synthetic disk commit failure');
      };
      try {
        const res = await visual.POST(req({ action: 'restore-page', page: 'about' }));
        assert.ok(res.status >= 400);
      } finally {
        fsPromises.rename = origRename;
      }
      const afterFail = await store.read();
      assert.deepEqual(afterFail, beforeFail);
    });

    await check('Corrupt backup snapshot fails undo atomically without mutating store', async () => {
      await store.change((s) => {
        s.visualCopy[restoreBackupKey('about')] = '{"version":1,"page":"home","bad":true}';
      });
      const beforeCorrupt = await store.read();
      const res = await visual.POST(req({ action: 'undo-restore-page', page: 'about' }));
      assert.equal(res.status, 400);
      const afterCorrupt = await store.read();
      assert.deepEqual(afterCorrupt, beforeCorrupt);
    });

    await check('Unit helper restorePageSafely + undoPageRestore passes SQL validation round-trip', () => {
      const synthetic = {
        entries: [],
        copy: { 'app/private-gallery-tours/page:1': 'Legacy eyebrow' },
        media: { '7': IMG_LEGACY_SLOT_7 },
        visualCopy: {
          'private-gallery-tours/private-gallery-tours-3/app/private-gallery-tours/page:9': 'Edited',
        },
        visualImages: {
          'private-gallery-tours/private-gallery-tours-3/photo': IMG_TOURS_BOOKING,
        },
        galleryPhotos: {},
        removedPhotos: {},
        restoredPages: {},
        layouts: {},
      };
      restorePageSafely(synthetic, 'private-gallery-tours');
      validateSqlStore(synthetic);
      assert.equal(
        synthetic.visualCopy[
          'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:1'
        ],
        'Legacy eyebrow',
      );
      assert.equal(
        synthetic.visualImages[
          'private-gallery-tours/private-gallery-tours-1/app.private-gallery-tours.page.image.1//api/art/7'
        ],
        IMG_LEGACY_SLOT_7,
      );
      undoPageRestore(synthetic, 'private-gallery-tours');
      validateSqlStore(synthetic);
      assert.equal(
        synthetic.visualCopy[
          'private-gallery-tours/private-gallery-tours-3/app/private-gallery-tours/page:9'
        ],
        'Edited',
      );
      assert.equal(
        synthetic.visualImages['private-gallery-tours/private-gallery-tours-3/photo'],
        IMG_TOURS_BOOKING,
      );
    });

    await check('SQL Server restore transaction rolls back completely when persistence fails', async () => {
      let rolledBack = false;
      const sqlState = {
        entries: [],
        copy: [],
        visualCopy: [
          { Key: 'global/site:perspectives-merged-v1', Value: '1' },
          { Key: 'global/site:client-revisions-v1', Value: '1' },
          {
            Key: 'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2',
            Value: 'SQL Preserved Tours Hero',
          },
          {
            Key: 'private-gallery-tours/private-gallery-tours-3/app/private-gallery-tours/page:9',
            Value: 'SQL Visible Booking Edit',
          },
        ],
        images: [{ Key: 'private-gallery-tours/private-gallery-tours-3/photo', Url: IMG_TOURS_BOOKING }],
        gallery: [],
        removed: [],
        restored: [],
        layouts: [
          { Page: 'private-gallery-tours', BlockId: 'private-gallery-tours-1', Type: 'private-gallery-tours-1', Hidden: true },
          { Page: 'private-gallery-tours', BlockId: 'private-gallery-tours-3', Type: 'private-gallery-tours-3', Hidden: false },
        ],
        art: [],
      };
      const beforeSnapshot = JSON.stringify(sqlState);
      class MockTx {
        async begin() {}
        async commit() {
          throw new Error('should not commit after statement failure');
        }
        async rollback() {
          rolledBack = true;
        }
      }
      class MockReq {
        input() {
          return this;
        }
        async query(q) {
          if (q.includes('sp_getapplock')) return {};
          if (q.includes('SELECT Id, Kind, Name')) {
            return {
              recordsets: [
                sqlState.entries,
                sqlState.copy,
                sqlState.visualCopy,
                sqlState.images,
                sqlState.gallery,
                sqlState.removed,
                sqlState.restored,
                sqlState.layouts,
                sqlState.art,
              ],
            };
          }
          if (q.includes('SELECT FileName FROM')) {
            return { recordset: [{ FileName: '33333333-3333-4333-8333-333333333333.webp' }] };
          }
          if (q.includes('DELETE FROM dbo.VisualText')) {
            throw new Error('synthetic SQL persistence failure mid-transaction');
          }
          return {};
        }
      }
      const fakeMssql = {
        Transaction: MockTx,
        Request: MockReq,
        NVarChar: String,
        VarChar: String,
        VarBinary: String,
        DateTime2: String,
        UniqueIdentifier: 'UniqueIdentifier',
        Bit: 'Bit',
        Int: 'Int',
        Date: 'Date',
        MAX: 'MAX',
      };
      const prevLoad = Module._load;
      Module._load = function (id, ...args) {
        if (id === 'mssql') return fakeMssql;
        if (id === './db/pool') return { schemaName: () => 'dbo', getPool: async () => ({ request: () => new MockReq() }) };
        return prevLoad.call(this, id, ...args);
      };
      const sqlStorePath = require.resolve('../lib/store-sql.ts');
      delete require.cache[sqlStorePath];
      try {
        const sqlStore = require(sqlStorePath);
        await assert.rejects(
          sqlStore.change((draft) => {
            restorePageSafely(draft, 'private-gallery-tours');
          }),
          /synthetic SQL persistence failure/,
        );
        assert.equal(rolledBack, true);
        assert.equal(JSON.stringify(sqlState), beforeSnapshot);
      } finally {
        Module._load = prevLoad;
        delete require.cache[sqlStorePath];
      }
    });

    await check(
      'Restoring an already-default page never creates an empty snapshot and never overwrites a useful backup',
      async () => {
        // Set up contact as already-restored default with zero customizations and no backup.
        await store.change((s) => {
          delete s.layouts.contact;
          s.restoredPages.contact = true;
          delete s.visualCopy[restoreBackupKey('contact')];
          for (const k of Object.keys(s.visualCopy)) {
            if (k.startsWith('contact/')) delete s.visualCopy[k];
          }
        });
        const res = await visual.POST(req({ action: 'restore-page', page: 'contact' }));
        assert.equal(res.status, 200);
        const after = await store.read();
        // Must NOT create an empty backup snapshot!
        assert.equal(after.visualCopy[restoreBackupKey('contact')], undefined);

        // Stale empty backup snapshot cannot be applied via undo-restore-page and is hidden from publicVisualData.
        await store.change((s) => {
          s.visualCopy[restoreBackupKey('contact')] = JSON.stringify({
            version: 1,
            page: 'contact',
            savedAt: '2026-12-31T12:15:59.512Z',
            hadLayout: false,
            layout: null,
            restoredBefore: true,
            visualCopy: {},
            visualImages: {},
            galleryPhotos: {},
            removedPhotos: {},
          });
        });
        const pub = publicVisualData(await store.read());
        assert.equal(pub.visualCopy[restoreBackupKey('contact')], undefined);
        const undoEmpty = await visual.POST(req({ action: 'undo-restore-page', page: 'contact' }));
        assert.equal(undoEmpty.status, 400);
      },
    );

    await check(
      'Undo restore requires explicit confirmOverwrite=true when newer saved edits exist on the page',
      async () => {
        // Make a visible edit on services, restore it (creating a useful backup), then make a NEWER edit.
        await visual.POST(
          req({
            action: 'text',
            key: 'services/services-1/hero.02.title',
            value: 'Pre-restore Services Title',
          }),
        );
        const restoreRes = await visual.POST(req({ action: 'restore-page', page: 'services' }));
        assert.equal(restoreRes.status, 200);
        const backupBefore = (await store.read()).visualCopy[restoreBackupKey('services')];
        assert.ok(backupBefore);

        // Save newer content after restore.
        const newerEditRes = await visual.POST(
          req({
            action: 'text',
            key: 'services/services-1/hero.02.title',
            value: 'Newer Post-Restore Edit',
          }),
        );
        assert.equal(newerEditRes.status, 200);

        // Unconfirmed undo-restore-page MUST return 409 Conflict with requiresConfirmation: true
        // and preserve both the newer edit and the backup snapshot!
        const blockedUndo = await visual.POST(
          req({ action: 'undo-restore-page', page: 'services' }),
        );
        assert.equal(blockedUndo.status, 409);
        const blockedBody = await blockedUndo.json();
        assert.equal(blockedBody.requiresConfirmation, true);
        const midState = await store.read();
        assert.equal(
          midState.visualCopy['services/services-1/hero.02.title'],
          'Newer Post-Restore Edit',
        );
        assert.equal(midState.visualCopy[restoreBackupKey('services')], backupBefore);

        // Confirmed undo-restore-page (confirmOverwrite: true) succeeds and recovers pre-restore text!
        const confirmedUndo = await visual.POST(
          req({ action: 'undo-restore-page', page: 'services', confirmOverwrite: true }),
        );
        assert.equal(confirmedUndo.status, 200);
        const finalState = await store.read();
        assert.equal(
          finalState.visualCopy['services/services-1/hero.02.title'],
          'Pre-restore Services Title',
        );
        assert.equal(finalState.visualCopy[restoreBackupKey('services')], undefined);
      },
    );

    console.log(`${count} restore safety regression checks passed`);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
