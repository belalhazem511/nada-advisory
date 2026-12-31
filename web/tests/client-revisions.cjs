const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nada-client-rev-'));
process.env.STORE_DRIVER = 'json';
process.env.NADA_DATA_DIR = root;
process.env.MEDIA_ROOT = path.join(root, 'media');
process.env.ADMIN_PASSWORD = 'Test-only-password-123';
process.env.ADMIN_SESSION_SECRET = 'test-only-secret-not-for-production-123456';
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-key';
process.env.CLOUDINARY_SECRET = 'test-secret';
process.env.CLOUDINARY_FOLDER = 'nada-advisory';

let cookie = '';
const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === 'next/headers') {
    return { cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) };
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

const { applyClientRevisions } = require('../lib/client-revisions.ts');
const { mergePerspectives } = require('../lib/merge-perspectives.ts');
const {
  validateTextStyle,
  removableText,
  textStyleKey,
  readTextStyle,
} = require('../src/shared/utils/text-style.ts');
const {
  isStructuralSection,
  isCopyCompatible,
  effectiveLayout,
} = require('../src/shared/utils/section-copy.ts');
const { publicVisualData } = require('../lib/store-common.ts');
const admin = require('../src/app/api/admin/route.ts');
const visual = require('../src/app/api/visual/route.ts');

