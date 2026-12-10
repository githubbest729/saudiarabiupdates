#!/usr/bin/env node
/** Runs before `npm run build`: warns (never fails) about missing generated assets or an unset domain. */
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const spec = JSON.parse(readFileSync(resolve(root, 'scripts/assets-spec.json'), 'utf8'));
const missing = spec.outputs.map((o) => o.out).filter((f) => !existsSync(resolve(root, f)));

if (missing.length) {
  console.warn(`\n[build] ${missing.length} generated asset(s) are missing (icons, OG image, favicon...).`);
  console.warn('        Run `npm run generate:assets` first. Missing: ' + missing.slice(0, 4).join(', ') + (missing.length > 4 ? ', ...' : '') + '\n');
}
if (readFileSync(resolve(root, 'index.html'), 'utf8').includes('[YOUR_DOMAIN]')) {
  console.warn('[build] index.html still contains [YOUR_DOMAIN]. Run `npm run set-domain -- your-domain.com` so link previews work.\n');
}
