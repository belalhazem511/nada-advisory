const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    f,
  );
const { mergePerspectives } = require('../lib/merge-perspectives.ts');
const empty = () => ({ entries: [], copy: {}, media: {} });
const first = mergePerspectives(empty());
assert.deepEqual(JSON.parse(first.visualCopy['global/order:navigation']), [
  '/',
  '/services',
  '/private-gallery-tours',
  '/about',
  '/contact',
]);
assert.equal(first.layouts.home.filter((b) => b.type.startsWith('art-perspectives')).length, 4);
assert.equal(first.layouts.home.find((b) => b.type === 'art-perspectives-4').hidden, true);
assert.equal(first.visualCopy['home/home-7/app.page.extra.17'], 'Experience art at');
const custom = mergePerspectives({
  ...empty(),
  layouts: {
    home: [
      { id: 'home-1', type: 'home-1', hidden: false },
      { id: 'custom', type: 'home-3', hidden: false },
    ],
    'art-perspectives': [{ id: 'custom', type: 'art-perspectives-3', hidden: false }],
  },
  visualCopy: {
    'art-perspectives/custom/title': 'Owner title',
    'art-perspectives/custom/order:gallery': '["/api/art/1"]',
  },
  visualImages: { 'art-perspectives/custom/image': '/api/visual-media/photo.webp' },
  galleryPhotos: { 'art-perspectives/custom/gallery-photos': ['/api/visual-media/photo.webp'] },
  removedPhotos: { 'art-perspectives/custom/gallery-photos': ['/api/art/2'] },
});
const moved = custom.layouts.home.find((b) => b.type === 'art-perspectives-3');
assert.notEqual(moved.id, 'custom');
assert.equal(custom.visualCopy[`home/${moved.id}/title`], 'Owner title');
assert.equal(custom.visualImages[`home/${moved.id}/image`], '/api/visual-media/photo.webp');
assert.deepEqual(custom.galleryPhotos[`home/${moved.id}/gallery-photos`], [
  '/api/visual-media/photo.webp',
]);
assert.deepEqual(custom.removedPhotos[`home/${moved.id}/gallery-photos`], ['/api/art/2']);
assert.ok(custom.layouts.home.some((b) => b.type === 'home-6'));
assert.ok(custom.layouts.home.some((b) => b.type === 'home-7'));
custom.layouts.home = custom.layouts.home.filter((b) => b.id !== moved.id);
custom.visualCopy['global/order:navigation'] = '["/about","/"]';
const snapshot = JSON.stringify(custom);
assert.equal(JSON.stringify(mergePerspectives(custom)), snapshot);
console.log(
  'PASS default merge, custom layout and scoped content migration, ID collision, navigation, idempotency, missing home sections',
);
