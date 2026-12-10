# Contributing

Thanks for helping improve Saudi Daily Brief.

## Setup

```bash
git clone <your fork>
cd saudi-daily-brief
npm install
npm run dev        # http://localhost:8080
npm test
```

Node 20 or newer is required.

## Ground rules

- **Sources must be legitimate.** New feeds need an established Saudi outlet or official channel, a public RSS/Atom URL, and an entry in `data/sources.json` (`verified`, `saudiOnly`, `priority`, `feedStatus`). No aggregators of aggregators, no anonymous blogs, no paywall circumvention.
- **Saudi-only content.** Changes to `js/utils/saudi-filter.js` must come with test cases in `tests/saudi-filter.test.mjs`, both headlines that should pass and ones that must not.
- **Treat feed data as hostile.** Never use `innerHTML` with feed content. Run text through `cleanText` and URLs through `safeUrl`.
- **No new runtime dependencies** without a strong reason. The app is plain ES modules.
- **Accessibility and RTL.** Keep keyboard focus visible, use logical CSS properties, and check the Arabic view.
- **Link previews.** Do not move or remove OG tags in `index.html`; `tests/manifest-og.test.mjs` guards them.

## Workflow

1. Create a branch: `git checkout -b feat/short-description`.
2. Make your change and add or update tests.
3. Run `npm test` and `npm run build`.
4. If you changed `assets/svg/*`, run `npm run generate:assets` and commit the regenerated files.
5. If you changed the manifest, edit `manifest.webmanifest` and copy it to `manifest.json` (a test checks they are identical).
6. Update `CHANGELOG.md` under "Unreleased".
7. Open a pull request describing what changed and why.

## Commit style

Conventional-style prefixes help the changelog: `feat:`, `fix:`, `docs:`, `test:`, `chore:`, `perf:`.

## Reporting security issues

Please do not open a public issue. Email the address in `/.well-known/security.txt`.

## Takedown requests

If a publisher asks to be removed, set `"enabled": false` in `data/sources.json` and remove their stories from `data/daily-news.json`.
