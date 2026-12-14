const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const f = path.join(__dirname, '../src/shared/utils/editor-order.ts');
const result = { exports: {} };
new Function(
  'module',
  'exports',
  ts.transpileModule(fs.readFileSync(f, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
)(result, result.exports);
const { resolveOrder, moveItem, orderAttributes } = result.exports;
assert.deepEqual(resolveOrder(['a', 'b', 'c'], undefined), ['a', 'b', 'c']);
assert.deepEqual(resolveOrder(['a', 'b', 'c'], '["c","a","x","a"]'), ['c', 'a', 'b']);
assert.deepEqual(resolveOrder(['a', 'b'], 'broken'), ['a', 'b']);
assert.deepEqual(resolveOrder(['a', 'b', 'new'], '["b","a"]'), ['b', 'a', 'new']);
assert.deepEqual(moveItem(['/', '/about', '/contact'], '/', '/contact'), [
  '/about',
  '/contact',
  '/',
]);
assert.deepEqual(moveItem(['a', 'b'], 'x', 'b'), ['a', 'b']);
assert.deepEqual(orderAttributes(false, 'global/order:navigation', '/', ['/', '/about']), {});
assert.equal(
  orderAttributes(true, 'global/order:navigation', '/', ['/', '/about'])['data-ve-order-id'],
  '/',
);
console.log('8 editor order assertions passed');
