import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { statSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFile(join(root, f), 'utf8');
const readJSON = async (f) => JSON.parse(await read(f));
const exists = (f) => access(join(root, f)).then(() => true, () => false);

const spec = await readJSON('scripts/assets-spec.json');
const generated = new Set(spec.outputs.map((o) => o.out));
const html = await read('index.html');
const head = html.slice(0, html.indexOf('</head>'));

function meta(attr, name) {
  const re = new RegExp(`<meta\\s+${attr}="${name}"\\s+content="([^"]*)"`, 'i');
  return (head.match(re) || [])[1];
}

test('manifest.webmanifest and manifest.json are identical', async () => {
  assert.deepEqual(await readJSON('manifest.webmanifest'), await readJSON('manifest.json'));
});

test('manifest has the fields browsers require for installability', async () => {
  const m = await readJSON('manifest.webmanifest');
  for (const key of ['name', 'short_name', 'start_url', 'display', 'background_color', 'theme_color', 'icons', 'scope', 'id', 'lang']) {
    assert.ok(m[key], `missing ${key}`);
  }
  assert.equal(m.theme_color.toLowerCase(), '#006c35');
  assert.ok(['standalone', 'minimal-ui', 'fullscreen'].includes(m.display));
  const sizes = m.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  assert.ok(m.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512'));
  assert.ok(m.short_name.length <= 12, 'short_name should fit under a home-screen icon');
  assert.ok(m.screenshots.some((s) => s.form_factor === 'wide') && m.screenshots.some((s) => s.form_factor === 'narrow'));
});

test('every local image referenced by manifest, HTML and browserconfig exists or is generated', async () => {
  const m = await readJSON('manifest.webmanifest');
  const refs = new Set();
  const add = (p) => p && p.startsWith('/') && refs.add(p.split('?')[0].slice(1));
  m.icons.forEach((i) => add(i.src));
  m.screenshots.forEach((s) => add(s.src));
  m.shortcuts.forEach((s) => (s.icons || []).forEach((i) => add(i.src)));
  for (const match of head.matchAll(/<link[^>]+href="(\/[^"]+\.(?:png|ico|svg))"/g)) add(match[1]);
  for (const match of (await read('browserconfig.xml')).matchAll(/src="(\/[^"]+)"/g)) add(match[1]);
  assert.ok(refs.size > 15);
  for (const ref of refs) assert.ok(generated.has(ref) || (await exists(ref)), `${ref} is neither generated nor present`);
});

test('Open Graph and Twitter tags are complete, absolute HTTPS and at the top of <head>', () => {
  const required = {
    property: ['og:title', 'og:description', 'og:type', 'og:url', 'og:site_name', 'og:locale', 'og:image', 'og:image:secure_url', 'og:image:type', 'og:image:width', 'og:image:height', 'og:image:alt'],
    name: ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt']
  };
  for (const [attr, names] of Object.entries(required)) for (const n of names) assert.ok(meta(attr, n), `missing ${n}`);
  for (const n of ['og:url', 'og:image', 'og:image:secure_url']) assert.match(meta('property', n), /^https:\/\/[^/]+\//, n);
  assert.match(meta('name', 'twitter:image'), /^https:\/\//);
  assert.equal(meta('name', 'twitter:card'), 'summary_large_image');
  assert.equal(meta('property', 'og:image:width'), '1200');
  assert.equal(meta('property', 'og:image:height'), '630');
  assert.match(meta('property', 'og:image:type'), /^image\/(png|jpeg)$/);
  assert.ok(meta('property', 'og:title').length <= 70, 'og:title should not be truncated by Facebook');
  assert.ok(meta('property', 'og:description').length <= 200);
  const lastOg = Math.max(html.indexOf('twitter:image:alt'), html.indexOf('og:image:alt'));
  assert.ok(lastOg < 50 * 1024, 'OG tags must be inside the first 50KB');
  assert.ok(html.indexOf('og:title') < html.indexOf('name="viewport"'), 'OG tags precede other meta tags');
});

test('OG/Twitter image paths are produced by the asset generator at the right size', () => {
  const og = spec.outputs.find((o) => o.out === 'assets/og-image.png');
  assert.equal(og.width, 1200);
  assert.equal(og.height, 630);
  assert.ok(og.maxBytes <= 300000);
  assert.ok(meta('property', 'og:image').endsWith('/assets/og-image.png'));
  assert.ok(meta('name', 'twitter:image').endsWith('/assets/twitter-card.png'));
});

test('generated OG image (when present) is under 300 KB', async () => {
  if (!(await exists('assets/og-image.png'))) return;
  assert.ok(statSync(join(root, 'assets/og-image.png')).size < 300 * 1024);
  assert.ok(statSync(join(root, 'assets/twitter-card.png')).size < 300 * 1024);
});

test('index.html has canonical, icons, theme-color pair, msapplication-config and JSON-LD', () => {
  assert.match(head, /<link rel="canonical" href="https:\/\/[^"]+"/);
  assert.match(head, /rel="apple-touch-icon"/);
  for (const size of ['16x16', '32x32', '48x48']) assert.ok(head.includes(`sizes="${size}"`), size);
  assert.ok(head.includes('href="/favicon.ico"'));
  assert.ok(head.includes('media="(prefers-color-scheme: light)"') && head.includes('media="(prefers-color-scheme: dark)"'));
  assert.match(head, /<meta name="msapplication-config" content="\/browserconfig\.xml">/);
  assert.match(head, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  const ld = head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  const graph = JSON.parse(ld)['@graph'];
  assert.ok(graph.some((n) => n['@type'] === 'NewsMediaOrganization'));
  assert.ok(graph.some((n) => n['@type'] === 'WebSite'));
});

test('pages load only external scripts (CSP script-src self)', async () => {
  for (const f of ['index.html', 'offline.html', '404.html', 'loading.html', 'privacy.html', 'terms.html']) {
    const text = await read(f);
    const inline = [...text.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>/gi)];
    assert.equal(inline.length, 0, `${f} has inline executable script`);
  }
});

test('service worker precache list only names files that exist', async () => {
  const sw = await read('service-worker.js');
  const block = sw.match(/const PRECACHE = \[([\s\S]*?)\];/)[1];
  const urls = [...block.matchAll(/'(\/[^']+)'/g)].map((m) => m[1]);
  assert.ok(urls.length > 20);
  for (const u of urls) {
    const rel = u.slice(1);
    assert.ok(generated.has(rel) || (await exists(rel)), `precache entry ${u} does not exist`);
  }
});

test('security.txt copies match and carry required fields', async () => {
  const a = await read('security.txt');
  const b = await read('.well-known/security.txt');
  assert.equal(a, b);
  assert.match(a, /^Contact: /m);
  const expires = a.match(/^Expires: (.+)$/m)[1];
  assert.ok(new Date(expires) > new Date('2026-12-09'), 'Expires must be in the future');
});

test('deployment configs are valid JSON and agree on the privacy alias', async () => {
  const vercel = await readJSON('vercel.json');
  const firebase = await readJSON('firebase.json');
  assert.ok(vercel.redirects.some((r) => r.source === '/privacy-policy' && r.destination === '/privacy.html'));
  assert.ok(firebase.hosting.redirects.some((r) => r.source === '/privacy-policy' && r.destination === '/privacy.html'));
  assert.match(await read('_redirects'), /^\/privacy-policy\s+\/privacy\.html\s+301/m);
  JSON.parse(await read('.well-known/assetlinks.json'));
  JSON.parse(await read('.well-known/apple-app-site-association'));
  const headers = await read('_headers');
  assert.match(headers, /\/\*\.wasm\s+Content-Type: application\/wasm/);
  assert.match(headers, /\/manifest\.webmanifest\s+Content-Type: application\/manifest\+json/);
  assert.match(headers, /wasm-unsafe-eval/);
});
