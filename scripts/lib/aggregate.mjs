/**
 * News aggregation pipeline shared by the daily CLI (scripts/fetch-saudi-news.mjs) and
 * the optional serverless proxies (Netlify / Vercel / Cloudflare). It only needs the
 * global fetch API, so it runs on Node 20+, edge runtimes and Workers.
 *
 * Steps: fetch each enabled feed (timeout + retry + Google News fallback) -> parse ->
 * sanitise -> Saudi relevance filter -> categorise -> de-duplicate -> sort -> payload.
 */

import { parseFeed } from './rss.mjs';
import { cleanText, safeUrl, canonicalUrl } from '../../js/utils/sanitizer.js';
import { toKSAISO, editionLabel, parseDate } from '../../js/utils/date-ksa.js';
import { scoreArticle, categorize, dedupeArticles } from '../../js/utils/saudi-filter.js';
import { hash32JS } from '../../wasm/loader.js';

export const USER_AGENT =
  'SaudiDailyBriefBot/1.0 (+https://githubbest729.github.io/saudiarabiupdates/; RSS reader)';
const MAX_BYTES = 4 * 1024 * 1024;

function sanitizeCopy(value, { maxLength } = {}) {
  const cleaned = cleanText(value, { maxLength });
  if (!cleaned) return '';
  return cleaned
    .replace(/\*\*media\[\d+\]\*\*/gi, ' ')
    .replace(/\bTürkish\b/g, 'Turkish')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildGoogleNewsFallbackUrl(source) {
  const rawDomain =
    source?.domain ||
    (() => {
      try {
        return new URL(source.homepage || source.feedUrl).hostname;
      } catch {
        return '';
      }
    })();
  const domain = String(rawDomain || '')
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/.*$/, '')
    .trim();
  if (!domain) return null;

  const isArabic = String(source?.lang || '').toLowerCase().startsWith('ar');
  const params = new URLSearchParams({
    q: `site:${domain} when:2d`,
    hl: isArabic ? 'ar' : 'en-US',
    gl: isArabic ? 'SA' : 'US',
    ceid: isArabic ? 'SA:ar' : 'US:en'
  });
  return `https://news.google.com/rss/search?${params.toString()}`;
}

function cleanFallbackTitle(title, sourceName) {
  if (!title || !sourceName) return title;
  const suffix = ` - ${sourceName}`;
  return title.endsWith(suffix) ? title.slice(0, -suffix.length).trim() : title;
}

async function fetchWithTimeout(url, { timeoutMs, fetchImpl }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept:
          'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5'
      }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_BYTES) throw new Error('feed too large');
    return decodeBody(buffer, response.headers.get('content-type') || '');
  } finally {
    clearTimeout(timer);
  }
}

