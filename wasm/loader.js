/**
 * WebAssembly loader for the FNV-1a hash module (wasm/fnv1a.wasm).
 *
 * loadHasher() always resolves to an object with the same API:
 *   { backend: 'wasm' | 'js', hash32(string) -> unsigned 32-bit integer }
 * If WebAssembly is unavailable, blocked (e.g. CSP without 'wasm-unsafe-eval'),
 * the file 404s, or a self-check fails, the identical pure-JS implementation is used.
 */

const encoder = new TextEncoder();

/** Pure-JS FNV-1a over the UTF-8 bytes of the input. Reference implementation. */
export function hash32JS(input) {
  const bytes = encoder.encode(String(input ?? ''));
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const JS_HASHER = Object.freeze({ backend: 'js', hash32: hash32JS });

function wrap(exports) {
  const memory = exports.memory;
  return {
    backend: 'wasm',
    hash32(input) {
      const bytes = encoder.encode(String(input ?? ''));
      if (bytes.length > memory.buffer.byteLength) return hash32JS(input);
      new Uint8Array(memory.buffer, 0, bytes.length).set(bytes);
      return exports.fnv1a(0, bytes.length) >>> 0;
    }
  };
}

/** Instantiate from raw bytes (used by tests and by loadHasher). */
export async function createHasherFromBytes(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const hasher = wrap(instance.exports);
  // Self-check against the JS reference so a bad binary can never change IDs silently.
  for (const sample of ['', 'ksa', 'Saudi Daily Brief', 'رؤية 2030']) {
    if (hasher.hash32(sample) !== hash32JS(sample)) throw new Error('wasm hash self-check failed');
  }
  return hasher;
}

/**
 * @param {{url?: string|URL, enabled?: boolean}} [options]
 *   url: absolute or root-relative URL of fnv1a.wasm. Defaults to a sibling of this file
 *        (only valid when this module is not bundled; the app passes '/wasm/fnv1a.wasm').
 */
export async function loadHasher({ url, enabled = true } = {}) {
  if (!enabled || typeof WebAssembly === 'undefined' || typeof fetch === 'undefined') return JS_HASHER;
  try {
    const target = url || new URL('./fnv1a.wasm', import.meta.url);
    const response = await fetch(target);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await createHasherFromBytes(await response.arrayBuffer());
  } catch (err) {
    console.warn('[wasm] falling back to JS hashing:', err && err.message);
    return JS_HASHER;
  }
}
