/**
 * Storage helpers.
 *  - prefs:     tiny string preferences in localStorage (theme, language, dismissals).
 *  - bookmarks: saved articles in IndexedDB, with localStorage then in-memory fallbacks.
 * Everything is wrapped in try/catch because storage can be blocked (private mode,
 * strict privacy settings, quota errors).
 */

const PREFIX = 'ksa.';
const LS_BOOKMARKS_KEY = 'ksa.bookmarks.v1';
const DB_NAME = 'ksa-daily';
const DB_VERSION = 1;
const STORE = 'bookmarks';

const memory = new Map();

function ls() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export const prefs = {
  get(name, fallback = null) {
    try {
      const store = ls();
      const value = store ? store.getItem(PREFIX + name) : memory.get(name);
      return value == null ? fallback : value;
    } catch {
      return memory.has(name) ? memory.get(name) : fallback;
    }
  },
  set(name, value) {
    const v = String(value);
    try {
      const store = ls();
      if (store) store.setItem(PREFIX + name, v);
      else memory.set(name, v);
    } catch {
      memory.set(name, v);
    }
  },
  remove(name) {
    memory.delete(name);
    try {
      ls()?.removeItem(PREFIX + name);
    } catch {
      /* ignore */
    }
  }
};

/* ---------- IndexedDB helpers ---------- */

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

function idbRequest(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/* ---------- Bookmarks ---------- */

function createBookmarks() {
  const items = new Map();
  const listeners = new Set();
  let backend = 'memory';
  let db = null;
  let ready = null;

  function notify() {
    for (const cb of listeners) {
      try {
        cb(list());
      } catch {
        /* listener errors must not break storage */
      }
    }
  }

  function init() {
    if (ready) return ready;
    ready = (async () => {
      try {
        db = await openDB();
        const all = await idbRequest(db, 'readonly', (s) => s.getAll());
        (all || []).forEach((a) => items.set(a.id, a));
        backend = 'idb';
      } catch {
        try {
          const store = ls();
          const raw = store?.getItem(LS_BOOKMARKS_KEY);
          if (raw) JSON.parse(raw).forEach((a) => items.set(a.id, a));
          backend = store ? 'local' : 'memory';
        } catch {
          backend = 'memory';
        }
      }
    })();
    return ready;
  }

  async function persist(op, value) {
    try {
      if (backend === 'idb') {
        await idbRequest(db, 'readwrite', (s) => (op === 'put' ? s.put(value) : s.delete(value)));
      } else if (backend === 'local') {
        ls().setItem(LS_BOOKMARKS_KEY, JSON.stringify([...items.values()]));
      }
    } catch {
      /* quota or blocked: keep the in-memory copy for this session */
    }
  }

  function list() {
    return [...items.values()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  }

  return {
    init,
    list,
    has: (id) => items.has(id),
    count: () => items.size,
    get backend() {
      return backend;
    },
    async add(article) {
      const record = { ...article, savedAt: Date.now() };
      items.set(record.id, record);
      notify();
      await persist('put', record);
      return true;
    },
    async remove(id) {
      items.delete(id);
      notify();
      await persist('delete', id);
      return false;
    },
    /** Toggle bookmark state. Resolves to true when the article is now saved. */
    async toggle(article) {
      return items.has(article.id) ? this.remove(article.id) : this.add(article);
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    }
  };
}

export const bookmarks = createBookmarks();
