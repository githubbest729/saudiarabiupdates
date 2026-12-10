/**
 * Application entry point (loaded by index.html as <script type="module" src="./js/main.js">).
 * There is no separate app.js: this file is the single documented entry.
 *
 * Flow: load config + flags -> language/theme -> data engine (Web Worker) ->
 * fetch daily-news.json (or proxy on manual refresh) -> filter/dedupe/index in the
 * worker -> render cards. Offline: the service worker serves the cached JSON.
 */

import { loadConfig, loadFlags } from './config.js';
import { prefs, bookmarks } from './utils/storage.js';
import { initLang, setLang, getLang, applyI18n, t } from './utils/i18n.js';
import { formatKSA, ksaClock, toKSAISO } from './utils/date-ksa.js';
import { createEngineClient } from './utils/engine-client.js';
import { VALID_CATEGORIES } from './utils/saudi-filter.js';
import { renderFeed } from './components/news-card.js';
import { initFilterBar } from './components/filter-bar.js';
import { initInstallPrompt } from './components/install-prompt.js';
import { initShareModal } from './components/share-modal.js';
import { initThemeToggle } from './components/theme-toggle.js';

const $ = (selector) => document.querySelector(selector);
const VALID_ARTICLE_LANGS = ['all', 'en', 'ar'];

function normalizeArticleLang(value) {
  return VALID_ARTICLE_LANGS.includes(value) ? value : 'all';
}

const state = {
  config: null,
  flags: null,
  category: 'all',
  articleLang: 'all',
  query: '',
  view: 'feed', // 'feed' | 'saved'
  meta: null,
  byId: new Map(),
  savedById: new Map(),
  refreshing: false,
  queuedRefresh: null,
  lastRefreshAt: 0,
  renderToken: 0
};

let engine;
let filterBar;
let share;
let clockTimer = null;
let tickClock = null;

/* ---------- Toasts ---------- */

function toast(message, { duration = 3500 } = {}) {
  const region = $('#toast-region');
  if (!region) return;
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = message;
  region.appendChild(node);
  setTimeout(() => node.remove(), duration);
}

/* ---------- Data loading ---------- */

async function fetchText(url, { cache = 'default', timeoutMs = 15000, credentials = 'same-origin' } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { cache, signal: controller.signal, credentials });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFeedText({ manual }) {
  const { proxyEndpoint, proxyTimeoutMs, dataUrl } = state.config;
  if (manual && proxyEndpoint && navigator.onLine) {
    try {
      return await fetchText(proxyEndpoint, { cache: 'no-store', timeoutMs: proxyTimeoutMs, credentials: 'omit' });
    } catch (err) {
      console.warn('[refresh] proxy failed, using static edition:', err.message);
    }
  }
  return fetchText(dataUrl, { cache: manual ? 'reload' : 'default' });
}

async function refresh({ manual = false } = {}) {
  if (state.refreshing) {
    if (manual) state.queuedRefresh = { manual: true };
    return;
  }

  const minGap = (state.config.refresh?.minIntervalSeconds ?? 60) * 1000;
  if (manual && Date.now() - state.lastRefreshAt < Math.min(minGap, 5000)) return;

  state.refreshing = true;
  $('#refresh-btn')?.classList.add('is-spinning');
  $('#news-feed')?.setAttribute('aria-busy', 'true');

  try {
    const text = await fetchFeedText({ manual });
    const result = await engine.load(text, { maxArticles: state.config.maxArticles });
    state.meta = result.meta;
    state.byId = new Map(result.articles.map((a) => [a.id, a]));
    state.lastRefreshAt = Date.now();
    updateLastUpdated();
    await render();
    if (manual) toast(t('refreshed'));
  } catch (err) {
    console.warn('[refresh] failed:', err);
    if (state.byId.size) {
      toast(navigator.onLine ? t('refreshFailed') : t('offlineRefresh'));
    } else {
      showLoadError();
    }
  } finally {
    state.refreshing = false;
    $('#refresh-btn')?.classList.remove('is-spinning');
    $('#news-feed')?.setAttribute('aria-busy', 'false');

    const queued = state.queuedRefresh;
    state.queuedRefresh = null;
    if (queued) refresh(queued);
  }
}

