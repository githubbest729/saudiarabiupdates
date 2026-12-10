/* Saudi Daily Brief service worker (classic script).
 *
 * Strategies
 *   - App shell: precached on install (resilient: only "critical" URLs can fail the install).
 *   - <scope>/data/*.json and <scope>/config/*.json: stale-while-revalidate; clients are
 *     notified when the news file changes. A request with cache:"reload" (manual refresh)
 *     goes network-first.
 *   - Icons, images, fonts, wasm: cache-first.
 *   - Other same-origin scripts/styles/pages: stale-while-revalidate.
 *   - Navigations: network-first, then cached page, then cached shell, then offline.html.
 *   - <scope>/api/*: network only. Cross-origin and non-GET requests are never touched.
 *
 * Updates: a new worker waits; the page shows a toast and sends {type:'SKIP_WAITING'}.
 * BUILD_ID is replaced at build time with a hash of the app shell (scripts/build.mjs), so
 * data-only deployments do NOT trigger an update prompt.
 */

const SCOPE_URL = new URL(self.registration?.scope || './', self.location.href);
const SCOPE_PATH = SCOPE_URL.pathname.endsWith('/') ? SCOPE_URL.pathname : `${SCOPE_URL.pathname}/`;

function resolveUrl(rel) {
  const clean = String(rel || '').replace(/^\/+/, '');
  return new URL(clean, SCOPE_URL).href;
}

function resolvePath(rel) {
  const clean = String(rel || '').replace(/^\/+/, '');
  return `${SCOPE_PATH}${clean}`;
}

importScripts(resolveUrl('cache-polyfill.js'));

const BUILD_ID = '__BUILD_ID__';
const SHELL_CACHE = 'ksa-shell-' + BUILD_ID;
const RUNTIME_CACHE = 'ksa-runtime';
const DATA_CACHE = 'ksa-data';
const STATIC_CACHE = 'ksa-static';
const KNOWN_CACHES = [SHELL_CACHE, RUNTIME_CACHE, DATA_CACHE, STATIC_CACHE];

const CRITICAL_REL = ['', 'offline.html'];

const PRECACHE_REL = [
  'index.html',
  '404.html',
  'privacy.html',
  'terms.html',
  'css/styles.css',
  'js/theme-init.js',
  'js/pages/offline.js',
  'js/main.js',
  'js/config.js',
  'js/components/news-card.js',
  'js/components/filter-bar.js',
  'js/components/install-prompt.js',
  'js/components/share-modal.js',
  'js/components/theme-toggle.js',
  'js/utils/date-ksa.js',
  'js/utils/sanitizer.js',
  'js/utils/storage.js',
  'js/utils/saudi-filter.js',
  'js/utils/i18n.js',
  'js/utils/data-engine.js',
  'js/utils/engine-client.js',
  'js/workers/data-worker.js',
  'wasm/loader.js',
  'wasm/fnv1a.wasm',
  'cache-polyfill.js',
  'sw-register.js',
  'manifest.webmanifest',
  'config/config.json',
  'data/feature-flags.json',
  'data/daily-news.json',
  'favicon-32x32.png',
  'apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'assets/placeholders/national.svg',
  'assets/placeholders/vision-2030.svg',
  'assets/placeholders/economy.svg',
  'assets/placeholders/tech.svg',
  'assets/placeholders/culture.svg',
  'assets/placeholders/sports.svg'
];

const NEWS_DATA_PATH = resolvePath('data/daily-news.json');
const OFFLINE_PAGE_URL = resolveUrl('offline.html');
const SHELL_INDEX_URL = resolveUrl('');
const DATA_OR_CONFIG_JSON_RE = new RegExp(`^${SCOPE_PATH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(data|config)/.+\\.json$`);
const API_PREFIX = resolvePath('api/');
const WELL_KNOWN_PREFIX = resolvePath('.well-known/');

