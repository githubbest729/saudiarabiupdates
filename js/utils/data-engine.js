/**
 * Data engine: parses the daily payload, applies the Saudi relevance filter,
 * de-duplicates, sorts and builds a search index.
 *
 * It is pure (no DOM, no fetch) so it runs inside the Web Worker, on the main
 * thread as a fallback, and in Node tests.
 */

import { cleanText, safeUrl, canonicalUrl, normalizeText } from './sanitizer.js';
import { parseDate } from './date-ksa.js';
import { scoreArticle, categorize, dedupeArticles, VALID_CATEGORIES } from './saudi-filter.js';
import { hash32JS } from '../../wasm/loader.js';

const DAY_MS = 86_400_000;
const MAX_FUTURE_SKEW_MS = 3_600_000;

function toValidTimestamp(value) {
  const date = parseDate(value);
  if (!date) return null;
  const ts = date.getTime();
  return Number.isFinite(ts) ? ts : null;
}

function toFiniteNumber(value, fallback) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
  }
  return fallback;
}

function normalizeImageUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  return safeUrl(candidate, { httpsOnly: true });
}

function uniqueCleanList(values, { maxLength, maxItems = Infinity, exclude = '' } = {}) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const excludedKey = exclude ? normalizeText(exclude) : '';
  const out = [];

  for (const item of values) {
    if (out.length >= maxItems) break;
    const cleaned = cleanText(item, { maxLength });
    if (!cleaned) continue;
    const key = normalizeText(cleaned) || cleaned.toLowerCase();
    if (key === excludedKey || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export function parsePayload(input) {
  const raw = typeof input === 'string' ? input.replace(/^\uFEFF/, '') : input;
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!data || typeof data !== 'object' || !Array.isArray(data.articles)) {
    throw new Error('Invalid news payload: "articles" array missing');
  }
  return data;
}

function normalizeSource(raw, sourcesById, hash32 = hash32JS) {
  const rawObj = raw && typeof raw === 'object' ? raw : { name: typeof raw === 'string' ? raw : '' };
  const rawId = typeof rawObj.id === 'string' || typeof rawObj.id === 'number' ? String(rawObj.id).trim() : '';
  const known = (rawId && sourcesById instanceof Map && sourcesById.get(rawId)) || {};
  const name = cleanText(rawObj.name || known.name || '', { maxLength: 80 });
  const slug = normalizeText(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const fallbackId = slug || (name ? `src-${(hash32(name) >>> 0).toString(36)}` : 'unknown');
  const knownId = typeof known.id === 'string' || typeof known.id === 'number' ? String(known.id).trim() : '';

  return {
    id: rawId || knownId || fallbackId,
    name: name || 'Unknown source',
    verified: Boolean(rawObj.verified ?? known.verified),
    saudiOnly: Boolean(rawObj.saudiOnly ?? known.saudiOnly),
    priority: toFiniteNumber(rawObj.priority ?? known.priority, 99)
  };
}

/**
 * Validate and normalise one raw article. Returns null when unusable.
 * All text fields become plain text; URLs are restricted to http(s).
 */
export function normalizeArticle(raw, ctx = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const title = cleanText(raw.title, { maxLength: 220 });
  const url = safeUrl(raw.url);
  if (!title || !url) return null;

  const hashFn = typeof ctx?.hash32 === 'function' ? ctx.hash32 : hash32JS;
  const now = toFiniteNumber(ctx?.now, Date.now());
  const fallbackTs = toValidTimestamp(ctx?.generatedAt) ?? now;
  let ts = toValidTimestamp(raw.publishedAt) ?? fallbackTs;
  if (!Number.isFinite(ts)) ts = now;
  if (ts > now + MAX_FUTURE_SKEW_MS) ts = now; // clamp clocks that are far in the future

  const summary = cleanText(raw.summary, { maxLength: 400 });
  const source = normalizeSource(raw.source, ctx?.sourcesById, hashFn);
  const tags = uniqueCleanList(raw.tags, { maxLength: 40, maxItems: 8 });
  const hash = hashFn(canonicalUrl(url) || url) >>> 0;

  const rawCategory = typeof raw.category === 'string' ? raw.category.trim() : '';
  const category =
    rawCategory && rawCategory !== 'all' && VALID_CATEGORIES.includes(rawCategory)
      ? rawCategory
      : categorize({ title, summary, tags });

  const rawId = typeof raw.id === 'string' || typeof raw.id === 'number' ? String(raw.id).trim() : '';
  const isArabic = typeof raw.lang === 'string' && raw.lang.trim().toLowerCase().startsWith('ar');

  return {
    id: rawId || `a${hash.toString(36)}`,
    title,
    summary,
    url,
    source,
    category,
    ts,
    publishedAt: new Date(ts).toISOString(),
    image: normalizeImageUrl(raw.image),
    tags,
    lang: isArabic ? 'ar' : 'en',
    alsoBy: uniqueCleanList(raw.alsoBy, { maxLength: 80, maxItems: 10, exclude: source.name })
  };
}

/**
 * Normalise, filter, de-duplicate and sort a payload.
 * @returns {{meta:object, articles:object[], dropped:{invalid:number, irrelevant:number, duplicates:number}}}
 */
export function processPayload(
  payload,
  { strict = true, maxArticles = 200, hash32 = hash32JS, now = Date.now() } = {}
) {
  const data = parsePayload(payload);
  const hashFn = typeof hash32 === 'function' ? hash32 : hash32JS;
  const nowMs = toFiniteNumber(now, Date.now());
  const limit = Math.max(0, Math.floor(toFiniteNumber(maxArticles, 200)));

  const rawSources = Array.isArray(data.sources) ? data.sources : [];
  const sourcesById = new Map(
    rawSources
      .filter((s) => s && typeof s === 'object' && (typeof s.id === 'string' || typeof s.id === 'number'))
      .map((s) => [String(s.id).trim(), s])
      .filter(([id]) => Boolean(id))
  );

  const ctx = { now: nowMs, generatedAt: data.generatedAt, sourcesById, hash32: hashFn };
  const dropped = { invalid: 0, irrelevant: 0, duplicates: 0 };
  const accepted = [];

  for (const raw of data.articles) {
    const article = normalizeArticle(raw, ctx);
    if (!article) {
      dropped.invalid += 1;
      continue;
    }
    if (strict) {
      const trusted = article.source.verified && article.source.saudiOnly;
      if (!scoreArticle(article, { trusted }).relevant) {
        dropped.irrelevant += 1;
        continue;
      }
    }
    accepted.push(article);
  }

  const deduped = dedupeArticles(accepted);
  const unique = Array.isArray(deduped) ? deduped : [];
  dropped.duplicates = Math.max(0, accepted.length - unique.length);
  const articles = unique.slice(0, limit);
  const generatedTs = toValidTimestamp(data.generatedAt);

  return {
    meta: {
      generatedAt: typeof data.generatedAt === 'string' && data.generatedAt.trim() ? data.generatedAt : null,
      edition: typeof data.edition === 'string' && data.edition.trim() ? data.edition : null,
      timezone: typeof data.timezone === 'string' && data.timezone.trim() ? data.timezone : 'Asia/Riyadh',
      sample: Boolean(data.sample),
      sources: rawSources,
      stats: data.stats && typeof data.stats === 'object' ? data.stats : null,
      ageMs: generatedTs != null ? nowMs - generatedTs : null,
      recent: articles.filter((a) => nowMs - a.ts < DAY_MS).length
    },
    articles,
    dropped
  };
}

/* ---------- Search ---------- */

export function buildIndex(articles) {
  if (!Array.isArray(articles)) return [];
  const index = [];

  for (const a of articles) {
    if (!a || typeof a !== 'object' || a.id == null) continue;
    const ts = toFiniteNumber(a.ts, toValidTimestamp(a.publishedAt) ?? 0);
    const title = normalizeText(a.title || '');
    const parts = [
      a.title || '',
      a.summary || '',
      typeof a.source === 'object' ? a.source?.name || '' : a.source || '',
      ...(Array.isArray(a.tags) ? a.tags : []),
      ...(Array.isArray(a.alsoBy) ? a.alsoBy : [])
    ];

    index.push({
      id: String(a.id),
      category: typeof a.category === 'string' ? a.category : '',
      lang: a.lang === 'ar' ? 'ar' : 'en',
      ts,
      title,
      hay: normalizeText(parts.join(' '))
    });
  }

  return index;
}

/** All query words must match (substring). Title hits rank higher. Returns article ids. */
export function searchIndex(index, { query = '', category = 'all', lang = 'all' } = {}) {
  if (!Array.isArray(index) || !index.length) return [];

  const cat = typeof category === 'string' && category ? category : 'all';
  const langFilter = lang === 'en' || lang === 'ar' ? lang : 'all';
  const normalizedQuery = typeof query === 'string' ? normalizeText(query) : '';
  const tokens = normalizedQuery ? [...new Set(normalizedQuery.split(/\s+/).filter(Boolean))] : [];
  const hits = [];

  for (const entry of index) {
    if (!entry) continue;
    if (cat !== 'all' && entry.category !== cat) continue;
    if (langFilter !== 'all' && entry.lang !== langFilter) continue;

    let score = 0;
    let ok = true;
    const title = typeof entry.title === 'string' ? entry.title : '';
    const hay = typeof entry.hay === 'string' ? entry.hay : '';

    for (const token of tokens) {
      if (title.includes(token)) score += 3;
      else if (hay.includes(token)) score += 1;
      else {
        ok = false;
        break;
      }
    }

    if (ok) {
      hits.push({ id: entry.id, score, ts: toFiniteNumber(entry.ts, 0) });
    }
  }

  hits.sort(tokens.length ? (a, b) => b.score - a.score || b.ts - a.ts : (a, b) => b.ts - a.ts);
  return hits.map((h) => h.id);
}

/** Stateful engine holding named article sets ("feed", "saved"). */
export function createEngine({ hash32 = hash32JS } = {}) {
  const hashFn = typeof hash32 === 'function' ? hash32 : hash32JS;
  const sets = new Map();

  return {
    loadText(text, options = {}) {
      const result = processPayload(parsePayload(text), { ...options, hash32: hashFn });
      sets.set('feed', buildIndex(result.articles));
      return result;
    },
    setArticles(name, articles) {
      if (typeof name !== 'string' || !name) return;
      sets.set(name, buildIndex(articles));
    },
    search({ set = 'feed', query = '', category = 'all', lang = 'all' } = {}) {
      return searchIndex(sets.get(set) || [], { query, category, lang });
    }
  };
}
