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

const DAY_MS = 86400000;

export function parsePayload(input) {
  const data = typeof input === 'string' ? JSON.parse(input) : input;
  if (!data || typeof data !== 'object' || !Array.isArray(data.articles)) {
    throw new Error('Invalid news payload: "articles" array missing');
  }
  return data;
}

function normalizeSource(raw, sourcesById) {
  const rawObj = raw && typeof raw === 'object' ? raw : { name: String(raw || '') };
  const known = (rawObj.id && sourcesById.get(rawObj.id)) || {};
  const name = cleanText(rawObj.name || known.name || '', { maxLength: 80 });
  return {
    id: String(rawObj.id || known.id || normalizeText(name).replace(/[^a-z0-9]+/g, '-') || 'unknown'),
    name: name || 'Unknown source',
    verified: Boolean(rawObj.verified ?? known.verified),
    saudiOnly: Boolean(rawObj.saudiOnly ?? known.saudiOnly),
    priority: Number.isFinite(rawObj.priority ?? known.priority) ? Number(rawObj.priority ?? known.priority) : 99
  };
}

/**
 * Validate and normalise one raw article. Returns null when unusable.
 * All text fields become plain text; URLs are restricted to http(s).
 */
export function normalizeArticle(raw, ctx) {
  if (!raw || typeof raw !== 'object') return null;
  const title = cleanText(raw.title, { maxLength: 220 });
  const url = safeUrl(raw.url);
  if (!title || !url) return null;

  const now = ctx.now ?? Date.now();
  const fallback = parseDate(ctx.generatedAt)?.getTime() ?? now;
  let ts = parseDate(raw.publishedAt)?.getTime() ?? fallback;
  if (ts > now + 3600 * 1000) ts = now; // clamp clocks that are in the future

  const summary = cleanText(raw.summary, { maxLength: 400 });
  const source = normalizeSource(raw.source, ctx.sourcesById);
  const tags = Array.isArray(raw.tags) ? raw.tags.map((x) => cleanText(x, { maxLength: 40 })).filter(Boolean).slice(0, 8) : [];
  const hash = (ctx.hash32 || hash32JS)(canonicalUrl(url) || url);
  const category = VALID_CATEGORIES.includes(raw.category) ? raw.category : categorize({ title, summary, tags });

  return {
    id: String(raw.id || `a${hash.toString(36)}`),
    title,
    summary,
    url,
    source,
    category,
    ts,
    publishedAt: new Date(ts).toISOString(),
    image: safeUrl(raw.image, { httpsOnly: true }),
    tags,
    lang: raw.lang === 'ar' ? 'ar' : 'en',
    alsoBy: Array.isArray(raw.alsoBy) ? raw.alsoBy.map((x) => cleanText(x, { maxLength: 80 })).filter(Boolean) : []
  };
}

/**
 * Normalise, filter, de-duplicate and sort a payload.
 * @returns {{meta:object, articles:object[], dropped:{invalid:number, irrelevant:number, duplicates:number}}}
 */
export function processPayload(payload, { strict = true, maxArticles = 200, hash32 = hash32JS, now = Date.now() } = {}) {
  const sourcesById = new Map((payload.sources || []).filter((s) => s && s.id).map((s) => [s.id, s]));
  const ctx = { now, generatedAt: payload.generatedAt, sourcesById, hash32 };
  const dropped = { invalid: 0, irrelevant: 0, duplicates: 0 };
  const accepted = [];

  for (const raw of payload.articles) {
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

  const unique = dedupeArticles(accepted);
  dropped.duplicates = accepted.length - unique.length;
  const articles = unique.slice(0, maxArticles);

  return {
    meta: {
      generatedAt: payload.generatedAt || null,
      edition: payload.edition || null,
      timezone: payload.timezone || 'Asia/Riyadh',
      sample: Boolean(payload.sample),
      sources: Array.isArray(payload.sources) ? payload.sources : [],
      stats: payload.stats || null,
      ageMs: parseDate(payload.generatedAt) ? now - parseDate(payload.generatedAt).getTime() : null,
      recent: articles.filter((a) => now - a.ts < DAY_MS).length
    },
    articles,
    dropped
  };
}

/* ---------- Search ---------- */

export function buildIndex(articles) {
  return articles.map((a) => ({
    id: a.id,
    category: a.category,
    ts: a.ts,
    title: normalizeText(a.title),
    hay: normalizeText([a.title, a.summary, a.source?.name, (a.tags || []).join(' ')].join(' '))
  }));
}

/** All query words must match (substring). Title hits rank higher. Returns article ids. */
export function searchIndex(index, { query = '', category = 'all' } = {}) {
  const tokens = normalizeText(query).split(' ').filter(Boolean);
  const hits = [];
  for (const entry of index) {
    if (category !== 'all' && entry.category !== category) continue;
    let score = 0;
    let ok = true;
    for (const token of tokens) {
      if (entry.title.includes(token)) score += 3;
      else if (entry.hay.includes(token)) score += 1;
      else {
        ok = false;
        break;
      }
    }
    if (ok) hits.push({ id: entry.id, score, ts: entry.ts });
  }
  hits.sort(tokens.length ? (a, b) => b.score - a.score || b.ts - a.ts : (a, b) => b.ts - a.ts);
  return hits.map((h) => h.id);
}

/** Stateful engine holding named article sets ("feed", "saved"). */
export function createEngine({ hash32 = hash32JS } = {}) {
  const sets = new Map();
  return {
    loadText(text, options = {}) {
      const result = processPayload(parsePayload(text), { ...options, hash32 });
      sets.set('feed', buildIndex(result.articles));
      return result;
    },
    setArticles(name, articles) {
      sets.set(name, buildIndex(articles));
    },
    search({ set = 'feed', query = '', category = 'all' } = {}) {
      return searchIndex(sets.get(set) || [], { query, category });
    }
  };
}
