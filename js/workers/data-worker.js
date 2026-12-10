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
let backend = 'js';
let initialized = false;
let queue = Promise.resolve();

function ensureEngine() {
  if (!engine) engine = createEngine();
  return engine;
}

function reply(id, message) {
  if (id === undefined) return;
  try {
    self.postMessage({ id, ...message });
  } catch (err) {
    try {
      self.postMessage({
        id,
        ok: false,
        error: String((err && err.message) || err || 'Failed to post worker response')
      });
    } catch {
      /* worker channel closed */
    }
  }
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, type } = msg;
  const payload = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};

  try {
    let result;
    switch (type) {
      case 'init': {
        if (!initialized || payload.force) {
          let hash32;
          backend = 'js';
          try {
            const hasher = await loadHasher({
              url: typeof payload.wasmUrl === 'string' ? payload.wasmUrl : undefined,
              enabled: Boolean(payload.wasm)
            });
            if (typeof hasher?.hash32 === 'function') hash32 = hasher.hash32;
            if (typeof hasher?.backend === 'string' && hasher.backend) backend = hasher.backend;
          } catch {
            // Keep the worker alive with the built-in JS hasher if WASM fails to load.
            backend = 'js';
          }
          engine = createEngine({ hash32 });
          initialized = true;
        }
        result = { backend };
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
        throw new Error(`Unknown message type: ${String(type)}`);
    }

    reply(id, { ok: true, result });
  } catch (err) {
    reply(id, { ok: false, error: String((err && err.message) || err || 'Worker error') });
  }
}

// Execute messages strictly in arrival order so async init never races with load/index/search.
self.addEventListener('message', (event) => {
  const msg = event?.data;
  queue = queue.then(() => handleMessage(msg));
});
