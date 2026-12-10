# Saudi Daily Brief

A production-ready Progressive Web App that aggregates **verified, Saudi Arabia-only news** twice a day, works offline, installs on any device, and renders rich link previews in WhatsApp, Messenger, Telegram, iMessage, X, LinkedIn, Slack and Discord.

- **Verified sources only.** Feeds come from a curated list in [`data/sources.json`](data/sources.json). Every story links to the original publisher.
- **Strict Saudi relevance filter.** Keyword and entity allowlist (cities, Vision 2030 projects, ministries, Tadawul, Aramco, Hajj and more, in English and Arabic) applied in the daily fetch *and* again in a Web Worker in the browser.
- **No CORS problems.** A GitHub Action fetches the RSS/Atom feeds server-side at 06:00 and 18:00 Riyadh time, writes `data/daily-news.json` and redeploys. An optional serverless proxy supports live refresh.
- **Offline first.** App shell precached, `daily-news.json` served stale-while-revalidate, saved articles in IndexedDB.
- **Reader UX.** Category filters, instant search, bookmarks, Web Share API (with fallback dialog), pull to refresh, install banner, dark mode, English / Arabic (RTL) toggle.
- **Zero runtime dependencies.** Plain ES modules, no framework, no bundler required.

## Quick start

```bash
npm install
npm run set-domain -- news.example.com   # replaces every [YOUR_DOMAIN] placeholder
npm run generate:assets                   # renders icons, favicons, OG images from assets/svg
npm run dev                               # http://localhost:8080
```

Fetch real stories (needs outbound internet):

```bash
npm run fetch:news                        # writes data/daily-news.json
```

Until you do this the app shows a clearly labelled **sample edition**.

Build and test:

```bash
npm test                                  # 49 unit tests (filter, sanitizer, engine, manifest/OG, wasm...)
npm run build                             # dist/ with minified JS/CSS + source maps (*.map)
npm run dev -- --dist                     # preview the production build
```

## Before you launch (checklist)

1. `npm run set-domain -- your-domain.com`, because link previews need a real absolute HTTPS URL.
2. Edit the app name if you do not want "Saudi Daily Brief" (search `Saudi Daily Brief` / `KSA Daily`, then re-run `npm run generate:assets` after changing the SVGs).
3. Run `npm run fetch:news` once and look at the per-source report. Feeds marked `"feedStatus": "unconfirmed"` in `data/sources.json` are best guesses; fix or disable any that fail. **SPA has no confirmed public RSS URL** and ships disabled; add one if you have it.
4. Replace the placeholders in `.well-known/assetlinks.json` and `apple-app-site-association` (or delete them if you have no store apps), and `[YOUR_GITHUB_USER]` in `package.json`.
5. Fill in real contact addresses in `privacy.html`, `terms.html` and `security.txt`.
6. Deploy (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)), then validate previews with the Facebook Sharing Debugger, the LinkedIn Post Inspector and by sending the URL to yourself on WhatsApp and Telegram (they cache aggressively).

## Project layout

```
index.html, offline.html, 404.html, loading.html, privacy.html, terms.html
manifest.webmanifest (primary) + manifest.json (identical copy), browserconfig.xml
service-worker.js (real worker), sw.js (wrapper), sw-register.js, workbox-config.js, cache-polyfill.js
css/styles.css
js/main.js              entry point (there is no app.js; main.js is the single entry)
js/config.js            loads config/config.json + data/feature-flags.json
js/components/          news-card, filter-bar, install-prompt, share-modal, theme-toggle
js/utils/               date-ksa, sanitizer, storage, saudi-filter, i18n, data-engine, engine-client
js/workers/data-worker.js
wasm/                   fnv1a.wat + fnv1a.wasm + loader.js (hash with JS fallback)
data/                   sources.json, daily-news.json, feature-flags.json
config/                 config.json, analytics-config.json
scripts/                fetch-saudi-news.mjs, generate-assets.js, build.mjs, dev-server.mjs, set-domain.mjs
worker/ api/ netlify/   optional live-refresh proxy for Cloudflare / Vercel / Netlify
assets/svg/             master artwork; PNG/ICO outputs are generated into assets/, icons/, root
.well-known/            security.txt, assetlinks.json, apple-app-site-association
.github/workflows/      daily-news-fetch.yml, deploy.yml
docs/                   ARCHITECTURE.md, DEPLOYMENT.md
tests/                  node:test suites
```

## Optional: live manual refresh

Deploy one of the proxies (`worker/index.js` for Cloudflare, `api/news.mjs` for Vercel, `netlify/functions/news.mjs` for Netlify) and put its URL in `config/config.json` as `proxyEndpoint`. The refresh button and pull-to-refresh then fetch live data; if the proxy is unreachable the app falls back to the cached static edition.

## Content, rights and responsibility

The app shows headlines and short excerpts with clear attribution and a direct link to the publisher. It does not republish full articles or images beyond what feeds provide for preview. Check each publisher's terms for RSS reuse before launching commercially, and honour takedown requests.

"Verified" means a feed comes from the curated list of established outlets, not that every story is accurate.

## License

[MIT](LICENSE). The name, logo and artwork are not licensed for reuse without permission.
