/**
 * Runtime configuration. Values come from config/config.json and
 * data/feature-flags.json; the defaults below keep the app working if either
 * file is missing or malformed.
 */

export const DEFAULT_CONFIG = {
  siteUrl: 'https://githubbest729.github.io/saudiarabiupdates',
  timezone: 'Asia/Riyadh',
  dataUrl: '/saudiarabiupdates/data/daily-news.json',
  flagsUrl: '/saudiarabiupdates/data/feature-flags.json',
  analyticsConfigUrl: '/saudiarabiupdates/config/analytics-config.json',
  proxyEndpoint: '',
  proxyTimeoutMs: 10000,
  maxArticles: 200,
  staleAfterHours: 14,
  refresh: { minIntervalSeconds: 60, autoRefreshMinutes: 30 },
  wasmUrl: '/saudiarabiupdates/wasm/fnv1a.wasm'
};

export const DEFAULT_FLAGS = {
  darkMode: true,
  arabicRtl: true,
  installPrompt: true,
  share: true,
  bookmarks: true,
  pullToRefresh: true,
  pushNotifications: false,
  wasmSearch: true,
  analytics: false
};

async function fetchJSON(url) {
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}`);
  return response.json();
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function merge(base, extra) {
  const out = { ...base };
  if (!isPlainObject(extra)) return out;
  for (const [key, value] of Object.entries(extra)) {
    out[key] = isPlainObject(value) && isPlainObject(base[key]) ? merge(base[key], value) : value;
  }
  return out;
}

export async function loadConfig() {
  try {
    return merge(DEFAULT_CONFIG, await fetchJSON('/saudiarabiupdates/config/config.json'));
  } catch (err) {
    console.warn('[config] using defaults:', err.message);
    return { ...DEFAULT_CONFIG };
  }
}

export async function loadFlags(url = DEFAULT_CONFIG.flagsUrl) {
  try {
    return merge(DEFAULT_FLAGS, await fetchJSON(url));
  } catch (err) {
    console.warn('[flags] using defaults:', err.message);
    return { ...DEFAULT_FLAGS };
  }
}
