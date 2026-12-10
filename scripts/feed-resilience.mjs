// scripts/feed-resilience.mjs
import fs from 'node:fs/promises';
import path from 'node:path';

const FETCH_TIMEOUT_MS = 10_000;
const OG_TIMEOUT_MS = 3_500;
const OG_MAX_BYTES = 32_768; // Only read the <head> portion of the page
const USER_AGENT = 'SaudiDailyBrief/1.0 (+https://githubbest729.github.io/saudiarabiupdates/)';

/**
 * Build a Google News RSS fallback URL scoped to a publisher domain.
 * Always percent-encodes operators (site:, when:) and keeps hl/gl/ceid aligned.
 */
export function buildGoogleNewsFallbackUrl(domain, lang = 'en') {
  const cleanDomain = String(domain || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
  const isArabic = String(lang).toLowerCase().startsWith('ar');
  const query = `site:${cleanDomain} when:2d`;
  const params = new URLSearchParams({
    q: query,
    hl: isArabic ? 'ar' : 'en-US',
    gl: isArabic ? 'SA' : 'US',
    ceid: isArabic ? 'SA:ar' : 'US:en'
  });
  return `https://news.google.com/rss/search?${params.toString()}`;
}

async function fetchText(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8'
      }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/** Google News appends " - Publisher Name" to headlines; strip it cleanly. */
function cleanGoogleNewsTitle(title, sourceName) {
  if (!title || !sourceName) return title;
  const suffix = ` - ${sourceName}`;
  return title.endsWith(suffix) ? title.slice(0, -suffix.length).trim() : title;
}

/**
 * Try the publisher's primary RSS feed first; fall back to Google News RSS
 * if the primary request fails (403/404/timeout) or returns 0 items.
 *
 * @param {object} source - { id, name, rssUrl, domain, lang }
 * @param {(xml: string, source: object) => Array<object>} parseRss
 */
export async function fetchSourceWithFallback(source, parseRss) {
  let primaryError = null;

  try {
    const xml = await fetchText(source.rssUrl);
    const items = parseRss(xml, source) || [];
    if (items.length > 0) {
      return { items, usedFallback: false, error: null };
    }
    primaryError = 'Primary feed returned 0 items';
  } catch (err) {
    primaryError = err instanceof Error ? err.message : String(err);
  }

  // Fallback: Google News RSS scoped to the publisher's domain
  const domain = source.domain || new URL(source.rssUrl).hostname.replace(/^www\./, '');
  const fallbackUrl = buildGoogleNewsFallbackUrl(domain, source.lang);

  try {
    const xml = await fetchText(fallbackUrl);
    const items = (parseRss(xml, source) || []).map((item) => ({
      ...item,
      title: cleanGoogleNewsTitle(item.title, source.name),
      viaFallback: true
    }));
    if (items.length > 0) {
      return { items, usedFallback: true, error: primaryError };
    }
    return {
      items: [],
      usedFallback: true,
      error: `${primaryError}; fallback returned 0 items`
    };
  } catch (fallbackErr) {
    const msg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
    return {
      items: [],
      usedFallback: true,
      error: `${primaryError}; fallback failed (${msg})`
    };
  }
}

/**
 * Backup thumbnail extractor: reads only the first ~32 KB of an article's HTML
 * to extract og:image or twitter:image. Skips Google News redirect URLs.
 */
export async function extractOgImage(articleUrl) {
  if (!articleUrl) return null;
  let parsed;
  try {
    parsed = new URL(articleUrl);
  } catch {
    return null;
  }
  if (parsed.hostname.endsWith('news.google.com')) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OG_TIMEOUT_MS);

  try {
    const res = await fetch(articleUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'text/html;q=0.9'
      }
    });
    if (!res.ok || !res.body) return null;

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let html = '';
    let bytes = 0;

    while (bytes < OG_MAX_BYTES) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      html += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    reader.cancel().catch(() => {});

    const metaRegexes = [
      /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["']/i
    ];

    for (const re of metaRegexes) {
      const match = html.match(re);
      if (match?.[1]) {
        const resolved = new URL(match[1].trim(), res.url || articleUrl);
        if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
          return resolved.href;
        }
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Persist consecutive failure counts per source in data/feed-health.json
 * so GitHub Actions can detect 3 consecutive failed runs with zero external DB.
 */
export async function updateFeedHealth(results, healthPath = 'data/feed-health.json') {
  let prev = { updatedAt: null, sources: {} };
  try {
    const raw = await fs.readFile(healthPath, 'utf8');
    prev = JSON.parse(raw);
  } catch {
    /* first run */
  }

  const now = new Date().toISOString();
  const next = { updatedAt: now, sources: {} };

  for (const r of results) {
    const old = prev.sources?.[r.id] || {};
    const totalZero = r.count === 0;
    const primaryBroken = r.usedFallback || totalZero;

    next.sources[r.id] = {
      name: r.name,
      rssUrl: r.rssUrl,
      lastCount: r.count,
      usedFallback: Boolean(r.usedFallback),
      lastError: r.error || null,
      lastSuccessAt: totalZero ? (old.lastSuccessAt || null) : now,
      consecutiveZeroRuns: totalZero ? (old.consecutiveZeroRuns || 0) + 1 : 0,
      consecutivePrimaryFailures: primaryBroken ? (old.consecutivePrimaryFailures || 0) + 1 : 0
    };
  }

  await fs.mkdir(path.dirname(healthPath), { recursive: true });
  await fs.writeFile(healthPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}
