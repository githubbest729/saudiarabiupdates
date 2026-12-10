#!/usr/bin/env node
/**
 * Replace the [YOUR_DOMAIN] placeholder everywhere with your real hostname.
 *
 *   npm run set-domain -- news.example.com
 *
 * Use the bare hostname (no https://, no trailing slash). Safe to re-run with a new value
 * only if you first restore the placeholder, so commit before running it.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const domain = (process.argv[2] || '').trim().toLowerCase();

if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) {
  console.error('Usage: npm run set-domain -- your-domain.com   (bare hostname, e.g. news.example.com)');
  process.exit(1);
}

const TEXT = new Set(['.html', '.js', '.mjs', '.cjs', '.json', '.webmanifest', '.xml', '.txt', '.md', '.toml', '.yml', '.yaml', '.svg', '.css', '']);
const SKIP = new Set(['node_modules', '.git', 'dist']);

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

let files = 0;
let replacements = 0;
for await (const file of walk(root)) {
  if (!TEXT.has(extname(file)) || file.endsWith('package-lock.json')) continue;
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    continue;
  }
  if (!text.includes('[YOUR_DOMAIN]')) continue;
  const count = text.split('[YOUR_DOMAIN]').length - 1;
  await writeFile(file, text.replaceAll('[YOUR_DOMAIN]', domain), 'utf8');
  files += 1;
  replacements += count;
}
console.log(`Replaced ${replacements} occurrence(s) of [YOUR_DOMAIN] in ${files} file(s) with ${domain}.`);
console.log('Next: npm run generate:assets, then rebuild. Also search for [YOUR_GITHUB_USER] and [APP_...] placeholders in .well-known/ files.');
