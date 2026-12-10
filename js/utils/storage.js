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
const IDB_OPEN_TIMEOUT_MS = 4000;

// Holds preference values only when localStorage is unavailable or rejects a write.
const memory = new Map();

function ls() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function validKey(name) {
  return typeof name === 'string' && name.length > 0;
}

function safeString(value) {
  if (typeof value === 'symbol') return '';
  try {
    return String(value);
  } catch {
    return '';
  }
}

export const prefs = {
  get(name, fallback = null) {
    if (!validKey(name)) return fallback;
    if (memory.has(name)) return memory.get(name);
    try {
      const store = ls();
      if (!store) return fallback;
      const value = store.getItem(PREFIX + name);
      return value == null ? fallback : value;
    } catch {
      return fallback;
    }
  },
  set(name, value) {
    if (!validKey(name) || value === undefined) return;
    const v = safeString(value);
    try {
      const store = ls();
      if (store) {
        store.setItem(PREFIX + name, v);
        memory.delete(name);
        return;
      }
    } catch {
      /* fall through to in-memory fallback */
    }
    memory.set(name, v);
  },
  remove(name) {
    if (!validKey(name)) return;
    memory.delete(name);
    try {
      ls()?.removeItem(PREFIX + name);
    } catch {
      /* ignore */
    }
  }
};

/* ---------- IndexedDB helpers ---------- */

function openDB({ onClose } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }

    let settled = false;
    const finish = (fn, value) => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      fn(value);
      return true;
    };

    const timer = setTimeout(() => {
      finish(reject, new Error('IndexedDB open timed out'));
    }, IDB_OPEN_TIMEOUT_MS);

    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      finish(reject, err instanceof Error ? err : new Error('IndexedDB open failed'));
      return;
    }

    request.onupgradeneeded = () => {
      try {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE)) {
          database.createObjectStore(STORE, { keyPath: 'id' });
        }
      } catch (err) {
        finish(reject, err instanceof Error ? err : new Error('IndexedDB upgrade failed'));
      }
    };

    request.onsuccess = () => {
      const database = request.result;
      if (settled) {
        try {
          database.close();
        } catch {
          /* ignore */
        }
        return;
      }
      database.onversionchange = () => {
        try {
          database.close();
        } catch {
          /* ignore */
        }
        onClose?.(database);
      };
      database.onclose = () => onClose?.(database);
      finish(resolve, database);
    };

    request.onerror = () => {
      finish(reject, request.error || new Error('IndexedDB error'));
    };

    request.onblocked = () => {
      finish(reject, new Error('IndexedDB blocked'));
    };
  });
}

function idbRequest(db, mode, fn) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error('IndexedDB connection closed'));
      return;
    }
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    } catch (err) {
      reject(err instanceof Error ? err : new Error('IndexedDB transaction error'));
    }
  });
}

/* ---------- Bookmarks ---------- */

function normalizeId(raw) {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed || null;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw);
  }
  return null;
}

function normalizeRecord(article) {
  if (!article || typeof article !== 'object') return null;
  const id = normalizeId(article.id);
  if (!id) return null;

  const savedAt =
    typeof article.savedAt === 'number' && Number.isFinite(article.savedAt)
      ? article.savedAt
      : Date.now();

  try {
    // Strip functions/non-cloneable fields so both IndexedDB and JSON.stringify succeed.
    const clone = JSON.parse(JSON.stringify(article));
    if (!clone || typeof clone !== 'object') return null;
    clone.id = id;
    clone.savedAt = savedAt;
    return clone;
  } catch {
    return {
      id,
      title: typeof article.title === 'string' ? article.title : '',
      summary: typeof article.summary === 'string' ? article.summary : '',
      url: typeof article.url === 'string' ? article.url : '',
      category: typeof article.category === 'string' ? article.category : 'national',
      publishedAt: typeof article.publishedAt === 'string' ? article.publishedAt : '',
      ts: typeof article.ts === 'number' && Number.isFinite(article.ts) ? article.ts : 0,
      source: article.source && typeof article.source === 'object' ? { ...article.source } : { name: '' },
      savedAt
    };
  }
}