function decodeBody(buffer, contentType) {
  const head = new TextDecoder('utf-8').decode(buffer.slice(0, 200));
  const declared =
    (contentType.match(/charset=([\w-]+)/i) || [])[1] ||
    (head.match(/<\?xml[^>]*encoding=["']([\w-]+)["']/i) || [])[1] ||
    'utf-8';
  try {
    return new TextDecoder(declared).decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

async function fetchUrlWithRetry(url, { timeoutMs, fetchImpl, retries }) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetchWithTimeout(url, { timeoutMs, fetchImpl });
    } catch (err) {
      lastError = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function loadFeedItems(source, { timeoutMs, fetchImpl, retries }) {
  let primaryError = null;

  try {
    const xml = await fetchUrlWithRetry(source.feedUrl, { timeoutMs, fetchImpl, retries });
    const { items } = parseFeed(xml);
    if (Array.isArray(items) && items.length > 0) {
      return { items, usedFallback: false, fallbackError: null };
    }
    primaryError = 'no items in feed';
  } catch (err) {
    primaryError = String((err && err.message) || err).slice(0, 160);
  }

  const fallbackUrl = buildGoogleNewsFallbackUrl(source);
  if (!fallbackUrl) {
    throw new Error(primaryError || 'feed failed');
  }

  try {
    const fallbackXml = await fetchUrlWithRetry(fallbackUrl, {
      timeoutMs,
      fetchImpl,
      retries: 0
    });
    const { items } = parseFeed(fallbackXml);
    const cleanedItems = (Array.isArray(items) ? items : []).map((item) => ({
      ...item,
      title: cleanFallbackTitle(item.title, source.name),
      image: null
    }));
    if (cleanedItems.length > 0) {
      return { items: cleanedItems, usedFallback: true, fallbackError: primaryError };
    }
    throw new Error(`${primaryError}; fallback returned 0 items`);
  } catch (fallbackErr) {
    const fbMsg = String((fallbackErr && fallbackErr.message) || fallbackErr).slice(0, 120);
    throw new Error(`${primaryError} (fallback: ${fbMsg})`.slice(0, 160));
  }
}

function toArticle(item, source, now) {
  const title = sanitizeCopy(item.title, { maxLength: 220 });
  const url = safeUrl(item.link, { base: source.homepage, httpsOnly: true });
  if (!title || !url) return null;
  const published = parseDate(item.published);
  let ts = published ? published.getTime() : now;
  if (ts > now + 3600 * 1000) ts = now;
  const summary = sanitizeCopy(item.summary, { maxLength: 400 });
  const rawCats = Array.isArray(item.categories) ? item.categories : [];
  const tags = [...new Set(rawCats.map((c) => cleanText(c, { maxLength: 40 })).filter(Boolean))].slice(0, 6);
  const hashKey = canonicalUrl(url) || url;

  return {
    id: `a${(hash32JS(hashKey) >>> 0).toString(36)}`,
    title,
    summary,
    url,
    source: {
      id: source.id,
      name: source.name,
      verified: Boolean(source.verified),
      saudiOnly: Boolean(source.saudiOnly),
      priority: source.priority ?? 99
    },
    ts,
    publishedAt: new Date(ts).toISOString(),
    image: safeUrl(item.image, { base: source.homepage, httpsOnly: true }),
    tags,
    lang: source.lang === 'ar' ? 'ar' : 'en'
  };
}

/**
 * @param {Array} sources entries from data/sources.json
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {number} [options.timeoutMs]
 * @param {number} [options.retries]
 * @param {number} [options.maxAgeDays] drop stories older than this
 * @param {number} [options.maxArticles]
 * @param {Array} [options.previous] earlier articles to merge (keeps recent history when a feed is down)
 * @param {number} [options.now]
 */
export async function aggregate(sources, options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    timeoutMs = 15000,
    retries = 1,
    maxAgeDays = 3,
    maxArticles = 200,
    previous = [],
    now = Date.now()
  } = options;

  const enabled = sources.filter((s) => s.enabled !== false && s.feedUrl);
  const report = [];
  const candidates = [];
  let fetched = 0;
  let irrelevant = 0;

  await Promise.all(
    enabled.map(async (source) => {
      const entry = {
        id: source.id,
        name: source.name,
        status: 'ok',
        items: 0,
        kept: 0,
        usedFallback: false,
        fallbackError: null,
        error: null
      };
      report.push(entry);
      try {
        const { items, usedFallback, fallbackError } = await loadFeedItems(source, {
          timeoutMs,
          fetchImpl,
          retries
        });
        entry.items = items.length;
        entry.usedFallback = usedFallback;
        entry.fallbackError = fallbackError;

        for (const item of items.slice(0, source.maxItems ?? 40)) {
          fetched += 1;
          const article = toArticle(item, source, now);
          if (!article) continue;
          if (now - article.ts > maxAgeDays * 86400000) continue;
          const trusted = Boolean(source.verified && source.saudiOnly);
          if (!scoreArticle(article, { trusted }).relevant) {
            irrelevant += 1;
            continue;
          }
          article.category = categorize(article);
          candidates.push(article);
          entry.kept += 1;
        }
      } catch (err) {
        entry.status = 'error';
        entry.error = String((err && err.message) || err).slice(0, 160);
      }
    })
  );

  // Keep still-recent stories from the previous edition so a failing feed does not empty the app.
  const known = new Set(candidates.map((a) => a.url));
  let carried = 0;
  for (const old of previous) {
    if (!old || known.has(old.url)) continue;
    const ts = parseDate(old.publishedAt)?.getTime();
    if (!ts || now - ts > maxAgeDays * 86400000) continue;
    const src = sources.find((s) => s.id === old.source?.id);
    if (src && src.enabled === false) continue;
    candidates.push({ ...old, ts });
    carried += 1;
  }

  const unique = dedupeArticles(candidates);
  const articles = unique.slice(0, maxArticles).map(({ ts, tokens, ...rest }) => rest);

  const bySource = new Map(report.map((r) => [r.id, r]));
  const payload = {
    schemaVersion: 1,
    generatedAt: new Date(now).toISOString(),
    generatedAtKSA: toKSAISO(now),
    timezone: 'Asia/Riyadh',
    edition: editionLabel(now),
    sample: false,
    sources: enabled.map((s) => ({
      id: s.id,
      name: s.name,
      homepage: s.homepage,
      verified: Boolean(s.verified),
      saudiOnly: Boolean(s.saudiOnly),
      priority: s.priority ?? 99
    })),
    stats: {
      sourcesTried: enabled.length,
      sourcesOk: report.filter((r) => r.status === 'ok').length,
      fetched,
      irrelevant,
      duplicates: candidates.length - unique.length,
      carriedOver: carried,
      published: articles.length,
      sources: Object.fromEntries(
        [...bySource].map(([id, r]) => [
          id,
          {
            status: r.status,
            items: r.items,
            kept: r.kept,
            usedFallback: r.usedFallback,
            fallbackError: r.fallbackError,
            error: r.error
          }
        ])
      )
    },
    articles
  };
  return payload;
}
