/**
 * Talks to the data Web Worker. If workers (or module workers) are unavailable, or
 * the worker fails, the same engine runs on the main thread instead.
 */

export function createEngineClient({ workerUrl, wasm = false, wasmUrl } = {}) {
  let worker = null;
  let seq = 0;
  const pending = new Map();
  let ready = null;
  let fallbackPromise = null;

  function getFallback() {
    if (!fallbackPromise) {
      fallbackPromise = Promise.all([
        import('./data-engine.js'),
        import('../../wasm/loader.js')
      ]).then(async ([{ createEngine }, { loadHasher }]) => {
        const hasher = await loadHasher({ url: wasmUrl, enabled: wasm });
        return createEngine({ hash32: hasher.hash32 });
      });
    }
    return fallbackPromise;
  }

  function failWorker(error) {
    worker = null;
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  }

  function startWorker() {
    if (!workerUrl || typeof Worker === 'undefined') return;
    try {
      worker = new Worker(workerUrl, { type: 'module' });
      worker.onmessage = (event) => {
        const { id, ok, result, error } = event.data || {};
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        ok ? entry.resolve(result) : entry.reject(new Error(error || 'Worker error'));
      };
      worker.onerror = (event) => failWorker(new Error(event.message || 'WORKER_DEAD'));
      worker.onmessageerror = () => failWorker(new Error('WORKER_DEAD'));
    } catch {
      worker = null;
    }
  }

  function post(type, payload) {
    return new Promise((resolve, reject) => {
      if (!worker) return reject(new Error('WORKER_DEAD'));
      const id = ++seq;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, type, payload });
    });
  }

  async function call(type, payload) {
    if (worker) {
      try {
        if (!ready) ready = post('init', { wasm, wasmUrl });
        await ready;
        return await post(type, payload);
      } catch (err) {
        if (worker) throw err; // genuine processing error from a healthy worker
        // worker died: fall through to main-thread engine
      }
    }
    const engine = await getFallback();
    switch (type) {
      case 'load':
        return engine.loadText(payload.text, payload.options);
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
    load: (text, options) => call('load', { text, options }),
    index: (set, articles) => call('index', { set, articles }),
    search: (params) => call('search', params),
    get usingWorker() {
      return Boolean(worker);
    }
  };
}
