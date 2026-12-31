const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

process.env.NEXT_PUBLIC_SITE_URL = 'https://seo-test.example';

require.extensions['.ts'] = (module, file) => {
  const source = fs.readFileSync(file, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  module._compile(output, file);
};

const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === '@/config/seo') return require('../src/config/seo.ts');
  if (id === '@/config/env.public') return require('../src/config/env.public.ts');
  if (id === '@/shared/constants/routes') return require('../src/shared/constants/routes.ts');
  return originalLoad.call(this, id, ...args);
};

const { canonicalUrl, pageMetadata } = require('../src/config/seo.ts');
const sitemap = require('../src/app/sitemap.ts').default;
const robots = require('../src/app/robots.ts').default;
const publicRoutes = require('../src/shared/constants/routes.ts').PUBLIC_ROUTES;

const pages = [
  [
    '/',
    'Nada Advisory | Contemporary Art Advisory',
    'Boutique art advisory and curation practice connecting contemporary art with businesses, interior professionals and private collectors in Montreal.',
  ],
  ['/about', 'About', 'Learn about the independent art advisory practice in Montreal.'],
  [
    '/services',
    'Services',
    'Art procurement for businesses, curation for interior projects and private collection advisory.',
  ],
  [
    '/private-gallery-tours',
    'Private Gallery Tours',
    'Discover Montreal’s contemporary art galleries through a private guided tour.',
  ],
  ['/contact', 'Contact', 'Get in touch with Nada Advisory about contemporary art.'],
];

for (const [route, title, description] of pages.slice(1)) {
  const metadata = pageMetadata(route, title, description);
  assert.equal(metadata.title, title);
  assert.equal(metadata.description, description);
  assert.equal(metadata.alternates.canonical, `https://seo-test.example${route}`);
  assert.equal(metadata.openGraph.url, `https://seo-test.example${route}`);
  assert.equal(metadata.openGraph.title, `${title} | Nada Advisory`);
  assert.equal(metadata.openGraph.description, description);
  assert.ok(metadata.openGraph.images.length > 0);
  assert.equal(metadata.twitter.card, 'summary_large_image');
  assert.equal(metadata.twitter.title, `${title} | Nada Advisory`);
  assert.equal(metadata.twitter.description, description);
  assert.ok(metadata.twitter.images.length > 0);
}

assert.equal(canonicalUrl('/'), 'https://seo-test.example/');
assert.deepEqual(publicRoutes, ['/', '/about', '/services', '/private-gallery-tours', '/contact']);
const sitemapEntries = sitemap();
assert.deepEqual(
  sitemapEntries.map(({ url }) => url),
  publicRoutes.map(canonicalUrl),
);
assert.ok(sitemapEntries.every((entry) => !Object.hasOwn(entry, 'lastModified')));
assert.ok(
  !sitemapEntries.some(
    ({ url }) => url.includes('art-perspectives') || url.includes('/admin') || url.includes('/api'),
  ),
);

const robotsRules = robots();
assert.equal(robotsRules.sitemap, 'https://seo-test.example/sitemap.xml');
assert.ok(
  robotsRules.rules.some(
    (rule) => rule.disallow.includes('/admin') && rule.disallow.includes('/api/'),
  ),
);
const rootLayout = fs.readFileSync(path.join(__dirname, '../src/app/layout.tsx'), 'utf8');
assert.match(rootLayout, /default:\s*['"]Nada Advisory \| Contemporary Art Advisory['"]/);
assert.match(rootLayout, /alternates:\s*\{\s*canonical:\s*['"]\/['"]\s*\}/);
assert.match(rootLayout, /title:\s*['"]Nada Advisory \| Contemporary Art Advisory['"]/);
assert.match(rootLayout, /twitter:[\s\S]*?title:\s*['"]Nada Advisory \| Contemporary Art Advisory['"]/);
for (const [route, title] of pages.slice(1)) {
  const page = fs.readFileSync(path.join(__dirname, `../src/app${route}/page.tsx`), 'utf8');
  assert.ok(
    page.includes(`pageMetadata('${route}','${title}',`),
    `missing page metadata for ${route}`,
  );
}
assert.match(
  rootLayout,
  /process\.env\.VERCEL_ENV\s*===\s*['"]preview['"][\s\S]*?\{\s*index:\s*false,\s*follow:\s*false\s*\}/,
);
const adminLayout = fs.readFileSync(path.join(__dirname, '../src/app/admin/layout.tsx'), 'utf8');
assert.match(adminLayout, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
const perspectivesRoute = fs.readFileSync(
  path.join(__dirname, '../src/app/art-perspectives/page.tsx'),
  'utf8',
);
assert.match(perspectivesRoute, /permanentRedirect\('\/#art-perspectives'\)/);

console.log('SEO metadata, sitemap, robots, and redirect assertions passed');
