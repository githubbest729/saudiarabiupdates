/**
 * News aggregation pipeline shared by the daily CLI (scripts/fetch-saudi-news.mjs) and
 * the optional serverless proxies (Netlify / Vercel / Cloudflare). It only needs the
 * global fetch API, so it runs on Node 20+, edge runtimes and Workers.
 *
 * Steps: fetch each enabled feed (timeout + one retry) -> parse -> sanitise ->
 * Saudi relevance filter -> categorise -> de-duplicate -> sort -> payload.
 */

import { parseFeed } from './rss.mjs';
import { cleanText, safeUrl } from '../../js/utils/sanitizer.js';
import { toKSAISO, editionLabel, parseDate } from '../../js/utils/date-ksa.js';
import { scoreArticle, categorize, dedupeArticles } from '../../js/utils/saudi-filter.js';
import { hash32JS } from '../../wasm/loader.js';

export const USER_AGENT = 'SaudiDailyBriefBot/1.0 (+https://[YOUR_DOMAIN]/; RSS reader; contact via security.txt)';
const MAX_BYTES = 4 * 1024 * 1024;

async function fetchWithTimeout(url, { timeoutMs, fetchImpl }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5'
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
    (contentType.match(/charset=([\w-]+)/i) || [])[1] || (head.match(/<\?xml[^>]*encoding=["']([\w-]+)["']/i) || [])[1] || 'utf-8';
  try {
    return new TextDecoder(declared).decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

async function fetchSource(source, { timeoutMs, fetchImpl, retries }) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetchWithTimeout(source.feedUrl, { timeoutMs, fetchImpl });
    } catch (err) {
      lastError = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastError;
}

function toArticle(item, source, now) {
  const title = cleanText(item.title, { maxLength: 220 });
  const url = safeUrl(item.link, { base: source.homepage, httpsOnly: true });
  if (!title || !url) return null;
  const published = parseDate(item.published);
  let ts = published ? published.getTime() : now;
  if (ts > now + 3600 * 1000) ts = now;
  const summary = cleanText(item.summary, { maxLength: 400 });
  const tags = [...new Set(item.categories.map((c) => cleanText(c, { maxLength: 40 })).filter(Boolean))].slice(0, 6);
  return {
    id: `a${hash32JS(url).toString(36)}`,
    title,
    summary,
    url,
    source: { id: source.id, name: source.name, verified: Boolean(source.verified), saudiOnly: Boolean(source.saudiOnly), priority: source.priority ?? 99 },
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
      const entry = { id: source.id, name: source.name, status: 'ok', items: 0, kept: 0, error: null };
      report.push(entry);
      try {
        const xml = await fetchSource(source, { timeoutMs, fetchImpl, retries });
        const { items } = parseFeed(xml);
        if (!items.length) throw new Error('no items in feed');
        entry.items = items.length;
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
    sources: sources
      .filter((s) => s.enabled !== false && s.feedUrl)
      .map((s) => ({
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
      sources: Object.fromEntries([...bySource].map(([id, r]) => [id, { status: r.status, items: r.items, kept: r.kept, error: r.error }]))
    },
    articles
  };
  return payload;
}
