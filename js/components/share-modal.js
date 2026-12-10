import { t } from '../utils/i18n.js';

function safeHttpUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function normalizeArticle(article) {
  if (!article || typeof article !== 'object') return null;
  const url = safeHttpUrl(article.url);
  if (!url) return null;

  const title = typeof article.title === 'string' ? article.title.trim() : '';
  const sourceName = typeof article.source?.name === 'string'
    ? article.source.name.trim()
    : (typeof article.source === 'string' ? article.source.trim() : '');
  const lang = typeof article.lang === 'string' ? article.lang.trim() : '';
  const text = title && sourceName ? `${title} - ${sourceName}` : (title || sourceName || url);

  return { url, title: title || url, sourceName, text, lang };
}

/**
 * Share a story. Uses the native Web Share API where available (mobile, Safari,
 * Edge) and falls back to a dialog with WhatsApp / Telegram / X / Facebook /
 * LinkedIn links and a copy button.
 * Returns share(article) (with a .destroy() helper) and is safe if dialog is missing.
 */
export function initShareModal({ dialog, toast } = {}) {
  const $ = (selector) => dialog?.querySelector(selector) ?? null;
  const headline = $('#share-headline');
  const copyBtn = $('#share-copy');
  const controller = new AbortController();
  const { signal } = controller;

  let current = null;
  let sharing = false;
  let copying = false;

  function targets(item) {
    const url = encodeURIComponent(item.url);
    const text = encodeURIComponent(item.text);
    return {
      '#share-whatsapp': `https://wa.me/?text=${text}%20${url}`,
      '#share-telegram': `https://t.me/share/url?url=${url}&text=${text}`,
      '#share-x': `https://x.com/intent/tweet?text=${text}&url=${url}`,
      '#share-facebook': `https://www.facebook.com/sharer/sharer.php?u=${url}`,
      '#share-linkedin': `https://www.linkedin.com/sharing/share-offsite/?url=${url}`
    };
  }

  function legacyCopy(text) {
    const host = dialog?.open ? dialog : document.body;
    if (!host) return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;inset:0;width:1px;height:1px;opacity:0;pointer-events:none;';
    host.appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    } finally {
      ta.remove();
    }
    return ok;
  }

  async function copy(item) {
    if (!item || copying) return;
    copying = true;
    if (copyBtn) copyBtn.disabled = true;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(item.url);
        toast?.(t('copied'));
        if (dialog?.open) dialog.close();
        return;
      }
      throw new Error('Clipboard API unavailable');
    } catch {
      if (legacyCopy(item.url)) {
        toast?.(t('copied'));
        if (dialog?.open) dialog.close();
      } else {
        window.prompt(t('copyLink'), item.url);
      }
    } finally {
      copying = false;
      if (copyBtn) copyBtn.disabled = false;
    }
  }

  copyBtn?.addEventListener('click', () => {
    if (current) copy(current);
  }, { signal });

  dialog?.addEventListener('click', (event) => {
    // Close on backdrop click
    if (event.target === dialog && dialog.open) {
      dialog.close();
      return;
    }
    // Close modal after clicking an external share link so it isn't left open on return
    if (event.target instanceof Element && event.target.closest('a[href]') && dialog.open) {
      dialog.close();
    }
  }, { signal });

  dialog?.addEventListener('close', () => {
    current = null;
  }, { signal });

  async function share(article) {
    const item = normalizeArticle(article);
    if (!item) return;
    current = item;

    if (typeof navigator.share === 'function') {
      if (sharing) return;
      sharing = true;
      try {
        const payload = { title: item.title, text: item.text, url: item.url };
        if (typeof navigator.canShare !== 'function' || navigator.canShare(payload)) {
          await navigator.share(payload);
          return;
        }
      } catch (err) {
        if (err && (err.name === 'AbortError' || err.name === 'InvalidStateError')) return;
      } finally {
        sharing = false;
      }
    }

    if (!dialog || !dialog.isConnected || typeof dialog.showModal !== 'function') {
      await copy(item);
      return;
    }

    if (headline) {
      headline.textContent = item.title;
      headline.dir = 'auto';
      if (item.lang) headline.lang = item.lang;
      else headline.removeAttribute('lang');
    }

    for (const [selector, href] of Object.entries(targets(item))) {
      const a = $(selector);
      if (a) a.href = href;
    }

    if (!dialog.open) {
      try {
        dialog.showModal();
      } catch {
        await copy(item);
      }
    }
  }

  share.destroy = () => {
    current = null;
    controller.abort();
  };

  return share;
}
