import { t } from '../utils/i18n.js';

/**
 * Share a story. Uses the native Web Share API where available (mobile, Safari,
 * Edge) and falls back to a dialog with WhatsApp / Telegram / X / Facebook /
 * LinkedIn links and a copy button.
 * Returns share(article) and share is a no-op if the dialog is missing.
 */
export function initShareModal({ dialog, toast }) {
  const $ = (id) => dialog?.querySelector(id);
  const headline = $('#share-headline');
  const copyBtn = $('#share-copy');
  let current = null;

  function targets(article) {
    const url = encodeURIComponent(article.url);
    const text = encodeURIComponent(`${article.title} - ${article.source.name}`);
    return {
      '#share-whatsapp': `https://wa.me/?text=${text}%20${url}`,
      '#share-telegram': `https://t.me/share/url?url=${url}&text=${text}`,
      '#share-x': `https://twitter.com/intent/tweet?text=${text}&url=${url}`,
      '#share-facebook': `https://www.facebook.com/sharer/sharer.php?u=${url}`,
      '#share-linkedin': `https://www.linkedin.com/sharing/share-offsite/?url=${url}`
    };
  }

  async function copy(article) {
    try {
      await navigator.clipboard.writeText(article.url);
      toast?.(t('copied'));
    } catch {
      window.prompt(t('copyLink'), article.url);
    }
  }

  copyBtn?.addEventListener('click', () => current && copy(current));

  return async function share(article) {
    current = article;
    if (navigator.share) {
      try {
        await navigator.share({
          title: article.title,
          text: `${article.title} - ${article.source.name}`,
          url: article.url
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return; // user closed the sheet
      }
    }
    if (!dialog || typeof dialog.showModal !== 'function') {
      await copy(article);
      return;
    }
    if (headline) headline.textContent = article.title;
    for (const [selector, href] of Object.entries(targets(article))) {
      const a = $(selector);
      if (a) a.href = href;
    }
    if (!dialog.open) dialog.showModal();
  };
}
