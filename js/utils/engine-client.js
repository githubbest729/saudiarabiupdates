/**
 * Talks to the data Web Worker. If workers (or module workers) are unavailable,
 * stall, or fail, the same engine runs on the main thread with hydrated state.
 */

const DEFAULT_INIT_TIMEOUT_MS = 8000;
const DEFAULT_CALL_TIMEOUT_MS = 15000;

function resolveUrl(raw) {
  if (!raw) return undefined;
  if (raw instanceof URL) return raw.href;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return globalThis.location?.href
      ? new URL(trimmed, globalThis.location.href).href
      : trimmed;
  } catch {
    return trimmed;
  }
}

export function createEngineClient({
  workerUrl,
  wasm = false,
  wasmUrl,
  initTimeoutMs = DEFAULT_INIT_TIMEOUT_MS,
  callTimeoutMs = DEFAULT_CALL_TIMEOUT_MS
} = {}) {
  const resolvedWasmUrl = resolveUrl(wasmUrl);

  let worker = null;
  let seq = 0;
  const pending = new Map();
  const cachedSets = new Map();
  let ready = null;
  let fallbackPromise = null;
  let destroyed = false;

  function failWorker(error) {
    const dead = worker;
    worker = null;
    ready = null;

    if (dead) {
      dead.onmessage = null;
      dead.onerror = null;
      dead.onmessageerror = null;
      try {
        dead.terminate();
      } catch {
        /* ignore */
      }
    }

    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  }

  function getFallback() {
    if (destroyed) {
      return Promise.reject(new Error('Engine client has been destroyed'));
    }
    if (!fallbackPromise) {
      fallbackPromise = Promise.all([
        import('./data-engine.js'),
        import('../../wasm/loader.js')
      ])
        .then(async ([{ createEngine }, { loadHasher }]) => {
          let hash32;
          try {
            const hasher = await loadHasher({ url: resolvedWasmUrl, enabled: Boolean(wasm) });
            hash32 = hasher?.hash32;
          } catch (err) {
            console.warn('[engine-client] WASM hasher unavailable, using JS fallback:', err);
          }

          const engine = createEngine({ hash32 });
          // Rehydrate any sets already loaded before the worker died.
          for (const [name, articles] of cachedSets.entries()) {
            engine.setArticles(name, articles);
          }
          return engine;
        })
        .catch((err) => {
          // Allow future calls to retry if a transient module load fails.
          fallbackPromise = null;
          throw err;
        });
    }
    return fallbackPromise;
  }

  function startWorker() {
    if (destroyed || !workerUrl || typeof Worker === 'undefined') return;
    try {
      worker = new Worker(workerUrl, { type: 'module' });
      worker.onmessage = (event) => {
        const { id, ok, result, error } = event.data || {};
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        clearTimeout(entry.timer);
        if (ok) entry.resolve(result);
        else entry.reject(new Error(error || 'Worker error'));
      };
      worker.onerror = (event) => {
        event?.preventDefault?.();
        failWorker(new Error(event?.message || 'WORKER_DEAD'));
      };
      worker.onmessageerror = () => {
        failWorker(new Error('WORKER_DEAD'));
      };
    } catch {
      worker = null;
    }
  }

  function post(type, payload, timeoutMs = callTimeoutMs) {
    return new Promise((resolve, reject) => {
      if (!worker || destroyed) {
        reject(new Error('WORKER_DEAD'));
        return;
      }

      const id = ++seq;
      const timer =
        Number.isFinite(timeoutMs) && timeoutMs > 0
          ? setTimeout(() => {
              if (!pending.has(id)) return;
              failWorker(new Error(`WORKER_TIMEOUT:${type}`));
            }, timeoutMs)
          : null;

      pending.set(id, { resolve, reject, timer });

      try {
        worker.postMessage({ id, type, payload });
      } catch (err) {
        pending.delete(id);
        clearTimeout(timer);
        // Non-cloneable payload or broken worker channel: fall back safely.
        failWorker(err instanceof Error ? err : new Error('WORKER_POST_FAILED'));
        reject(err);
      }
    });
  }

  async function ensureWorkerReady() {
    if (!ready) {
      ready = post('init', { wasm: Boolean(wasm), wasmUrl: resolvedWasmUrl }, initTimeoutMs).catch((err) => {
        // Any init error means the worker cannot be trusted; force main-thread fallback.
        if (worker) failWorker(err);
        throw err;
      });
    }
    await ready;
  }

  async function call(type, payload) {
    if (destroyed) {
      throw new Error('Engine client has been destroyed');
    }

    if (type === 'index' && typeof payload?.set === 'string' && payload.set) {
      cachedSets.set(payload.set, Array.isArray(payload.articles) ? payload.articles : []);
    }

    if (worker) {
      try {
        await ensureWorkerReady();
        const result = await post(type, payload);
        if (type === 'load' && Array.isArray(result?.articles)) {
          cachedSets.set('feed', result.articles);
        }
        return result;
      } catch (err) {
        if (worker) throw err; // genuine processing error from a healthy worker
        // worker died or timed out: fall through to main-thread engine
      }
    }

    const engine = await getFallback();
    switch (type) {
      case 'load': {
        const result = engine.loadText(payload.text, payload.options);
        if (Array.isArray(result?.articles)) {
          cachedSets.set('feed', result.articles);
        }
        return result;
      }
      case 'index':
        engine.setArticles(payload.set, payload.articles);
        return true;
      case 'search':
        return engine.search(payload);
      default:
        throw new Error(`Unknown engine call: ${type}`);
    }
  }

  startWorker();

  return {
    load: (text, options = {}) => call('load', { text, options }),
    index: (set, articles = []) => call('index', { set, articles }),
    search: (params = {}) => call('search', params),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      failWorker(new Error('Engine client destroyed'));
      cachedSets.clear();
      fallbackPromise = null;
    },
    get usingWorker() {
      return Boolean(worker) && !destroyed;
    }
  };
}
