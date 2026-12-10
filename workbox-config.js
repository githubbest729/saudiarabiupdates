/**
 * Optional Workbox pipeline (`npm run sw:build`).
 *
 * The app ships with a hand-written worker (service-worker.js) that needs no build step.
 * This config generates an alternative Workbox worker from the built site in dist/ and
 * writes it to dist/workbox-sw.js. It never overwrites service-worker.js.
 * To use it, change the path in sw-register.js to '/workbox-sw.js'.
 *
 * Run order: npm run build && npm run sw:build
 */
module.exports = {
  globDirectory: 'dist/',
  globPatterns: ['**/*.{html,js,css,json,webmanifest,png,ico,svg,wasm,woff2,xml}'],
  globIgnores: [
    '**/*.map',
    'service-worker.js',
    'sw.js',
    'workbox-*.js',
    'data/daily-news.json', // runtime-cached below so it can update without a new worker
    '.well-known/**',
    '404.html'
  ],
  swDest: 'dist/workbox-sw.js',
  sourcemap: false,
  cleanupOutdatedCaches: true,
  clientsClaim: true,
  skipWaiting: false, // keep the "new version available" toast flow
  navigateFallback: '/index.html',
  navigateFallbackDenylist: [/^\/api\//, /^\/\.well-known\//, /\.[a-z0-9]+$/i],
  maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
  runtimeCaching: [
    {
      urlPattern: ({ url }) => url.pathname === '/data/daily-news.json',
      handler: 'StaleWhileRevalidate',
      options: { cacheName: 'ksa-data', expiration: { maxEntries: 4, maxAgeSeconds: 7 * 24 * 3600 } }
    },
    {
      urlPattern: ({ url }) => /^\/(config|data)\/.+\.json$/.test(url.pathname),
      handler: 'StaleWhileRevalidate',
      options: { cacheName: 'ksa-runtime' }
    },
    {
      urlPattern: ({ request }) => request.destination === 'image' || request.destination === 'font',
      handler: 'CacheFirst',
      options: { cacheName: 'ksa-static', expiration: { maxEntries: 80, maxAgeSeconds: 30 * 24 * 3600 } }
    },
    {
      urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
      handler: 'NetworkOnly'
    }
  ]
};