const req = (body, origin = 'http://localhost:3000') =>
  new Request('http://localhost:3000/api/visual', {
    method: 'POST',
    headers: { origin, host: 'localhost:3000', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

let count = 0;
const check = async (name, fn) => {
  await fn();
  count += 1;
  console.log(`PASS ${name}`);
};

(async () => {
  try {
    await check('applyClientRevisions migrates custom Home + hides non-booking Tours safely', async () => {
      const legacyImg = 'https://res.cloudinary.com/test/image/upload/v1/nada-advisory/11111111-1111-4111-8111-111111111111.webp';
      const store = mergePerspectives({
        entries: [],
        copy: {
          'app/private-gallery-tours/page:9': 'CUSTOM VISIT',
          'app/private-gallery-tours/page:1': 'Preserved tour hero eyebrow',
        },
        media: { 1: legacyImg },
        layouts: {
          home: [
            { id: 'home-1', type: 'home-1', hidden: false },
            { id: 'home-7', type: 'home-7', hidden: false },
            { id: 'home-8', type: 'home-8', hidden: false },
          ],
          'private-gallery-tours': [
            { id: 'private-gallery-tours-1', type: 'private-gallery-tours-1', hidden: false },
            { id: 'private-gallery-tours-2', type: 'private-gallery-tours-2', hidden: false },
            { id: 'tours-book-custom', type: 'private-gallery-tours-3', hidden: false },
            { id: 'private-gallery-tours-4', type: 'private-gallery-tours-4', hidden: false },
            { id: 'private-gallery-tours-5', type: 'private-gallery-tours-5', hidden: false },
          ],
        },
        visualCopy: {
          'global/site:perspectives-merged-v1': '1',
          'private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2': 'Preserved removed hero line',
          'private-gallery-tours/tours-book-custom/app.private-gallery-tours.page.extra.5': 'Custom Plan ',
        },
        visualImages: {
          'private-gallery-tours/private-gallery-tours-1/app.private-gallery-tours.page.image.1': legacyImg,
          'private-gallery-tours/tours-book-custom/app.private-gallery-tours.page.image.7': legacyImg,
        },
      });
      const migrated = applyClientRevisions(store);
      assert.equal(migrated.visualCopy['global/site:client-revisions-v1'], '1');
      assert.deepEqual(
        migrated.layouts.home.map((b) => b.type),
        ['home-1', 'home-7', 'private-gallery-tours-3', 'home-8'],
      );
      const homeBooking = migrated.layouts.home.find((b) => b.type === 'private-gallery-tours-3');
      assert.ok(homeBooking && homeBooking.id !== 'tours-book-custom');
      assert.equal(
        migrated.visualCopy[`home/${homeBooking.id}/app.private-gallery-tours.page.extra.5`],
        'Custom Plan ',
      );
      assert.equal(
        migrated.visualCopy[`home/${homeBooking.id}/app/private-gallery-tours/page:9`],
        'CUSTOM VISIT',
      );
      assert.equal(
        migrated.visualImages[`home/${homeBooking.id}/app.private-gallery-tours.page.image.7`],
        legacyImg,
      );
      assert.deepEqual(
        migrated.layouts['private-gallery-tours'].map((b) => [b.type, b.hidden]),
        [
          ['private-gallery-tours-1', true],
          ['private-gallery-tours-2', true],
          ['private-gallery-tours-3', false],
          ['private-gallery-tours-4', true],
          ['private-gallery-tours-5', true],
        ],
      );
      // Preserved hidden tours CMS records in store, excluded from public payload.
      assert.equal(
        migrated.visualCopy['private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2'],
        'Preserved removed hero line',
      );
      assert.equal(
        migrated.visualImages['private-gallery-tours/private-gallery-tours-1/app.private-gallery-tours.page.image.1'],
        legacyImg,
      );
      const pub = publicVisualData(migrated);
      assert.equal(
        pub.visualCopy['private-gallery-tours/private-gallery-tours-1/app/private-gallery-tours/page:2'],
        undefined,
      );
      assert.equal(
        pub.visualCopy[`home/${homeBooking.id}/app.private-gallery-tours.page.extra.5`],
        'Custom Plan ',
      );
      // Idempotent and respects later owner layout adjustments.
      migrated.layouts.home = migrated.layouts.home.filter((b) => b.id !== homeBooking.id);
      migrated.layouts['private-gallery-tours'][0].hidden = false;
      const snapshot = JSON.stringify(migrated);
      assert.equal(JSON.stringify(applyClientRevisions(migrated)), snapshot);
    });

    await check('validateTextStyle and removableText enforce strict limits and structural protection', async () => {
      assert.deepEqual(
        validateTextStyle({ fontSize: 36, bold: true, italic: false, align: 'center', hidden: false }),
        { fontSize: 36, bold: true, italic: false, align: 'center', hidden: false },
      );
      for (const bad of [
        null,
        [],
        { fontSize: 9 },
        { fontSize: 161 },
        { fontSize: '24px' },
        { fontSize: Number.NaN },
        { align: 'justify' },
        { bold: 'yes' },
        { color: 'red' },
        JSON.parse('{"__proto__":{"polluted":true}}'),
      ]) {
        assert.throws(() => validateTextStyle(bad), /Invalid text format/);
      }
      assert.equal(readTextStyle('{"color":"red"}').hidden, undefined);
      assert.equal(removableText('home/home-8/app/page:28'), true);
      assert.equal(removableText('about/about-1/hero.01.title'), true);
      assert.equal(removableText('services/services-3/service.0.body'), true);
      assert.equal(removableText('global/nav./about'), false);
      assert.equal(removableText('global/components.site.extra.1'), false);
      assert.equal(removableText('home/home-booking/form.name'), false);
      assert.equal(removableText('home/home-booking/form.consent'), false);
      assert.equal(removableText('home/home-8/reviews.card.kicker'), false);
      assert.equal(removableText('home/home-1/app/page:5'), false);
      assert.equal(removableText('home/home-8/app.reviews.leave.v2'), false);
      assert.equal(removableText('home/home-5/service.0.title'), false);
      assert.equal(removableText('home/home-1/style:app/page:1'), false);
    });

    await check('section-copy enforces structural blocks and destination compatibility', async () => {
      for (const structural of ['home-1', 'about-1', 'services-1', 'services-2', 'private-gallery-tours-1', 'contact-1']) {
        assert.equal(isStructuralSection(structural), true);
        assert.equal(isCopyCompatible(structural, 'home'), false);
      }
      assert.equal(isCopyCompatible('about-3', 'home'), true);
      assert.equal(isCopyCompatible('home-2', 'contact'), false);
      assert.equal(isCopyCompatible('services-4', 'contact'), false);
      assert.equal(isCopyCompatible('art-perspectives-4', 'private-gallery-tours'), false);
    });

    // Authenticate for route tests.
    const loginRes = await admin.POST(req({ action: 'login', password: process.env.ADMIN_PASSWORD }));
    assert.equal(loginRes.status, 200);
    cookie = loginRes.cookies.get('nada_admin').value;

    await check('API rejects unauthenticated and cross-origin formatting or copy', async () => {
      const savedCookie = cookie;
      cookie = '';
      assert.equal(
        (await visual.POST(req({ action: 'copy-section', page: 'about', id: 'about-3', destination: 'home' }))).status,
        403,
      );
      cookie = savedCookie;
      assert.equal(
        (
          await visual.POST(
            req({ action: 'text', key: 'home/home-8/app/page:28', value: 'x', format: { bold: true } }, 'https://evil.example'),
          )
        ).status,
        403,
      );
    });

    await check('API persists text formatting, reset, hiding, restoration, and protects structural keys', async () => {
      const key = 'home/home-8/app/page:28';
      let res = await visual.POST(
        req({
          action: 'text',
          key,
          value: 'Client voices',
          format: { fontSize: 24, bold: true, italic: true, align: 'center' },
        }),
      );
      assert.equal(res.status, 200);
      let body = await res.json();
      assert.equal(body.visualCopy[key], 'Client voices');
      assert.deepEqual(JSON.parse(body.visualCopy[textStyleKey(key)]), {
        fontSize: 24,
        bold: true,
        italic: true,
        align: 'center',
      });

      // Reset removes the empty style entry cleanly.
      res = await visual.POST(req({ action: 'text', key, value: 'Client voices', format: {} }));
      assert.equal(res.status, 200);
      body = await res.json();
      assert.equal(body.visualCopy[textStyleKey(key)], undefined);

      // Hide and restore content textbox while retaining value.
      res = await visual.POST(
        req({ action: 'text', key, value: 'Client voices', format: { hidden: true } }),
      );
      assert.equal(res.status, 200);
      body = await res.json();
      assert.equal(JSON.parse(body.visualCopy[textStyleKey(key)]).hidden, true);
      assert.equal(body.visualCopy[key], 'Client voices');

      res = await visual.POST(
        req({ action: 'text', key, value: 'Client voices', format: {} }),
      );
      assert.equal(res.status, 200);
      assert.equal((await res.json()).visualCopy[textStyleKey(key)], undefined);

      // Reject structural hiding and invalid style payloads.
      assert.equal(
        (
          await visual.POST(
            req({
              action: 'text',
              key: 'home/home-booking/form.name',
              value: 'Name',
              format: { hidden: true },
            }),
          )
        ).status,
        400,
      );
      assert.equal(
        (
          await visual.POST(
            req({ action: 'text', key, value: 'x', format: { fontSize: 999 } }),
          )
        ).status,
        400,
      );
    });

    await check('API copies compatible section cleanly, preserves independence, and rolls back invalid copies', async () => {
      // Seed custom text, formatting, order, and gallery data on about-3 and home-2.
      await visual.POST(
        req({
          action: 'text',
          key: 'about/about-3/app/about/page:6',
          value: 'Original About Heading',
          format: { fontSize: 52, bold: true },
        }),
      );
      await visual.POST(
        req({
          action: 'order',
          key: 'about/about-3/order:story-1',
          items: ['1', '0', '2'],
        }),
      );

      // Reject structural and incompatible copies without mutating layouts.
      assert.equal(
        (await visual.POST(req({ action: 'copy-section', page: 'home', id: 'home-1', destination: 'about' }))).status,
        400,
      );
      assert.equal(
        (await visual.POST(req({ action: 'copy-section', page: 'home', id: 'home-2', destination: 'contact' }))).status,
        400,
      );
      assert.equal(
        (await visual.POST(req({ action: 'copy-section', page: 'about', id: 'about-3', destination: 'home', afterId: 'nonexistent-block' }))).status,
        400,
      );

      const beforeCopy = await (await admin.GET()).json();
      assert.equal(beforeCopy.layouts.home.some((b) => b.type === 'about-3'), false);

      // Perform valid copy of about-3 -> home at 'start'.
      const copyRes = await visual.POST(
        req({
          action: 'copy-section',
          page: 'about',
          id: 'about-3',
          destination: 'home',
          afterId: 'start',
        }),
      );
      assert.equal(copyRes.status, 200);
      const afterCopy = await copyRes.json();
      assert.equal(afterCopy.layouts.home[0].type, 'about-3');
      const copiedId = afterCopy.layouts.home[0].id;
      assert.notEqual(copiedId, 'about-3');
      assert.equal(afterCopy.visualCopy[`home/${copiedId}/app/about/page:6`], 'Original About Heading');
      assert.deepEqual(
        JSON.parse(afterCopy.visualCopy[textStyleKey(`home/${copiedId}/app/about/page:6`)]),
        { fontSize: 52, bold: true },
      );
      assert.equal(
        afterCopy.visualCopy[`home/${copiedId}/order:story-1`],
        '["1","0","2"]',
      );
      // Must NOT pollute with unrelated keys from other pages.
      assert.equal(afterCopy.visualCopy[`home/${copiedId}/app/contact/page:1`], undefined);

      // Edit copied section independently; original stays untouched.
      const editCopyRes = await visual.POST(
        req({
          action: 'text',
          key: `home/${copiedId}/app/about/page:6`,
          value: 'Copied Section Heading',
          format: { fontSize: 38, align: 'right' },
        }),
      );
      assert.equal(editCopyRes.status, 200);
      const finalState = await editCopyRes.json();
      assert.equal(finalState.visualCopy[`home/${copiedId}/app/about/page:6`], 'Copied Section Heading');
      assert.equal(finalState.visualCopy['about/about-3/app/about/page:6'], 'Original About Heading');
      assert.deepEqual(
        JSON.parse(finalState.visualCopy[textStyleKey('about/about-3/app/about/page:6')]),
        { fontSize: 52, bold: true },
      );

      // Verify copied gallery section (home-2 -> about) supports independent gallery mutations.
      const homeBlocks = effectiveLayout(finalState.layouts, 'home');
      const homeGallery = homeBlocks.find((b) => b.type === 'home-2');
      const galCopyRes = await visual.POST(
        req({
          action: 'copy-section',
          page: 'home',
          id: homeGallery.id,
          destination: 'about',
          afterId: 'about-2',
        }),
      );
      assert.equal(galCopyRes.status, 200);
      const afterGalCopy = await galCopyRes.json();
      const copiedGalIdx = afterGalCopy.layouts.about.findIndex((b) => b.type === 'home-2');
      assert.equal(copiedGalIdx, 2);
      const copiedGalId = afterGalCopy.layouts.about[copiedGalIdx].id;
      const removeFromCopyRes = await visual.POST(
        req({
          action: 'remove-gallery-photo',
          key: `about/${copiedGalId}/gallery-photos`,
          src: '/api/art/13',
        }),
      );
      assert.equal(removeFromCopyRes.status, 200);
      const afterRemove = await removeFromCopyRes.json();
      assert.deepEqual(afterRemove.removedPhotos[`about/${copiedGalId}/gallery-photos`], ['/api/art/13']);
      assert.equal(afterRemove.removedPhotos[`home/${homeGallery.id}/gallery-photos`], undefined);
    });

    console.log(`${count} client revision & editor regression checks passed`);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
