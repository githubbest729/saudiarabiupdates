#!/usr/bin/env node
/**
 * Renders every binary asset (PNG / ICO) from the SVG masters in assets/svg.
 *
 *   npm install && npm run generate:assets
 *
 * Driven by scripts/assets-spec.json. Requires `sharp` and `png-to-ico` (devDependencies).
 * og-image.png and twitter-card.png are re-encoded with a shrinking palette until they are
 * under 300 KB (WhatsApp ignores larger preview images). For correct text rendering the
 * machine needs a sans-serif font; install Noto Sans (`apt install fonts-noto-core`) if
 * the headline text looks wrong.
 */

const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const pngToIco = require('png-to-ico');

const root = path.resolve(__dirname, '..');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'assets-spec.json'), 'utf8'));
const svgDir = path.join(root, 'assets', 'svg');

const cache = new Map();
function svgBuffer(name) {
  if (!cache.has(name)) cache.set(name, fs.readFileSync(path.join(svgDir, `${name}.svg`)));
  return cache.get(name);
}

function target(rel) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

/** Render an SVG to exactly width x height. density keeps small icons crisp. */
async function renderSvg(name, width, height) {
  const density = Math.min(600, Math.max(72, Math.ceil((Math.max(width, height) / 512) * 72 * 2)));
  return sharp(svgBuffer(name), { density })
    .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

/** Logo centred on a solid brand-colour canvas (Windows tiles). */
async function renderTile(name, width, height) {
  const logoSize = Math.round(Math.min(width, height) * 0.7);
  const logo = await renderSvg(name, logoSize, logoSize);
  return sharp({ create: { width, height, channels: 4, background: spec.brand } })
    .composite([{ input: logo, gravity: 'centre' }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** Re-encode as an indexed PNG, reducing colours until the file fits maxBytes. */
async function squeeze(buffer, maxBytes) {
  let best = buffer;
  for (const colours of [256, 128, 64, 48, 32, 24, 16]) {
    const out = await sharp(buffer).png({ palette: true, colours, quality: 85, compressionLevel: 9, effort: 10, dither: 0.6 }).toBuffer();
    best = out;
    if (out.length <= maxBytes) return out;
  }
  const jpegFallback = best; // still reported by the caller if it remains too large
  return jpegFallback;
}

async function main() {
  const report = [];
  const icoSources = new Map();

  for (const item of spec.outputs.filter((o) => o.kind !== 'ico' && !o.copyOf)) {
    let buffer = item.fit === 'tile'
      ? await renderTile(item.from, item.width, item.height)
      : await renderSvg(item.from, item.width, item.height);
    if (item.maxBytes) buffer = await squeeze(buffer, item.maxBytes);
    fs.writeFileSync(target(item.out), buffer);
    const meta = await sharp(buffer).metadata();
    if (meta.width !== item.width || meta.height !== item.height) {
      throw new Error(`${item.out}: expected ${item.width}x${item.height}, got ${meta.width}x${meta.height}`);
    }
    if (item.maxBytes && buffer.length > item.maxBytes) {
      throw new Error(`${item.out} is ${buffer.length} bytes (limit ${item.maxBytes}). Simplify assets/svg/${item.from}.svg.`);
    }
    report.push([item.out, `${meta.width}x${meta.height}`, buffer.length]);
    if (/^favicon-\d+x\d+\.png$/.test(item.out)) icoSources.set(meta.width, buffer);
  }

  for (const item of spec.outputs.filter((o) => o.copyOf)) {
    fs.copyFileSync(path.join(root, item.copyOf), target(item.out));
    report.push([item.out, `copy of ${item.copyOf}`, fs.statSync(path.join(root, item.out)).size]);
  }

  for (const item of spec.outputs.filter((o) => o.kind === 'ico')) {
    const buffers = item.sizes.map((s) => {
      if (!icoSources.has(s)) throw new Error(`favicon-${s}x${s}.png must be rendered before favicon.ico`);
      return icoSources.get(s);
    });
    const ico = await pngToIco(buffers);
    fs.writeFileSync(target(item.out), ico);
    report.push([item.out, item.sizes.join(','), ico.length]);
  }

  const width = Math.max(...report.map((r) => r[0].length));
  for (const [file, dims, bytes] of report) console.log(`${file.padEnd(width)}  ${String(dims).padEnd(22)} ${(bytes / 1024).toFixed(1)} KB`);
  console.log(`\nGenerated ${report.length} files.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
