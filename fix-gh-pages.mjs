import fs from 'node:fs';
import path from 'node:path';

const BASE_PATH = '/saudiarabiupdates';
const FULL_ORIGIN = `https://githubbest729.github.io${BASE_PATH}`;

const SKIP_DIRS = new Set(['.git', 'node_modules', 'tests', 'scripts', 'docs']);
const TEXT_EXTS = new Set([
  '.html', '.js', '.mjs', '.json', '.webmanifest', '.xml', '.txt', '.css'
]);

const KNOWN_PATHS = [
  'assets', 'icons', 'css', 'js', 'data', 'config', 'wasm', 'fonts', '\\.well-known',
  'index\\.html', 'offline\\.html', '404\\.html', 'loading\\.html',
  'privacy\\.html', 'privacy-policy\\.html', 'terms\\.html',
  'manifest\\.webmanifest', 'manifest\\.json',
  'service-worker\\.js', 'sw\\.js', 'sw-register\\.js', 'cache-polyfill\\.js',
  'browserconfig\\.xml', 'favicon[^"\'`\\s)>]*', 'apple-touch-icon\\.png',
  'robots\\.txt', 'sitemap\\.xml', 'security\\.txt', 'humans\\.txt'
].join('|');

const ROOT_ASSET_RE = new RegExp(
  `(?<=["'\`(=,\\s])\\/(${KNOWN_PATHS})`,
  'g'
);

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else if (TEXT_EXTS.has(path.extname(entry.name).toLowerCase())) {
      results.push(full);
    }
  }
  return results;
}

let updatedCount = 0;

for (const file of walk(process.cwd())) {
  if (path.basename(file) === 'fix-gh-pages.mjs' || path.basename(file) === 'package-lock.json') continue;

  const original = fs.readFileSync(file, 'utf8');
  let next = original;

  // 1. Replace domain placeholders
  next = next.replaceAll('https://[YOUR_DOMAIN]', FULL_ORIGIN);
  next = next.replaceAll('[YOUR_DOMAIN]', `githubbest729.github.io${BASE_PATH}`);

  // 2. Prefix known root-relative asset & page paths
  next = next.replace(ROOT_ASSET_RE, `${BASE_PATH}/$1`);

  // 3. Fix bare "/" references in HTML, manifests, SW registration, and redirects
  next = next.replace(/href="\/"/g, `href="${BASE_PATH}/"`);
  next = next.replace(/url=\//g, `url=${BASE_PATH}/`);
  next = next.replace(/"(start_url|scope|id|url)"(\s*:\s*)"\/"/g, `"$1"$2"${BASE_PATH}/"`);
  next = next.replace(/(scope\s*:\s*)(["'])\/\2/g, `$1$2${BASE_PATH}/$2`);
  next = next.replace(
    /(location\.(?:href|replace|assign)\s*(?:=|\()\s*)(["'])\/\2/g,
    `$1$2${BASE_PATH}/$2`
  );

  // 4. Fix bare '/' entries inside service-worker precache lists
  if (path.basename(file) === 'service-worker.js') {
    next = next.replace(/([\[,]\s*)(["'])\/\2(?=\s*[,\]])/g, `$1$2${BASE_PATH}/$2`);
  }

  // 5. Prevent accidental double-prefixing if run more than once
  next = next.replaceAll(`${BASE_PATH}${BASE_PATH}/`, `${BASE_PATH}/`);

  if (next !== original) {
    fs.writeFileSync(file, next, 'utf8');
    console.log('Updated:', path.relative(process.cwd(), file));
    updatedCount++;
  }
}

// 6. Remove placeholder CNAME so GitHub Pages doesn't misroute
const cnamePath = path.join(process.cwd(), 'CNAME');
if (fs.existsSync(cnamePath)) {
  fs.unlinkSync(cnamePath);
  console.log('Removed: CNAME');
}

// 7. Add .nojekyll so .well-known/ is served on GitHub Pages
const nojekyllPath = path.join(process.cwd(), '.nojekyll');
if (!fs.existsSync(nojekyllPath)) {
  fs.writeFileSync(nojekyllPath, '');
  console.log('Created: .nojekyll');
}

console.log(`\nDone. Updated ${updatedCount} file(s). Commit and push to GitHub.`);
