# Deployment

All hosts serve the `dist/` folder produced by:

```bash
npm run generate:assets && npm run build
```

Before any deployment run `npm run set-domain -- your-domain.com` (once, then commit).

## Option A: GitHub Pages (default, workflows included)

1. Push to GitHub. Repository settings, Pages, Source: **GitHub Actions**.
2. The `CNAME` file holds your domain. Add a DNS record at your registrar:
   - apex domain: `A` records to `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - subdomain: `CNAME` to `<user>.github.io`
3. Enable **Enforce HTTPS** in Pages settings.
4. `.github/workflows/deploy.yml` builds on every push to `main`. `.github/workflows/daily-news-fetch.yml` runs at 03:00 and 15:00 UTC (06:00 and 18:00 AST), commits `data/daily-news.json` and dispatches the deploy.
5. In Settings, Actions, General, set **Workflow permissions** to *Read and write* so the bot can commit.

Limitations: GitHub Pages cannot set custom response headers, so the CSP, HSTS and cache rules in `_headers` do not apply. For a hardened setup put Cloudflare in front, or use Option B, C or D.

## Option B: Netlify

Connect the repository. `netlify.toml` sets the build command, `dist` as the publish directory, and the 404 rule; `_headers` and `_redirects` are copied into `dist/`. The proxy function lives at `/api/news` (`netlify/functions/news.mjs`). Set the `ALLOWED_ORIGIN` environment variable to `https://your-domain.com`. For daily updates keep the GitHub Action: it commits the new data and Netlify redeploys on push.

(Pushes made by the default `GITHUB_TOKEN` do not trigger other workflows, but they do trigger Netlify, Vercel and Cloudflare, because those listen to the repository directly. In that setup you can delete the "Trigger deployment" step.)

## Option C: Vercel

Import the repository. `vercel.json` sets the build, output directory, headers, redirects and the `/api/news` route (`api/news.mjs`). Set `ALLOWED_ORIGIN`.

## Option D: Cloudflare Pages (+ Worker proxy)

```bash
npm run generate:assets && npm run build
npx wrangler pages deploy dist --project-name saudi-daily-brief      # static site, reads _headers and _redirects
npx wrangler deploy                                                  # optional proxy, see wrangler.toml
```

Set `ALLOWED_ORIGIN` in `wrangler.toml` and `proxyEndpoint` in `config/config.json`.

## Option E: Firebase Hosting

```bash
npm i -g firebase-tools && firebase login && firebase init hosting   # choose existing firebase.json, public dir: dist
npm run generate:assets && npm run build && firebase deploy --only hosting
```

## Enabling live refresh

1. Deploy a proxy (Option B, C or D).
2. Set `"proxyEndpoint"` in `config/config.json`, for example `"/api/news"`.
3. Rebuild and redeploy. The refresh button and pull to refresh now hit the proxy; errors fall back to the static edition.

## Verifying link previews

Messaging apps cache previews, so test with a fresh URL (add `?v=2`) after changes.

- Facebook / Messenger: https://developers.facebook.com/tools/debug/ (Scrape Again)
- LinkedIn: https://www.linkedin.com/post-inspector/
- X / Twitter: post a draft or use a card preview
- WhatsApp, Telegram, iMessage, Slack, Discord: paste the URL in a private chat or channel

Checklist if a preview is missing: absolute HTTPS image URL; image returns 200 to bots (not blocked by a WAF or by `robots.txt`); image under 300 KB and at least 300x200; OG tags before 50 KB; `og:url` matches the canonical URL.

## Android (Trusted Web Activity) and iOS

- Generate an Android package with Bubblewrap (`npx @bubblewrap/cli init --manifest https://your-domain.com/manifest.webmanifest`). Put your signing certificate SHA-256 fingerprint and package name into `.well-known/assetlinks.json`. Use `assets/store-promo/feature-graphic.png` (1024x500) as the Play feature graphic.
- iOS has no TWA. Universal Links need a native wrapper app; if you build one, fill in `.well-known/apple-app-site-association` with your Team ID and bundle id. Otherwise delete the file.

## Operations

- Monitor the daily workflow: it fails (exit code 2) if every feed fails or no Saudi-relevant stories are found, and then keeps the previous edition.
- The app shows an "Edition may be out of date" note when data is older than `staleAfterHours` (14 by default).
- `security.txt` expires after one year; renew the `Expires` date.
