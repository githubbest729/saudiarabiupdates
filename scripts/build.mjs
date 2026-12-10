#!/usr/bin/env node
/**
 * Production build -> dist/
 *
 *  1. Copies the static site (no bundling, so the module worker, service worker and
 *     lazy imports keep working with the same paths as in development).
 *  2. Minifies every .js and .css file with esbuild and emits a source map (*.map) next to it.
 *  3. Stamps a content hash into service-worker.js (BUILD_ID) so the app-shell cache is
 *     renamed whenever shell files change. Data-only deployments keep the same BUILD_ID,
 *     so users are not asked to reload when only daily-news.json changed.
 */

import { cp, mkdir, rm, readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve, dirname, extname, relative, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

const COPY = [
  '404.html', 'index.html', 'offline.html', 'loading.html', 'privacy.html', 'privacy-policy.html', 'terms.html',
  'manifest.webmanifest', 'manifest.json', 'browserconfig.xml',
  'robots.txt', 'sitemap.xml', 'humans.txt', 'security.txt', 'CNAME', '_headers', '_redirects',
  'favicon.ico', 'favicon-16x16.png', 'favicon-32x32.png', 'favicon-48x48.png', 'apple-touch-icon.png',
  'cache-polyfill.js', 'service-worker.js', 'sw.js', 'sw-register.js',
  'css', 'js', 'wasm', 'data', 'config', 'icons', 'assets', 'fonts', '.well-known'
];

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

for (const item of COPY) {
  const from = join(root, item);
  try {
    await stat(from);
  } catch {
    continue; // optional (for example generated icons before `npm run generate:assets`)
  }
  await cp(from, join(dist, item), { recursive: true });
}

// Not needed in production
await rm(join(dist, 'wasm', 'README.md'), { force: true });
await rm(join(dist, 'wasm', 'package.json'), { force: true });
await rm(join(dist, 'fonts', 'README.md'), { force: true });
await rm(join(dist, 'js', 'package.json'), { force: true });

let minified = 0;
for (const file of await walk(dist)) {
  const ext = extname(file);
  if (ext !== '.js' && ext !== '.css') continue;
  const rel = relative(dist, file).split('\\').join('/');
  const source = await readFile(file, 'utf8');
  const result = await transform(source, {
    loader: ext === '.css' ? 'css' : 'js',
    minify: true,
    sourcemap: 'external',
    sourcefile: `/${rel}`,
    target: 'es2020',
    legalComments: 'none'
  });
  const mapName = `${posix.basename(rel)}.map`;
  const banner = ext === '.css' ? `\n/*# sourceMappingURL=${mapName} */\n` : `\n//# sourceMappingURL=${mapName}\n`;
  await writeFile(file, result.code.trimEnd() + banner, 'utf8');
  await writeFile(`${file}.map`, result.map, 'utf8');
  minified += 1;
}

// Build id = hash of everything the app shell caches (HTML, JS, CSS, wasm, manifest), not data.
const shell = (await walk(dist))
  .filter((f) => /\.(html|js|css|wasm|webmanifest)$/.test(f) && !f.endsWith('service-worker.js') && !f.endsWith('sw.js'))
  .sort();
const hash = createHash('sha256');
for (const f of shell) {
  hash.update(relative(dist, f));
  hash.update(await readFile(f));
}
const buildId = hash.digest('hex').slice(0, 10);

const swPath = join(dist, 'service-worker.js');
const sw = await readFile(swPath, 'utf8');
if (!sw.includes('__BUILD_ID__')) throw new Error('service-worker.js has no __BUILD_ID__ placeholder');
await writeFile(swPath, sw.replaceAll('__BUILD_ID__', buildId), 'utf8');

console.log(`Built dist/ (${minified} files minified with source maps, build id ${buildId}).`);

const leftovers = [];
for (const f of await walk(dist)) {
  if (/\.(html|json|webmanifest|xml|txt|js)$/.test(f) && (await readFile(f, 'utf8')).includes('[YOUR_DOMAIN]')) leftovers.push(relative(dist, f));
}
if (leftovers.length) console.warn(`Warning: [YOUR_DOMAIN] placeholder still present in ${leftovers.length} file(s). Run "npm run set-domain -- your-domain.com" before deploying.`);
