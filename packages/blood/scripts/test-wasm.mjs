// Runs the platform check in WebAssembly: node test-wasm.mjs <wasm32-unknown file> <wasip1 file>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WASI } from 'node:wasi';
import { createRequire } from 'node:module';
import { createGTImports } from '../host/intl.mjs';

// Resolve the published entry point without making the monorepo root depend on the package.
const { formatIcu } = createRequire(
  new URL('../../icu/package.json', import.meta.url)
)('@generaltranslation/icu/parser');

const [browser, wasip1] = process.argv.slice(2);

function load(file, imports = {}) {
  const gt = createGTImports({
    formatIcu,
    memory: () => instance.exports.memory,
  });
  const module = new WebAssembly.Module(readFileSync(file));
  const instance = new WebAssembly.Instance(module, { ...imports, gt });
  return instance;
}

const { exports } = load(browser);
exports.__wasm_call_ctors?.();
const capacity = 16384;
const buffer = exports.blood_alloc(capacity, 16) >>> 0;
assert(buffer, 'Expected scratch memory');
const length = Number(exports.gt_check(buffer, capacity));
const report = new TextDecoder().decode(
  new Uint8Array(exports.memory.buffer, buffer, Math.min(length, capacity))
);
assert.equal(report, '');
console.log('wasm32-unknown-unknown ✓');

const wasi = new WASI({ version: 'preview1' });
assert.equal(wasi.start(load(wasip1, wasi.getImportObject())) ?? 0, 0);
console.log('wasm32-wasip1 ✓');
