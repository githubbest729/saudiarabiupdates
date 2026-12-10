import { prefs } from '../utils/storage.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const COLORS = { light: '#F8FAFC', dark: '#0F172A' };
const VALID_THEMES = new Set(['light', 'dark']);
const NOOP = () => {};

function getDarkQuery() {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;
}

function readSavedTheme() {
  try {
    const value = prefs.get('theme');
    return VALID_THEMES.has(value) ? value : null;
  } catch {
    return null;
  }
}

function saveTheme(theme) {
  try {
    prefs.set('theme', theme);
  } catch {
    /* ignore storage failures in restricted browsing modes */
  }
}

function effectiveTheme(darkQuery = getDarkQuery()) {
  const explicit = document.documentElement.getAttribute('data-theme');
  if (VALID_THEMES.has(explicit)) return explicit;
  return darkQuery?.matches ? 'dark' : 'light';
}

function applyThemeColor(theme) {
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  if (VALID_THEMES.has(theme)) {
    const color = COLORS[theme];
    metas.forEach((m) => m.setAttribute('content', color));
    return;
  }
  // Restoring "auto": put light/dark media metas back to their defaults
  metas.forEach((m) => {
    const media = m.getAttribute('media') || '';
    if (media.includes('dark')) m.setAttribute('content', COLORS.dark);
    else if (media.includes('light')) m.setAttribute('content', COLORS.light);
  });
}

function applyTheme(theme) {
  const root = document.documentElement;
  if (VALID_THEMES.has(theme)) {
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    applyThemeColor(theme);
  } else {
    root.setAttribute('data-theme', 'auto');
    root.style.removeProperty('color-scheme');
    applyThemeColor(null);
  }
}

function buildIcon(isDark) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  if (isDark) {
    // Sun icon (click to switch to light mode)
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '4');
    circle.setAttribute('fill', 'none');
    circle.setAttribute('stroke', 'currentColor');
    circle.setAttribute('stroke-width', '2');

    const rays = document.createElementNS(SVG_NS, 'path');
    rays.setAttribute(
      'd',
      'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41'
    );
    rays.setAttribute('fill', 'none');
    rays.setAttribute('stroke', 'currentColor');
    rays.setAttribute('stroke-width', '2');
    rays.setAttribute('stroke-linecap', 'round');

    svg.append(circle, rays);
  } else {
    // Moon icon (click to switch to dark mode)
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
  }

  return svg;
}

/** Manual light/dark toggle. Without a saved choice the app follows the OS setting. */
export function initThemeToggle(button) {
  if (!button) {
    return { getTheme: () => effectiveTheme(), setTheme: NOOP, destroy: NOOP };
  }

  const controller = new AbortController();
  const { signal } = controller;
  const darkQuery = getDarkQuery();
  let lastDark = null;

  const sync = () => {
    const isDark = effectiveTheme(darkQuery) === 'dark';
    button.setAttribute('aria-pressed', String(isDark));
    if (isDark !== lastDark) {
      lastDark = isDark;
      button.replaceChildren(buildIcon(isDark));
    }
  };

  const setTheme = (next, { persist = true } = {}) => {
    const normalized = VALID_THEMES.has(next) ? next : null;
    applyTheme(normalized);
    if (persist && normalized) saveTheme(normalized);
    sync();
  };

  const saved = readSavedTheme();
  if (saved) applyTheme(saved);
  sync();

  button.addEventListener('click', () => {
    const next = effectiveTheme(darkQuery) === 'dark' ? 'light' : 'dark';
    setTheme(next, { persist: true });
  }, { signal });

  const onMediaChange = () => {
    if (!VALID_THEMES.has(document.documentElement.getAttribute('data-theme'))) {
      sync();
    }
  };

  if (darkQuery) {
    if (typeof darkQuery.addEventListener === 'function') {
      darkQuery.addEventListener('change', onMediaChange);
    } else if (typeof darkQuery.addListener === 'function') {
      darkQuery.addListener(onMediaChange);
    }
  }

  window.addEventListener('storage', () => {
    const updated = readSavedTheme();
    applyTheme(updated);
    sync();
  }, { signal });

  const destroy = () => {
    controller.abort();
    if (darkQuery) {
      if (typeof darkQuery.removeEventListener === 'function') {
        darkQuery.removeEventListener('change', onMediaChange);
      } else if (typeof darkQuery.removeListener === 'function') {
        darkQuery.removeListener(onMediaChange);
      }
    }
  };

  return {
    getTheme: () => effectiveTheme(darkQuery),
    setTheme,
    destroy
  };
}
