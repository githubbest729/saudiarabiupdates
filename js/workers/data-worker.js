/**
 * Data Web Worker (module worker).
 * Offloads JSON parsing, Saudi-relevance filtering, de-duplication and search
 * indexing from the main thread.
 *
 * Messages in:  { id, type: 'init' | 'load' | 'index' | 'search', payload }
 * Messages out: { id, ok: true, result } | { id, ok: false, error }
 */

import { createEngine } from '../utils/data-engine.js';
import { loadHasher } from '../../wasm/loader.js';

let engine = null;

function ensureEngine() {
  if (!engine) engine = createEngine();
  return engine;
}

self.addEventListener('message', async (event) => {
  const { id, type, payload } = event.data || {};
  try {
    let result;
    switch (type) {
      case 'init': {
        const hasher = await loadHasher({ url: payload?.wasmUrl, enabled: Boolean(payload?.wasm) });
        engine = createEngine({ hash32: hasher.hash32 });
        result = { backend: hasher.backend };
        break;
      }
      case 'load':
        result = ensureEngine().loadText(payload.text, payload.options);
        break;
      case 'index':
        ensureEngine().setArticles(payload.set, payload.articles);
        result = true;
        break;
      case 'search':
        result = ensureEngine().search(payload);
        break;
      default:
        throw new Error(`Unknown message type: ${type}`);
    }
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
});
