#!/usr/bin/env node
/**
 * Daily Saudi news aggregator (run by .github/workflows/daily-news-fetch.yml, or `npm run fetch:news`).
 *
 *   node scripts/fetch-saudi-news.mjs [--out data/daily-news.json] [--max-age-days 3] [--dry-run]
 *
 * Reads data/sources.json, fetches the enabled RSS/Atom feeds server-side (no CORS issues),
 * applies the strict Saudi relevance filter, sanitises, de-duplicates and writes
 * data/daily-news.json. If every feed fails the existing file is left untouched and the
 * script exits with code 2 so CI shows the problem without publishing an empty edition.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aggregate } from './lib/aggregate.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const dryRun = process.argv.includes('--dry-run');
const outPath = resolve(root, arg('out', 'data/daily-news.json'));
const maxAgeDays = Number(arg('max-age-days', '3'));

async function readJSON(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}

const { sources } = await readJSON(resolve(root, 'data/sources.json'), { sources: [] });
if (!sources.length) {
  console.error('No sources found in data/sources.json');
  process.exit(1);
}

const existing = await readJSON(outPath, null);
const previous = existing && !existing.sample && Array.isArray(existing.articles) ? existing.articles : [];

console.log(`Fetching ${sources.filter((s) => s.enabled !== false && s.feedUrl).length} feeds...`);
const payload = await aggregate(sources, { previous, maxAgeDays });

for (const [id, r] of Object.entries(payload.stats.sources)) {
  const detail = r.status === 'ok' ? `${r.items} items, ${r.kept} Saudi-relevant` : `FAILED: ${r.error}`;
  console.log(`  ${r.status === 'ok' ? 'OK  ' : 'FAIL'} ${id.padEnd(18)} ${detail}`);
}
console.log(
  `Published ${payload.stats.published} stories (${payload.stats.irrelevant} off-topic dropped, ` +
    `${payload.stats.duplicates} duplicates merged, ${payload.stats.carriedOver} carried over). Edition ${payload.edition}.`
);

if (payload.stats.sourcesOk === 0) {
  console.error('Every feed failed. Keeping the existing data file.');
  process.exit(2);
}
if (payload.articles.length === 0) {
  console.error('No Saudi-relevant stories found. Keeping the existing data file.');
  process.exit(2);
}

if (dryRun) {
  console.log('Dry run: nothing written.');
} else {
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${outPath}`);
}