/* ---------- Install / activate ---------- */

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shellCache = await caches.open(SHELL_CACHE);
      await Promise.all(
        CRITICAL_REL.map((rel) => shellCache.add(new Request(resolveUrl(rel), { cache: 'reload' })))
      );
      await Promise.allSettled(
        PRECACHE_REL.map((rel) => shellCache.add(new Request(resolveUrl(rel), { cache: 'reload' })))
      );

      // Seed the data cache so the very first offline visit has content.
      const dataCache = await caches.open(DATA_CACHE);
      const seeded = await shellCache.match(resolveUrl('data/daily-news.json'));
      if (seeded) await dataCache.put(NEWS_DATA_PATH, seeded.clone());
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => n.startsWith('ksa-') && !KNOWN_CACHES.includes(n))
          .map((n) => caches.delete(n))
      );
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch (e) {
          /* optional */
        }
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') self.skipWaiting();
  if (type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: BUILD_ID });
  }
});

/* ---------- Fetch routing ---------- */

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE_PATH)) return;
  if (url.pathname.startsWith(API_PREFIX)) return; // proxy responses must always be live
  if (url.pathname.startsWith(WELL_KNOWN_PREFIX)) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
    return;
  }

  if (DATA_OR_CONFIG_JSON_RE.test(url.pathname)) {
    event.respondWith(handleData(event, request, url));
    return;
  }

  if (/\.(?:png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|wasm)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  event.respondWith(staleWhileRevalidate(event, request, RUNTIME_CACHE));
});

/* ---------- Strategies ---------- */

async function handleNavigation(event) {
  const request = event.request;
  try {
    const preload = event.preloadResponse ? await event.preloadResponse : null;
    const response = preload || (await fetch(request));
    if (response && response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(RUNTIME_CACHE).then((c) => c.put(request, copy)));
    }
    return response;
  } catch (err) {
    const cached = (await caches.match(request, { ignoreSearch: true })) || null;
    if (cached) return cached;

    const url = new URL(request.url);
    const indexPath = resolvePath('index.html');
    if (url.pathname === SCOPE_PATH || url.pathname === indexPath) {
      const shell = (await caches.match(SHELL_INDEX_URL)) || (await caches.match(resolveUrl('index.html')));
      if (shell) return shell;
    }

    return (await caches.match(OFFLINE_PAGE_URL)) || Response.error();
  }
}

async function handleData(event, request, url) {
  const cacheName = url.pathname.includes('/data/') ? DATA_CACHE : RUNTIME_CACHE;
  const cache = await caches.open(cacheName);
  const key = url.pathname; // ignore query strings so cache-busting params do not fragment the cache

  const fromNetwork = async () => {
    const response = await fetch(request);
    if (response && response.ok) {
      const previous = await cache.match(key);
      const fresh = response.clone();
      let changed = true;
      if (previous && key === NEWS_DATA_PATH) {
        try {
          changed = (await previous.clone().text()) !== (await response.clone().text());
        } catch (e) {
          changed = true;
        }
      }
      await cache.put(key, fresh);
      if (changed && previous) {
        notifyClients({ type: 'DATA_UPDATED', url: key });
      }
    }
    return response;
  };

  // Manual refresh (cache: "reload") must hit the network first.
  if (request.cache === 'reload' || request.cache === 'no-store' || request.cache === 'no-cache') {
    try {
      return await fromNetwork();
    } catch (err) {
      const cached = await cache.match(key);
      if (cached) return cached;
      throw err;
    }
  }

  const cached = await cache.match(key);
  const refresh = fromNetwork().catch(() => null);
  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }

  const network = await refresh;
  return (
    network ||
    new Response(JSON.stringify({ error: 'offline' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' }
    })
  );
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  } catch (err) {
    const shellHit = await caches.match(request);
    if (shellHit) return shellHit;
    return Response.error();
  }
}

async function staleWhileRevalidate(event, request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  return (await network) || Response.error();
}

async function notifyClients(message) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) client.postMessage(message);
}
