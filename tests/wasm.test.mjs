import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { hash32JS, createHasherFromBytes, loadHasher } from '../wasm/loader.js';

const bytes = await readFile(new URL('../wasm/fnv1a.wasm', import.meta.url));

test('JS reference implementation matches published FNV-1a test vectors', () => {
  assert.equal(hash32JS(''), 0x811c9dc5);
  assert.equal(hash32JS('a'), 0xe40c292c);
  assert.equal(hash32JS('foobar'), 0xbf9cf968);
});

test('wasm binary has the wasm magic header and instantiates', async () => {
  assert.deepEqual([...bytes.subarray(0, 4)], [0x00, 0x61, 0x73, 0x6d]);
  const hasher = await createHasherFromBytes(bytes);
  assert.equal(hasher.backend, 'wasm');
});

test('wasm and JS hashes agree for Latin, Arabic and long inputs', async () => {
  const hasher = await createHasherFromBytes(bytes);
  const samples = ['', 'ksa', 'Saudi Daily Brief', 'رؤية 2030', 'https://www.arabnews.com/node/1234567', 'x'.repeat(5000), 'x'.repeat(70000)];
  for (const s of samples) assert.equal(hasher.hash32(s), hash32JS(s), s.slice(0, 20));
});

test('loadHasher falls back to JS when disabled or when the file is missing', async () => {
  assert.equal((await loadHasher({ enabled: false })).backend, 'js');
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    const missing = await loadHasher({ url: new URL('../wasm/does-not-exist.wasm', import.meta.url) });
    assert.equal(missing.backend, 'js');
    assert.equal(missing.hash32('ksa'), hash32JS('ksa'));
  } finally {
    console.warn = originalWarn;
  }
});
