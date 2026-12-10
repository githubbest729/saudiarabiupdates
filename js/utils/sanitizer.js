/**
 * Sanitizer utilities. Dependency-free and DOM-free, so the same code runs in the
 * browser, the Web Worker, the Node fetch script and serverless proxies.
 *
 * Policy: article fields from feeds are treated as untrusted. They are reduced to
 * plain text (never injected with innerHTML) and URLs are restricted to http(s).
 */

const NAMED_ENTITIES = Object.freeze(
  Object.assign(Object.create(null), {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    mdash: '—',
    ndash: '–',
    hellip: '…',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
    laquo: '«',
    raquo: '»',
    bull: '•',
    middot: '·',
    copy: '©',
    reg: '®',
    trade: '™',
    euro: '€'
  })
);

function toSafeString(input) {
  if (input == null) return '';
  if (typeof input === 'string') return input;
  if (typeof input === 'number' || typeof input === 'boolean') return String(input);
  if (typeof input === 'symbol') return '';
  try {
    return String(input);
  } catch {
    return '';
  }
}

/** Decode HTML entities once (numeric and a safe set of named entities). */
export function decodeEntities(input) {
  const text = toSafeString(input);
  if (!text || !text.includes('&')) return text;

  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,8});/gi, (match, entity) => {
    if (entity[0] === '#') {
      const isHex = entity[1] === 'x' || entity[1] === 'X';
      const cp = isHex ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      const invalid =
        !Number.isFinite(cp) ||
        cp > 0x10ffff ||
        (cp >= 0xd800 && cp <= 0xdfff) ||
        (cp < 0x20 && cp !== 9 && cp !== 10 && cp !== 13) ||
        (cp >= 0x7f && cp <= 0x9f);
      return invalid ? ' ' : String.fromCodePoint(cp);
    }
    const value = NAMED_ENTITIES[entity.toLowerCase()];
    return value === undefined ? match : value;
  });
}

const ACTIVE_TAG_PAIR = /<(script|style|noscript|iframe|object|embed|template|svg|math)\b[\s\S]*?<\/\1\s*>/gi;
const UNCLOSED_ACTIVE_TAG = /<(script|style|noscript|iframe|object|embed|template|svg|math)\b[\s\S]*$/gi;
const BLOCK_TAGS = /<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|th|table|blockquote|section|article|figure|figcaption)\b[^>]*>/gi;

/** Remove tags, comments and active content, keeping readable text. */
export function stripHtml(html) {
  let s = toSafeString(html);
  if (!s) return '';
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<!--[\s\S]*$/g, ' ');
  s = s.replace(ACTIVE_TAG_PAIR, ' ');
  s = s.replace(UNCLOSED_ACTIVE_TAG, ' ');
  s = s.replace(BLOCK_TAGS, ' ');
  s = s.replace(/<[^>]*>/g, ' ');
  return s;
}

function safeSlice(text, limit) {
  let end = Math.min(text.length, limit);
  // Avoid splitting a UTF-16 surrogate pair (e.g. emojis) in half.
  if (end > 0) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  }
  return text.slice(0, end);
}

function truncate(text, maxLength) {
  const limit = Number.isFinite(maxLength) ? Math.floor(maxLength) : 0;
  if (limit <= 0 || text.length <= limit) return text;
  const slice = safeSlice(text, limit);
  const lastSpace = slice.lastIndexOf(' ');
  const rawCut = lastSpace > limit * 0.6 ? slice.slice(0, lastSpace) : slice;
  const cleaned = rawCut.replace(/[\s,;:.\-–—]+$/, '');
  return `${cleaned || slice.trim()}…`;
}

// ASCII/C1 control chars, zero-width space, LRM/RLM, bidi overrides/isolates, and BOM.
const INVISIBLE_AND_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/**
 * Convert untrusted markup into safe plain text.
 * Steps: strip tags -> decode entities -> strip again (decoded entities can
 * re-create tags such as &lt;b&gt;) -> drop stray angle brackets and invisible
 * / bidi-control characters -> collapse whitespace -> optional truncation.
 */
export function cleanText(input, options) {
  const maxLength = options && typeof options === 'object' ? options.maxLength : 0;
  let s = stripHtml(input);
  s = decodeEntities(s);
  if (/<[a-z!/?]/i.test(s)) s = stripHtml(s);
  s = s.replace(/[<>]/g, '');
  s = s.replace(INVISIBLE_AND_CONTROL, '');
  s = s.replace(/\s+/g, ' ').trim();
  return truncate(s, maxLength);
}

/** Escape text for the rare case it must be placed inside an HTML string. */
export function escapeHtml(input) {
  return toSafeString(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TRACKING_PARAM = /^(utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref_src|ref_url|spm|_ga|yclid)$/i;
const URL_CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/;
const INVALID_HOSTNAME = /(?:^\.|\.$|\.\.)/;

/**
 * Validate and normalise a URL. Returns an absolute http(s) URL string or null.
 * Credentials are stripped, tracking parameters removed, and (optionally)
 * http is upgraded to https.
 */
export function safeUrl(raw, options) {
  if (raw == null) return null;
  if (typeof raw !== 'string' && !(raw instanceof URL)) return null;

  const { base, httpsOnly = false, stripTracking = true } =
    options && typeof options === 'object' ? options : {};

  const s = (raw instanceof URL ? raw.href : raw).trim();
  if (!s || s.length > 2048 || URL_CONTROL_CHARS.test(s)) return null;

  let u;
  try {
    u = base !== undefined ? new URL(s, base) : new URL(s);
  } catch {
    return null;
  }

  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!u.hostname || !u.hostname.includes('.') || INVALID_HOSTNAME.test(u.hostname)) return null;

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
  const host = u.host.toLowerCase().replace(/^www\./, '');
  const path = u.pathname.replace(/\/+$/, '') || '/';
  const query = u.searchParams.toString();
  return `${host}${path}${query ? `?${query}` : ''}`;
}

// Arabic harakat/diacritics, Quranic annotation marks, dagger alef, and tatweel (excludes Arabic-Indic digits).
const ARABIC_DIACRITICS_AND_TATWEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/**
 * Normalise text for matching/searching: NFKC, lower-case, strip Arabic
 * diacritics and tatweel, unify alef/yaa/taa-marbuta variants, map Arabic-Indic
 * digits to ASCII.
 */
export function normalizeText(input) {
  return toSafeString(input)
    .normalize('NFKC')
    .toLowerCase()
    .replace(ARABIC_DIACRITICS_AND_TATWEEL, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/[\u0649\u06CC]/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\s+/g, ' ')
    .trim();
}
