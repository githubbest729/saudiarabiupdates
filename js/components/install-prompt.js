import { prefs } from '../utils/storage.js';
import { t } from '../utils/i18n.js';

const DISMISS_DAYS = 14;
const DISMISS_MS = DISMISS_DAYS * 86_400_000;
const NOOP = () => {};

function matchesMedia(query) {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

function isStandalone() {
  return (
    matchesMedia('(display-mode: standalone)') ||
    matchesMedia('(display-mode: window-controls-overlay)') ||
    matchesMedia('(display-mode: minimal-ui)') ||
    window.navigator?.standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

function isIOS() {
  const ua = navigator.userAgent || '';
  const iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return /iPad|iPhone|iPod/.test(ua) || iPadOS;
}

function recentlyDismissed() {
  try {
    const at = Number(prefs.get('installDismissedAt', 0));
    if (!Number.isFinite(at) || at <= 0) return false;
    const elapsed = Date.now() - at;
    return elapsed >= 0 && elapsed < DISMISS_MS;
  } catch {
    return false;
  }
}

function rememberDismissal() {
  try {
    prefs.set('installDismissedAt', Date.now());
  } catch {
    /* ignore storage failures in restricted browsing modes */
  }
}

/**
 * Custom install banner.
 *  - Chromium/Edge/Android: captures `beforeinstallprompt` and shows the banner.
 *  - iOS (no install API): shows instructions for Share -> Add to Home Screen.
 * Hidden when already installed or dismissed within the last 14 days.
 */
export function initInstallPrompt({ banner, acceptBtn, dismissBtn } = {}) {
  if (!banner || isStandalone() || recentlyDismissed()) {
    if (banner) banner.hidden = true;
    return { destroy: NOOP };
  }

  const controller = new AbortController();
  const { signal } = controller;
  const body = banner.querySelector('[data-i18n="installBody"]');

  let deferred = null;
  let prompting = false;

  const show = () => {
    if (!isStandalone() && !recentlyDismissed()) banner.hidden = false;
  };

  const hide = () => {
    banner.hidden = true;
  };

  const destroy = () => {
    deferred = null;
    controller.abort();
  };

  const dismiss = () => {
    rememberDismissal();
    hide();
    destroy();
  };

  window.addEventListener('beforeinstallprompt', (event) => {
    if (isStandalone() || recentlyDismissed()) return;
    event.preventDefault();
    deferred = event;
    if (acceptBtn) {
      acceptBtn.hidden = false;
      acceptBtn.disabled = false;
    }
    show();
  }, { signal });

  window.addEventListener('appinstalled', () => {
    hide();
    destroy();
  }, { signal });

  acceptBtn?.addEventListener('click', async () => {
    if (!deferred || prompting) return;
    prompting = true;
    const promptEvent = deferred;
    deferred = null;
    acceptBtn.disabled = true;

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === 'dismissed') {
        dismiss();
        return;
      }
    } catch {
      /* ignore user/browser abort errors */
    } finally {
      prompting = false;
      acceptBtn.disabled = false;
      hide();
    }
  }, { signal });

  dismissBtn?.addEventListener('click', dismiss, { signal });

  if (isIOS()) {
    if (body) {
      body.dataset.i18n = 'installIOS';
      body.textContent = t('installIOS');
    }
    if (acceptBtn) acceptBtn.hidden = true;
    show();
  }

  return { destroy };
}
