const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const sourcePath = path.join(__dirname, '..', 'src', 'shared', 'utils', 'smooth-scroll.ts');
const source = fs.readFileSync(sourcePath, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const scheduled = new Map();
const cancelled = [];
const classNames = new Set();
let nextFrame = 0;
let instances = [];
const listeners = new Set();
const preference = {
  matches: true,
  addEventListener: (_type, listener) => listeners.add(listener),
  removeEventListener: (_type, listener) => listeners.delete(listener),
};
global.window = {};
global.document = { documentElement: { classList: {
  add: name => classNames.add(name),
  remove: name => classNames.delete(name),
} } };
global.requestAnimationFrame = callback => {
  const id = ++nextFrame;
  scheduled.set(id, callback);
  return id;
};
global.cancelAnimationFrame = id => {
  cancelled.push(id);
  scheduled.delete(id);
};

class MockLenis {
  constructor(options) { this.options = options; this.destroyed = false; this.frames = []; instances.push(this); }
  raf(time) { this.frames.push(time); }
  destroy() { this.destroyed = true; }
}
const moduleExports = {};
new Function('exports', 'require', compiled)(moduleExports, name => {
  assert.equal(name, 'lenis');
  return { __esModule: true, default: MockLenis };
});

const dispose = moduleExports.startSmoothScroll(preference);
assert.equal(instances.length, 0, 'reduced motion should not start Lenis');
assert.equal(listeners.size, 1, 'preference changes should be observed');

preference.matches = false;
for (const listener of listeners) listener({ matches: false });
assert.equal(instances.length, 1, 'turning reduced motion off should start Lenis');
assert.equal(classNames.has('lenis-active'), true);
assert.deepEqual(instances[0].options, {
  duration: 1.1,
  easing: instances[0].options.easing,
  smoothWheel: true,
  anchors: true,
});
const frameId = [...scheduled.keys()][0];
const firstFrame = scheduled.get(frameId);
scheduled.delete(frameId);
firstFrame(42);
assert.deepEqual(instances[0].frames, [42]);
const activeFrameId = [...scheduled.keys()][0];

preference.matches = true;
for (const listener of listeners) listener({ matches: true });
assert.equal(instances[0].destroyed, true, 'turning reduced motion on should destroy Lenis');
assert.equal(cancelled.at(-1), activeFrameId);
assert.equal(classNames.has('lenis-active'), false);

dispose();
assert.equal(listeners.size, 0, 'dispose should remove the media query listener');
assert.equal(classNames.has('lenis-active'), false);
console.log('Smooth scroll preference lifecycle passed');
