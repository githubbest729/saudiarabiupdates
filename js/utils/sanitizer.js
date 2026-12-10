/**
 * Sanitizer utilities. Dependency-free and DOM-free, so the same code runs in the
 * browser, the Web Worker, the Node fetch script and serverless proxies.
 *
 * Policy: article fields from feeds are treated as untrusted. They are reduced to
 * plain text (never injected with innerHTML) and URLs are restricted to http(s).
 */

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', bull: '•',
  middot: '·', copy: '©', reg: '®', trade: '™', euro: '€'
};

/** Decode HTML entities once (numeric and a safe set of named entities). */
export function decodeEntities(input) {
  return String(input ?? '').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,8});/gi, (match, entity) => {
    if (entity[0] === '#') {
      const isHex = entity[1] === 'x' || entity[1] === 'X';
      const cp = isHex ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      const invalid =
        !Number.isFinite(cp) || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ||
        (cp < 0x20 && cp !== 9 && cp !== 10 && cp !== 13);
      return invalid ? ' ' : String.fromCodePoint(cp);
    }
    const value = NAMED_ENTITIES[entity.toLowerCase()];
    return value === undefined ? match : value;
  });
}

const BLOCK_TAGS = /<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|th|table|blockquote|section|article|figure|figcaption)\b[^>]*>/gi;

/** Remove tags, comments and active content, keeping readable text. */
export function stripHtml(html) {
  let s = String(html ?? '');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|noscript|iframe|object|embed|template|svg|math)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  s = s.replace(BLOCK_TAGS, ' ');
  s = s.replace(/<[^>]*>/g, ' ');
  return s;
}

function truncate(text, maxLength) {
  if (!maxLength || text.length <= maxLength) return text;
  const slice = text.slice(0, maxLength);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > maxLength * 0.6 ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[\s,;:.\-–—]+$/, '') + '…';
}

/**
 * Convert untrusted markup into safe plain text.
 * Steps: strip tags -> decode entities -> strip again (decoded entities can
 * re-create tags such as &lt;b&gt;) -> drop stray angle brackets and invisible
 * / bidi-control characters -> collapse whitespace -> optional truncation.
 */
export function cleanText(input, { maxLength = 0 } = {}) {
  let s = stripHtml(input);
  s = decodeEntities(s);
  if (/<[a-z!/?]/i.test(s)) s = stripHtml(s);
  s = s.replace(/[<>]/g, '');
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​‎‏‪-‮⁦-⁩﻿]/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return truncate(s, maxLength);
}

/** Escape text for the rare case it must be placed inside an HTML string. */
export function escapeHtml(input) {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TRACKING_PARAM = /^(utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref_src|ref_url|spm|_ga|yclid)$/i;

/**
 * Validate and normalise a URL. Returns an absolute http(s) URL string or null.
 * Credentials are stripped, tracking parameters removed, and (optionally)
 * http is upgraded to https.
 */
export function safeUrl(raw, { base, httpsOnly = false, stripTracking = true } = {}) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s || s.length > 2048 || /[\u0000-\u001F\u007F]/.test(s)) return null;
  let u;
  try {
    u = new URL(s, base);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!u.hostname || !u.hostname.includes('.')) return null;
  u.username = '';
  u.password = '';
  if (httpsOnly && u.protocol === 'http:') u.protocol = 'https:';
  if (stripTracking) {
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAM.test(key)) u.searchParams.delete(key);
    }
  }
  return u.href;
}

/** Stable key for URL-level de-duplication (host without www, no hash, sorted params). */
export function canonicalUrl(raw) {
  const href = safeUrl(raw);
  if (!href) return null;
  const u = new URL(href);
  u.hash = '';
  u.searchParams.sort();
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = u.pathname.replace(/\/+$/, '') || '/';
  const query = u.searchParams.toString();
  return `${host}${path}${query ? `?${query}` : ''}`;
}

/**
 * Normalise text for matching/searching: NFKC, lower-case, strip Arabic
 * diacritics and tatweel, unify alef/yaa/taa-marbuta variants, map Arabic-Indic
 * digits to ASCII.
 */
export function normalizeText(input) {
  return String(input ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/\s+/g, ' ')
    .trim();
}
