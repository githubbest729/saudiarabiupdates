import { prefs } from '../utils/storage.js';

const COLORS = { light: '#F8FAFC', dark: '#0F172A' };

function effectiveTheme() {
  const explicit = document.documentElement.getAttribute('data-theme');
  if (explicit === 'light' || explicit === 'dark') return explicit;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyThemeColor(theme) {
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', COLORS[theme]));
}

/** Manual light/dark toggle. Without a saved choice the app follows the OS setting. */
export function initThemeToggle(button) {
  if (!button) return;
  const saved = prefs.get('theme');
  if (saved === 'light' || saved === 'dark') applyThemeColor(saved);

  const sync = () => button.setAttribute('aria-pressed', String(effectiveTheme() === 'dark'));
  sync();

  button.addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    prefs.set('theme', next);
    applyThemeColor(next);
    sync();
  });

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', sync);
  }
}