function showLoadError() {
  const feed = $('#news-feed');
  const empty = $('#empty-state');
  feed?.replaceChildren();
  if (empty) {
    empty.hidden = false;
    const h2 = empty.querySelector('h2');
    const p = empty.querySelector('p');
    if (h2) h2.textContent = t('loadError');
    if (p) p.textContent = '';
  }
}

/* ---------- Rendering ---------- */

async function render() {
  const token = ++state.renderToken;
  const useSaved = state.view === 'saved';
  const ids = await engine.search({
    set: useSaved ? 'saved' : 'feed',
    query: state.query,
    category: state.category,
    lang: state.articleLang
  });
  if (token !== state.renderToken) return; // a newer render superseded this one

  const source = useSaved ? state.savedById : state.byId;
  const articles = ids.map((id) => source.get(id)).filter(Boolean);
  const feed = $('#news-feed');
  const empty = $('#empty-state');

  renderFeed(feed, articles, {
    isSaved: (id) => bookmarks.has(id),
    onToggleSave: toggleSave,
    onShare: (article) => share?.(article)
  });

  if (empty) {
    empty.hidden = articles.length > 0;
    if (!articles.length) {
      const h2 = empty.querySelector('h2');
      const p = empty.querySelector('p');
      if (h2) h2.textContent = useSaved && !state.query ? t('savedEmpty') : t('emptyTitle');
      if (p) p.textContent = useSaved && !state.query ? '' : t('emptyBody');
    }
  }

  const count = $('#result-count');
  if (count) {
    const label = articles.length === 1 ? t('resultsOne') : t('results', { n: articles.length });
    count.textContent = useSaved ? `${t('savedView')} · ${label}` : label;
  }
}

function updateLastUpdated() {
  const node = $('#last-updated');
  if (!node || !state.meta) return;
  const lang = getLang();
  const parts = [];
  if (state.meta.generatedAt) {
    parts.push(t('updatedAt', { when: formatKSA(state.meta.generatedAt, { lang, withZone: true }) }));
  }
  const staleMs = (state.config.staleAfterHours ?? 14) * 3600 * 1000;
  const stale = state.meta.ageMs != null && state.meta.ageMs > staleMs;
  if (stale) parts.push(t('stale'));
  if (state.meta.sample) parts.push(t('sampleData'));
  node.removeAttribute('data-i18n');
  node.textContent = parts.join(' · ') || '';
  node.classList.toggle('is-stale', stale);
}

/* ---------- Bookmarks ---------- */

async function toggleSave(article) {
  const nowSaved = await bookmarks.toggle(article);
  if (state.view === 'saved' && !nowSaved) await render();
  return nowSaved;
}

function syncSaved(list) {
  state.savedById = new Map(list.map((a) => [a.id, a]));
  const badge = $('#saved-count');
  if (badge) {
    badge.textContent = String(list.length);
    badge.hidden = list.length === 0;
  }
  engine.index('saved', list).catch(() => {});
}

/* ---------- UI wiring ---------- */

function setView(view, { skipRender = false } = {}) {
  state.view = view === 'saved' ? 'saved' : 'feed';
  const btn = $('#saved-toggle');
  btn?.setAttribute('aria-pressed', String(state.view === 'saved'));
  const label = state.view === 'saved' ? t('showFeed') : t('showSaved');
  btn?.setAttribute('aria-label', label);
  if (btn) btn.title = label;
  syncUrl();
  if (skipRender) return;
  return render();
}

function setCategory(category) {
  state.category = VALID_CATEGORIES.includes(category) ? category : 'all';
  filterBar?.setActive(state.category);
  syncUrl();
  return render();
}

function setArticleLang(lang) {
  state.articleLang = normalizeArticleLang(lang);
  filterBar?.setLang?.(state.articleLang);
  syncUrl();
  return render();
}

