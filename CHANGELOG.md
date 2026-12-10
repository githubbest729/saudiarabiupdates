# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-09

### Added
- Installable PWA with app shell precache, stale-while-revalidate news data, offline page and update toast.
- Curated source list (`data/sources.json`) and a dependency-free RSS/Atom aggregator (`scripts/fetch-saudi-news.mjs`) with strict Saudi relevance filtering, HTML sanitising, categorisation and cross-outlet de-duplication.
- GitHub Actions: twice-daily fetch (06:00 and 18:00 Asia/Riyadh) and GitHub Pages deployment.
- Optional live-refresh proxy for Cloudflare Workers, Vercel and Netlify sharing the same pipeline.
- Reader UX: category filters, instant search (Web Worker), bookmarks (IndexedDB with fallbacks), Web Share API with fallback dialog, pull to refresh, install banner, offline indicator, skeleton loaders.
- Dark mode (system and manual) and English / Arabic with RTL layout.
- Web Worker data engine and a WebAssembly FNV-1a hasher with JS fallback.
- Open Graph and Twitter Card tags for WhatsApp, Messenger, Telegram, iMessage, Discord, X, LinkedIn and Slack; JSON-LD `NewsMediaOrganization` and `WebSite`.
- SVG master artwork and an asset generator producing every icon, favicon, Windows tile, OG/Twitter image, splash screen, screenshot and store graphic.
- Hosting configs for Netlify, Vercel, Firebase, Cloudflare and GitHub Pages; `_headers` with CSP, HSTS and caching rules; `security.txt`, `assetlinks.json`, `apple-app-site-association`.
- Production build with minification and source maps; `set-domain` helper; 49 unit tests.
