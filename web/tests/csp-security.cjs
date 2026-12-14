const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const sourcePath = path.join(__dirname, '../src/config/csp.ts');
const compiled = ts.transpileModule(fs.readFileSync(sourcePath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = new Module(sourcePath, module);
loaded.filename = sourcePath;
loaded.paths = Module._nodeModulePaths(path.dirname(sourcePath));
loaded._compile(compiled, sourcePath);
const { createNonceCsp, enforcedBaselineCsp } = loaded.exports;

const nonce = 'MDEyMzQ1Njc4OWFiY2RlZg==';
const production = createNonceCsp(nonce, {
  cloudinaryDeliveryOrigins: 'https://cdn.synthetic.invalid,https://bad.invalid/path,http://insecure.invalid,not a url',
});
assert.match(production, new RegExp(`script-src[^;]*'nonce-${nonce}'`));
assert.match(production, /'strict-dynamic'/);
assert.doesNotMatch(production, /script-src[^;]*'unsafe-inline'/);
assert.doesNotMatch(production, /script-src[^;]*'unsafe-eval'/);
assert.match(production, /img-src[^;]*https:\/\/res\.cloudinary\.com/);
assert.match(production, /img-src[^;]*https:\/\/cdn\.synthetic\.invalid/);
assert.doesNotMatch(production, /bad\.invalid|insecure\.invalid/);
assert.match(production, /object-src 'none'/);
assert.match(production, /frame-ancestors 'none'/);
assert.equal(enforcedBaselineCsp.includes('script-src'), false);

const development = createNonceCsp(nonce, { development: true });
assert.match(development, /script-src[^;]*'unsafe-eval'/);
assert.doesNotMatch(development, /script-src[^;]*'unsafe-inline'/);
assert.throws(() => createNonceCsp('invalid nonce'), /Invalid CSP nonce/);

const proxySource = fs.readFileSync(path.join(__dirname, '../src/proxy.ts'), 'utf8');
assert.match(proxySource, /requestHeaders\.set\('x-nonce', nonce\)/);
assert.match(proxySource, /requestHeaders\.set\('Content-Security-Policy', candidateCsp\)/);
assert.match(proxySource, /isDevelopment \? enforcedBaselineCsp : candidateCsp/);
assert.match(proxySource, /if \(isDevelopment\) response\.headers\.set\('Content-Security-Policy-Report-Only', candidateCsp\)/);
assert.match(proxySource, /matcher:/);
assert.match(proxySource, /_next\/static/);

const layout = fs.readFileSync(path.join(__dirname, '../src/app/layout.tsx'), 'utf8');
assert.match(layout, /headers\(\).*get\('x-nonce'\)/s);
assert.match(layout, /<script\s+nonce=\{nonce\}/s);

const nextConfig = fs.readFileSync(path.join(__dirname, '../next.config.ts'), 'utf8');
assert.doesNotMatch(nextConfig, /Content-Security-Policy/);
assert.match(nextConfig, /Cache-Control', value: 'no-store'/);

console.log('CSP policy, nonce propagation, origin allowlist, and private cache-header checks passed');