function initSearch() {
  const input = $('#search-input');
  const clear = $('#search-clear');
  const form = $('#search-form');
  if (!input || !clear || !form) return;
  let timer;

  const apply = () => {
    state.query = input.value.trim();
    clear.hidden = !input.value;
    syncUrl();
    render();
  };
  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    clearTimeout(timer);
    timer = setTimeout(apply, 120);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(timer);
    apply();
    input.blur();
  });
  clear.addEventListener('click', () => {
    input.value = '';
    apply();
    input.focus();
  });
  if (state.query) {
    input.value = state.query;
    clear.hidden = false;
  }
}

function initPullToRefresh() {
  const ptr = $('#ptr');
  const label = ptr?.querySelector('.ptr__label');
  if (!ptr || !('ontouchstart' in window)) return;
  const THRESHOLD = 70;
  let startY = null;
  let distance = 0;

  const reset = () => {
    startY = null;
    distance = 0;
    ptr.classList.remove('is-pulling', 'is-ready');
    ptr.style.setProperty('--ptr', '0px');
    if (label) label.textContent = t('pull');
  };

  window.addEventListener('touchstart', (e) => {
    if (window.scrollY > 0 || state.refreshing || e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (startY == null) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0 || window.scrollY > 0) return reset();
    distance = Math.min(dy * 0.5, 100);
    ptr.classList.add('is-pulling');
    ptr.classList.toggle('is-ready', distance >= THRESHOLD);
    ptr.style.setProperty('--ptr', `${distance}px`);
    if (label) label.textContent = distance >= THRESHOLD ? t('pullRelease') : t('pull');
  }, { passive: true });

  window.addEventListener('touchend', () => {
    if (startY == null) return;
    const ready = distance >= THRESHOLD;
    reset();
    if (ready) refresh({ manual: true });
  });
  window.addEventListener('touchcancel', reset);
}

function initClock() {
  const node = $('#ksa-clock');
  if (!node) return;
  tickClock = () => {
    const now = new Date();
    node.textContent = ksaClock(now, getLang());
    node.dateTime = toKSAISO(now);
  };
  tickClock();
  if (clockTimer == null) {
    clockTimer = setInterval(() => tickClock?.(), 30000);
  }
}

function initConnectivity() {
  const indicator = $('#offline-indicator');
  const update = () => {
    if (indicator) indicator.hidden = navigator.onLine;
  };
  update();
  window.addEventListener('offline', update);
  window.addEventListener('online', () => {
    update();
    refresh();
  });
}

function initLanguageToggle() {
  const btn = $('#lang-toggle');
  if (!btn) return;
  const span = btn.querySelector('span');
  const sync = () => {
    const toArabic = getLang() !== 'ar';
    if (span) span.textContent = toArabic ? 'ع' : 'EN';
    btn.setAttribute('aria-label', t(toArabic ? 'switchToArabic' : 'switchToEnglish'));
    btn.title = toArabic ? 'العربية' : 'English';
  };
  sync();
  btn.addEventListener('click', async () => {
    setLang(getLang() === 'ar' ? 'en' : 'ar');
    filterBar?.relabel();
    sync();
    tickClock?.();
    updateLastUpdated();
    syncUrl();
    await render();
  });
}

/* ---------- URL state ---------- */

function readUrlState() {
  const params = new URLSearchParams(location.search);
  const category = params.get('category');
  if (VALID_CATEGORIES.includes(category)) state.category = category;
  const articleLang = params.get('articleLang') || params.get('langFilter');
  if (articleLang) state.articleLang = normalizeArticleLang(articleLang);
  if (params.get('view') === 'saved') state.view = 'saved';
  // Web Share Target (manifest share_target) delivers ?title=&text=&url=
  const q = params.get('q') || params.get('title') || params.get('text') || '';
  state.query = q.slice(0, 120);
  return params.get('lang');
}

