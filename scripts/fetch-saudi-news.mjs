#!/usr/bin/env node
/**
 * Daily Saudi news aggregator (run by .github/workflows/daily-news-fetch.yml, or `npm run fetch:news`).
 *
 *   node scripts/fetch-saudi-news.mjs [--out data/daily-news.json] [--health data/feed-health.json] [--max-age-days 3] [--dry-run]
 *
 * Reads data/sources.json, fetches the enabled RSS/Atom feeds server-side (no CORS issues),
 * applies the strict Saudi relevance filter, sanitises, de-duplicates, backfills missing
 * og:image thumbnails, updates feed health metrics, and writes data/daily-news.json.
 * If every feed fails, the existing news file is left untouched and the script exits with
 * code 2 so CI shows the problem without publishing an empty edition.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aggregate } from './lib/aggregate.mjs';
import { extractOgImage, updateFeedHealth } from './feed-resilience.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_OG_BACKFILL = 15;

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  const next = i > -1 ? process.argv[i + 1] : undefined;
  return next && !next.startsWith('--') ? next : fallback;
}

const dryRun = process.argv.includes('--dry-run');
const outPath = resolve(root, arg('out', 'data/daily-news.json'));
const healthPath = resolve(root, arg('health', 'data/feed-health.json'));
const parsedMaxAge = Number(arg('max-age-days', '3'));
const maxAgeDays = Number.isFinite(parsedMaxAge) && parsedMaxAge > 0 ? parsedMaxAge : 3;

async function readJSON(filePath, fallback) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

const sourceConfig = await readJSON(resolve(root, 'data/sources.json'), { sources: [] });
const sources = Array.isArray(sourceConfig?.sources) ? sourceConfig.sources : [];
if (!sources.length) {
  console.error('No sources found in data/sources.json');
  process.exit(1);
}

const enabledSources = sources.filter((s) => s && s.enabled !== false && s.feedUrl);
const existing = await readJSON(outPath, null);
const previous = existing && !existing.sample && Array.isArray(existing.articles) ? existing.articles : [];

console.log(`Fetching ${enabledSources.length} feeds...`);
const payload = await aggregate(sources, { previous, maxAgeDays });
const sourceStats = payload?.stats?.sources || {};

for (const [id, r] of Object.entries(sourceStats)) {
  const detail = r.status === 'ok'
    ? `${r.items} items, ${r.kept} Saudi-relevant${r.usedFallback ? ' (via fallback)' : ''}`
    : `FAILED: ${r.error}`;
  console.log(`  ${r.status === 'ok' ? 'OK  ' : 'FAIL'} ${id.padEnd(18)} ${detail}`);
}
console.log(
  `Published ${payload.stats.published} stories (${payload.stats.irrelevant} off-topic dropped, ` +
    `${payload.stats.duplicates} duplicates merged, ${payload.stats.carriedOver} carried over). Edition ${payload.edition}.`
);

// Always record feed health BEFORE any process.exit(2) so outages count toward the 3-run alert.
const healthResults = enabledSources.map((source) => {
  const r = sourceStats[source.id] || {};
  const ok = r.status === 'ok';
  return {
    id: source.id,
    name: source.name || source.id,
    rssUrl: source.feedUrl,
    count: ok ? Number(r.items) || 0 : 0,
    usedFallback: Boolean(r.usedFallback),
    error: ok ? (r.fallbackError || null) : (r.error || 'Unknown error')
  };
});

if (!dryRun) {
  await updateFeedHealth(healthResults, healthPath);
  console.log(`Updated ${healthPath}`);
}

if (payload.stats.sourcesOk === 0) {
  console.error('Every feed failed. Keeping the existing data file.');
  process.exit(2);
}
if (!Array.isArray(payload.articles) || payload.articles.length === 0) {
  console.error('No Saudi-relevant stories found. Keeping the existing data file.');
  process.exit(2);
}

// Backfill missing thumbnails BEFORE writing daily-news.json (capped to keep CI fast).
const missingThumbs = payload.articles
  .filter((a) => a && !a.image && !a.viaFallback && a.url)
  .slice(0, MAX_OG_BACKFILL);

if (missingThumbs.length > 0) {
  let filled = 0;
  await Promise.all(
    missingThumbs.map(async (article) => {
      const og = await extractOgImage(article.url);
      if (og) {
        article.image = og;
        filled += 1;
      }
    })
  );
  console.log(`Backfilled ${filled}/${missingThumbs.length} missing thumbnails via og:image.`);
}

if (dryRun) {
  console.log('Dry run: nothing written.');
} else {
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${outPath}`);
}
