# Architecture

## Overview

```
GitHub Actions (06:00 and 18:00 AST)
  scripts/fetch-saudi-news.mjs
    RSS/Atom feeds --> parse --> sanitise --> Saudi filter --> categorise --> dedupe
                                      |
                                      v
                            data/daily-news.json  --commit--> deploy workflow --> static host
                                                                                     |
Browser                                                                              v
  index.html --> js/main.js --> fetch /data/daily-news.json  <--- service worker (stale-while-revalidate)
                    |
                    v
          Web Worker (data-worker.js): parse JSON, re-filter, dedupe, index, search
                    |
                    v
          components render cards with textContent only (no innerHTML)

Optional live refresh: browser --> proxy (Worker / Vercel / Netlify) --> same aggregate() pipeline
```

## Why a daily static file instead of fetching feeds in the browser

Most publishers do not send CORS headers on their feeds, so a browser cannot read them. Public CORS proxies are unreliable and add a third party that can tamper with content. Fetching on a schedule from CI is simple, free, cacheable on a CDN, and makes the app work offline from the last good file. The optional proxy covers "refresh now" without changing the architecture, because it runs the exact same code (`scripts/lib/aggregate.mjs`).

## Shared code

`js/utils/*.js` and `wasm/loader.js` are plain ES modules with no DOM access in the filtering and sanitising paths. The same files run in:

| Environment | Used by |
| --- | --- |
| Browser main thread | fallback engine if a module worker is unavailable |
| Web Worker | normal path (`js/workers/data-worker.js`) |
| Node 20+ | daily fetch script, tests, Netlify / Vercel functions |
| Cloudflare Workers | `worker/index.js` (bundled by wrangler) |

`js/package.json` declares `"type": "module"` so Node treats these `.js` files as ESM.

## Relevance filter (`js/utils/saudi-filter.js`)

- Each distinct strong Saudi term (country, cities, giga-projects, institutions, Hajj, Arabic equivalents) scores 3 in the headline, 2 in the summary or tags.
- Trusted Saudi-only outlets add +1; weak regional terms (Gulf, GCC, OPEC) add at most +2 and never qualify alone.
- An article passes when it has at least one strong term and a score of 3 or more. Headline mentions always pass; a body-only mention passes only for a verified Saudi-only source.
- Matching uses boundary-aware regexes on normalised text (NFKC, Arabic diacritics/alef/yaa/taa-marbuta folding, Arabic-Indic digits), so "Taiwan" does not match "tasi" and Arabic prefixes such as "بالرياض" match.
- Categorisation scores category keyword lists and defaults to `national`.
- De-duplication merges identical canonical URLs and headlines with Jaccard similarity of at least 0.6 within 72 hours, keeping the highest-priority outlet and recording the others in `alsoBy`.

## Security model

- Feed content is untrusted. `cleanText` strips tags and active content, decodes entities once, strips again, and removes control and bidi-override characters. Cards are built with `textContent`, never `innerHTML`.
- URLs go through `safeUrl`: only `http(s)`, credentials and tracking parameters removed, images upgraded to HTTPS. External links use `rel="noopener noreferrer"`.
- CSP (`_headers`, `vercel.json`, `firebase.json`): `script-src 'self' 'wasm-unsafe-eval'`, no inline scripts, `frame-ancestors 'none'`, `object-src 'none'`. Inline `style` attributes are allowed only for small static pages.
- Proxy: GET only, CORS limited to `ALLOWED_ORIGIN`, fixed list of upstream feeds (no user-supplied URLs, so no SSRF), 5-minute edge cache.

## Service worker (`service-worker.js`)

| Request | Strategy |
| --- | --- |
| Navigations | network first, then cached page, cached shell, `/offline.html` |
| `/data/*.json`, `/config/*.json` | stale-while-revalidate; `cache: "reload"` (manual refresh) goes network first; clients get a `DATA_UPDATED` message when the news file changed |
| Icons, images, fonts, wasm | cache first |
| Other same-origin assets | stale-while-revalidate |
| `/api/*`, cross-origin, non-GET | not intercepted |

Install precaches the shell; only `/` and `/offline.html` can fail the install (the rest use `allSettled`). `BUILD_ID` is a hash of shell files stamped by `scripts/build.mjs`, so data-only deploys never trigger an update prompt. A new worker waits; `sw-register.js` shows a toast and sends `SKIP_WAITING` on request, then reloads once on `controllerchange`. `workbox-config.js` offers an equivalent Workbox-generated worker (`npm run sw:build`).

## WebAssembly

`wasm/fnv1a.wasm` (105 bytes, source in `fnv1a.wat`) hashes canonical URLs to build stable article ids. `loader.js` verifies the module against a JS reference at start-up and falls back silently if WebAssembly is blocked or the file is missing. The feature flag `wasmSearch` toggles it. It is a template for heavier routines (fuzzy matching, Bloom filters).

## Link previews

`index.html` places every `og:*` and `twitter:*` tag before any other `<meta>`, well inside the first 50 KB, with absolute HTTPS URLs and an explicit 1200x630 PNG under 300 KB (WhatsApp ignores larger images). Crawlers do not run JavaScript, so previews describe the site, not individual stories. `tests/manifest-og.test.mjs` enforces these rules.

## Internationalisation

`js/utils/i18n.js` holds English and Arabic strings. Switching sets `<html lang dir>`; CSS uses logical properties (`margin-inline`, `inset-inline-start`), so RTL needs almost no overrides. Arabic stories keep their own `lang="ar" dir="rtl"` inside an English UI.

## Feature flags and config

`data/feature-flags.json` toggles dark mode, Arabic/RTL, install prompt, share, bookmarks, pull to refresh, push (reserved, off), wasm and analytics. `config/config.json` holds URLs, proxy endpoint and refresh intervals. Both have in-code defaults so a missing file never breaks the app.

## Build

`scripts/build.mjs` copies the static site to `dist/`, minifies each JS and CSS file with esbuild (no bundling, so module paths and the worker stay identical to dev) and writes `*.map` source maps next to each file, then stamps `BUILD_ID`.
