#!/usr/bin/env node
/**
 * Zero-dependency static dev server with the right MIME types for .webmanifest, .wasm and
 * ES modules. Serves the repository root (or ./dist with --dist). Port: PORT env or 8080.
 * Caching is disabled so edits show immediately. Service workers work on http://localhost.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv.includes('--dist') ? join(repo, 'dist') : repo;
const port = Number(process.env.PORT || 8080);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

const BLOCKED = /(^|\/)(node_modules|\.git|\.github|scripts|tests|dist)(\/|$)|(^|\/)package(-lock)?\.json$/;

async function resolveFile(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
  if (BLOCKED.test(clean.split('\\').join('/')) && base === repo) return null;
  let file = join(base, clean);
  if (!file.startsWith(base)) return null;
  try {
    const s = await stat(file);
    if (s.isDirectory()) file = join(file, 'index.html');
    await stat(file);
    return file;
  } catch {
    if (!extname(clean)) {
      try {
        const html = `${file}.html`;
        await stat(html);
        return html;
      } catch {
        return null;
      }
    }
    return null;
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = await resolveFile(url.pathname);
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  try {
    if (file) {
      res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(await readFile(file));
    } else {
      res.writeHead(404, { ...headers, 'Content-Type': TYPES['.html'] });
      res.end(await readFile(join(base, '404.html')).catch(() => 'Not found'));
    }
  } catch (err) {
    res.writeHead(500, headers);
    res.end('Server error');
  }
}).listen(port, () => console.log(`Saudi Daily Brief dev server: http://localhost:${port}/  (${base === repo ? 'source' : 'dist'})`));