function syncUrl() {
  const params = new URLSearchParams();
  if (state.category !== 'all') params.set('category', state.category);
  if (state.articleLang !== 'all') params.set('articleLang', state.articleLang);
  if (state.view === 'saved') params.set('view', 'saved');
  if (state.query) params.set('q', state.query);
  if (getLang() === 'ar') params.set('lang', 'ar');
  const qs = params.toString();
  history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
}

/* ---------- Analytics (off unless configured; honours Do Not Track) ---------- */

async function initAnalytics() {
  if (!state.flags.analytics) return;
  try {
    if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
    const response = await fetch(state.config.analyticsConfigUrl, { credentials: 'omit' });
    if (!response.ok) return;
    const cfg = await response.json();
    if (!cfg.enabled || cfg.provider !== 'plausible' || !cfg.plausible?.domain) return;
    const script = document.createElement('script');
    script.defer = true;
    script.src = cfg.plausible.scriptSrc || 'https://plausible.io/js/script.js';
    script.dataset.domain = cfg.plausible.domain;
    document.head.appendChild(script);
  } catch {
    /* analytics must never affect the app */
  }
}

/* ---------- Boot ---------- */

async function init() {
  const config = await loadConfig();
  const flags = await loadFlags(config.flagsUrl);
  state.config = config;
  state.flags = flags;

  const urlLang = readUrlState();
  initLang(flags.arabicRtl ? urlLang : 'en');
  engine = createEngineClient({
    workerUrl: new URL('./workers/data-worker.js', import.meta.url),
    wasm: flags.wasmSearch,
    wasmUrl: config.wasmUrl
  });

  if (flags.darkMode) initThemeToggle($('#theme-toggle'));
  else $('#theme-toggle')?.remove();
  if (!flags.arabicRtl) $('#lang-toggle')?.remove();
  else initLanguageToggle();
  if (!flags.bookmarks) $('#saved-toggle')?.remove();

  filterBar = initFilterBar($('#filter-bar'), {
    onChange: (category, meta = {}) => {
      state.category = VALID_CATEGORIES.includes(category) ? category : 'all';
      filterBar?.setActive(state.category);
      if (meta && 'lang' in meta) {
        state.articleLang = normalizeArticleLang(meta.lang);
      }
      syncUrl();
      return render();
    },
    onLangChange: (lang) => setArticleLang(lang)
  });
  filterBar.setActive(state.category);
  filterBar.setLang?.(state.articleLang);
  initSearch();
  initClock();
  initConnectivity();
  if (flags.pullToRefresh) initPullToRefresh();
  if (flags.share) {
    share = initShareModal({ dialog: $('#share-modal'), toast });
  } else {
    share = (article) => navigator.clipboard?.writeText(article.url).then(() => toast(t('copied')));
  }
  if (flags.installPrompt) {
    initInstallPrompt({ banner: $('#install-banner'), acceptBtn: $('#install-accept'), dismissBtn: $('#install-dismiss') });
  }

  $('#refresh-btn')?.addEventListener('click', () => refresh({ manual: true }));
  $('#saved-toggle')?.addEventListener('click', () => setView(state.view === 'saved' ? 'feed' : 'saved'));
  $('#update-reload')?.addEventListener('click', () => location.reload());

  if (flags.bookmarks) {
    await bookmarks.init();
    bookmarks.onChange(syncSaved);
    syncSaved(bookmarks.list());
  }
  applyI18n();
  setView(state.view, { skipRender: true }); // sets aria state; render happens after data arrives

  await refresh();

  // Silent refresh when the service worker reports a newer data file, and on a timer.
  window.addEventListener('ksa:data-updated', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  const minutes = state.config.refresh?.autoRefreshMinutes ?? 30;
  setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine) refresh();
  }, minutes * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - state.lastRefreshAt > minutes * 60 * 1000) refresh();
  });

  initAnalytics();
  prefs.set('lastVisit', Date.now());
}

init().catch((err) => {
  console.error('[init] fatal:', err);
  showLoadError();
});