function createBookmarks() {
  const items = new Map();
  const listeners = new Set();
  const touchedDuringInit = new Set();

  let backend = 'memory';
  let db = null;
  let ready = null;
  let initialized = false;
  let writeQueue = Promise.resolve();

  function list() {
    return [...items.values()]
      .sort((a, b) => (Number.isFinite(b.savedAt) ? b.savedAt : 0) - (Number.isFinite(a.savedAt) ? a.savedAt : 0))
      .map((item) => ({ ...item }));
  }

  function notify() {
    const snapshot = list();
    for (const cb of listeners) {
      try {
        cb(snapshot);
      } catch {
        /* listener errors must not break storage */
      }
    }
  }

  function handleDbClose(closedDb) {
    if (db === closedDb) db = null;
  }

  function loadFromLocalStorage() {
    const store = ls();
    if (!store) return false;
    try {
      const raw = store.getItem(LS_BOOKMARKS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            const record = normalizeRecord(entry);
            if (record && !touchedDuringInit.has(record.id)) {
              items.set(record.id, record);
            }
          }
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  function saveToLocalStorage() {
    const store = ls();
    if (!store) return false;
    try {
      store.setItem(LS_BOOKMARKS_KEY, JSON.stringify([...items.values()]));
      return true;
    } catch {
      return false;
    }
  }

  function init() {
    if (ready) return ready;
    ready = (async () => {
      try {
        db = await openDB({ onClose: handleDbClose });
        const all = await idbRequest(db, 'readonly', (s) => s.getAll());
        if (Array.isArray(all)) {
          for (const entry of all) {
            const record = normalizeRecord(entry);
            if (record && !touchedDuringInit.has(record.id)) {
              items.set(record.id, record);
            }
          }
        }
        backend = 'idb';
      } catch {
        db = null;
        backend = loadFromLocalStorage() ? 'local' : 'memory';
      } finally {
        initialized = true;
        touchedDuringInit.clear();
      }
    })();
    return ready;
  }

  async function writeToIdb(op, value) {
    if (!db) {
      db = await openDB({ onClose: handleDbClose });
    }
    if (op === 'put') {
      await idbRequest(db, 'readwrite', (s) => s.put(value));
    } else if (op === 'delete') {
      await idbRequest(db, 'readwrite', (s) => s.delete(value));
    } else if (op === 'clear') {
      await idbRequest(db, 'readwrite', (s) => s.clear());
    }
  }

  function persist(op, value) {
    const task = async () => {
      if (!initialized) await init();

      if (backend === 'idb') {
        try {
          await writeToIdb(op, value);
          return;
        } catch {
          // Connection dropped or quota error: retry once on a fresh handle, then fall back.
          db = null;
          try {
            await writeToIdb(op, value);
            return;
          } catch {
            db = null;
            backend = saveToLocalStorage() ? 'local' : 'memory';
            return;
          }
        }
      }

      if (backend === 'local') {
        if (!saveToLocalStorage()) {
          backend = 'memory';
        }
      }
    };

    // Serialize writes so rapid toggle() calls never complete out of order.
    writeQueue = writeQueue.then(task, task);
    return writeQueue;
  }

  return {
    init,
    list,
    has(id) {
      const key = normalizeId(id);
      return key ? items.has(key) : false;
    },
    count: () => items.size,
    get backend() {
      return backend;
    },
    async add(article) {
      const record = normalizeRecord({ ...article, savedAt: Date.now() });
      if (!record) return false;
      if (!initialized) touchedDuringInit.add(record.id);
      items.set(record.id, record);
      notify();
      await persist('put', record);
      return true;
    },
    async remove(id) {
      const key = normalizeId(id);
      if (!key) return false;
      if (!initialized) touchedDuringInit.add(key);
      if (items.delete(key)) notify();
      await persist('delete', key);
      return false;
    },
    async clear() {
      if (!initialized) touchedDuringInit.clear();
      if (items.size) {
        items.clear();
        notify();
      }
      await persist('clear');
    },
    /** Toggle bookmark state. Resolves to true when the article is now saved. */
    async toggle(article) {
      const key = normalizeId(article?.id);
      if (!key) return false;
      return items.has(key) ? this.remove(key) : this.add(article);
    },
    onChange(cb) {
      if (typeof cb !== 'function') return () => {};
      listeners.add(cb);
      return () => listeners.delete(cb);
    }
  };
}

export const bookmarks = createBookmarks();
