import { prefs } from '../utils/storage.js';
import { t } from '../utils/i18n.js';

const DISMISS_DAYS = 14;

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    window.navigator.standalone === true
  );
}

function isIOS() {
  const ua = navigator.userAgent || '';
  const iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return /iPad|iPhone|iPod/.test(ua) || iPadOS;
}

function recentlyDismissed() {
  const at = Number(prefs.get('installDismissedAt', '0'));
  return at && Date.now() - at < DISMISS_DAYS * 86400000;
}

/**
 * Custom install banner.
 *  - Chromium/Edge/Android: captures `beforeinstallprompt` and shows the banner.
 *  - iOS Safari (no install API): shows instructions for Share -> Add to Home Screen.
 * Hidden when already installed or dismissed within the last 14 days.
 */
export function initInstallPrompt({ banner, acceptBtn, dismissBtn }) {
  if (!banner || isStandalone() || recentlyDismissed()) return;

  let deferred = null;
  const body = banner.querySelector('[data-i18n="installBody"]');

  const show = () => {
    banner.hidden = false;
  };
  const hide = () => {
    banner.hidden = true;
  };

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event;
    show();
  });

  window.addEventListener('appinstalled', () => {
    deferred = null;
    hide();
  });

  acceptBtn?.addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    try {
      await deferred.userChoice;
    } catch {
      /* ignore */
    }
    deferred = null;
    hide();
  });

  dismissBtn?.addEventListener('click', () => {
    prefs.set('installDismissedAt', Date.now());
    hide();
  });

  if (isIOS()) {
    if (body) {
      body.removeAttribute('data-i18n');
      body.textContent = t('installIOS');
    }
    acceptBtn?.setAttribute('hidden', '');
    show();
  }
}
