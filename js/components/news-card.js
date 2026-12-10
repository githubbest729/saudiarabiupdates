import { t, getLang, categoryLabel } from '../utils/i18n.js';
import { relativeTime, formatKSA } from '../utils/date-ksa.js';
import { translateInBrowser, googleTranslateUrl } from '../utils/translator.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  verified: 'M12 2l2.4 2.1 3.2-.2 1 3 2.8 1.6-.9 3.1 .9 3.1-2.8 1.6-1 3-3.2-.2L12 22l-2.4-2.1-3.2.2-1-3-2.8-1.6.9-3.1-.9-3.1 2.8-1.6 1-3 3.2.2zM8.5 12.2l2.4 2.4 4.6-4.9',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  share: 'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  translate: 'M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6'
};

const CATEGORY_PLACEHOLDERS = {
  national: './assets/placeholders/national.svg',
  'vision-2030': './assets/placeholders/vision-2030.svg',
  economy: './assets/placeholders/economy.svg',
  tech: './assets/placeholders/tech.svg',
  culture: './assets/placeholders/culture.svg',
  sports: './assets/placeholders/sports.svg'
};

function safeHttpUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function svgIcon(name, { filled = false } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const d = ICONS[name];
  if (d) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', filled ? 'currentColor' : 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
  }
  return svg;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}

function externalLink(href, className) {
  const a = el('a', className);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

/** Update a bookmark button to reflect saved state. */
export function setSavedState(button, saved) {
  if (!button) return;
  const isSaved = Boolean(saved);
  button.setAttribute('aria-pressed', String(isSaved));
  button.classList.toggle('is-saved', isSaved);
  const label = isSaved ? t('saved') : t('save');
  button.setAttribute('aria-label', label);
  button.title = label;
  button.replaceChildren(svgIcon('bookmark', { filled: isSaved }));
}

/**
 * Build one story card. All text uses textContent (no innerHTML), so feed content
 * can never inject markup.
 */
export function createNewsCard(article, { saved = false, onToggleSave, onShare } = {}) {
  const item = article && typeof article === 'object' ? article : {};
  const lang = getLang();
  const articleUrl = safeHttpUrl(item.url);
  const imageUrl = safeHttpUrl(item.image);
  const articleLang = typeof item.lang === 'string' && item.lang.trim() ? item.lang.trim() : '';
  const headline = typeof item.title === 'string' ? item.title.trim() : '';
  const summaryText = typeof item.summary === 'string' ? item.summary.trim() : '';

  const sourceObj = item.source && typeof item.source === 'object' ? item.source : {};
  const sourceName = typeof sourceObj.name === 'string' && sourceObj.name.trim()
    ? sourceObj.name.trim()
    : (typeof item.source === 'string' ? item.source.trim() : '');
  const sourceVerified = Boolean(sourceObj.verified);

  const card = el('article', 'card');
  if (item.id != null) card.dataset.id = String(item.id);
  if (typeof item.category === 'string' && item.category) card.dataset.category = item.category;

  const placeholderUrl = CATEGORY_PLACEHOLDERS[item.category] || CATEGORY_PLACEHOLDERS.national;
  const media = articleUrl ? externalLink(articleUrl, 'card__media') : el('div', 'card__media');
  if (articleUrl) {
    media.tabIndex = -1;
    media.setAttribute('aria-hidden', 'true');
  }

  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';

  if (imageUrl) {
    // If a publisher blocks hotlinking or the image 404s, swap once to the local SVG.
    img.addEventListener('error', () => {
      img.addEventListener('error', () => media.remove(), { once: true });
      img.src = placeholderUrl;
    }, { once: true });
    img.src = imageUrl;
  } else {
    img.addEventListener('error', () => media.remove(), { once: true });
    img.src = placeholderUrl;
  }

  media.appendChild(img);
  card.appendChild(media);

  const body = el('div', 'card__body');

  const meta = el('div', 'card__meta');
  const source = el('span', 'source');
  if (sourceVerified) {
    const badge = el('span', 'source__badge');
    const verifiedLabel = t('verified');
    badge.title = verifiedLabel;
    badge.setAttribute('role', 'img');
    badge.setAttribute('aria-label', verifiedLabel);
    badge.appendChild(svgIcon('verified'));
    source.appendChild(badge);
  }
  if (sourceName) source.appendChild(el('span', 'source__name', sourceName));

  meta.append(source);
  const catText = item.category ? categoryLabel(item.category) : '';
  if (catText) meta.append(el('span', 'card__cat', catText));
  body.appendChild(meta);

  const title = el('h2', 'card__title');
  const titleNode = articleUrl ? externalLink(articleUrl) : el('span');
  titleNode.textContent = headline;
  // dir="auto" lets each story take the direction of its own first strong character,
  // so English stories keep correct punctuation inside the Arabic (RTL) interface and vice versa.
  if (articleLang) titleNode.lang = articleLang;
  titleNode.dir = 'auto';
  title.appendChild(titleNode);
  body.appendChild(title);

  let summaryEl = null;
  if (summaryText) {
    summaryEl = el('p', 'card__summary', summaryText);
    if (articleLang) summaryEl.lang = articleLang;
    summaryEl.dir = 'auto';
    body.appendChild(summaryEl);
  }

  const alsoNames = Array.isArray(item.alsoBy)
    ? item.alsoBy.filter((n) => typeof n === 'string' && n.trim()).map((n) => n.trim())
    : [];
  if (alsoNames.length) {
    body.appendChild(el('p', 'card__also', t('alsoBy', { names: alsoNames.join(', ') })));
  }

  const foot = el('div', 'card__foot');
  const time = document.createElement('time');
  if (typeof item.publishedAt === 'string' && !Number.isNaN(Date.parse(item.publishedAt))) {
    time.dateTime = item.publishedAt;
    const formatted = formatKSA(item.publishedAt, { lang, withZone: true });
    if (formatted) time.title = formatted;
    time.textContent = relativeTime(item.publishedAt, { lang }) || formatted || '';
  }
  foot.appendChild(time);

  const actions = el('div', 'card__actions');

  const saveBtn = el('button', 'icon-btn icon-btn--sm');
  saveBtn.type = 'button';
  setSavedState(saveBtn, saved);
  let saving = false;
  saveBtn.addEventListener('click', async () => {
    if (saving || typeof onToggleSave !== 'function') return;
    saving = true;
    saveBtn.disabled = true;
    try {
      const nowSaved = await onToggleSave(item);
      if (typeof nowSaved === 'boolean') setSavedState(saveBtn, nowSaved);
    } catch (err) {
      console.warn('[news-card] save toggle failed:', err);
    } finally {
      saving = false;
      saveBtn.disabled = false;
    }
  });
  actions.appendChild(saveBtn);

  if (headline || summaryText || articleUrl) {
    const targetLang = articleLang === 'ar' ? 'en' : 'ar';
    const translateBtn = el('button', 'icon-btn icon-btn--sm');
    translateBtn.type = 'button';
    translateBtn.title = t('translate');
    translateBtn.setAttribute('aria-label', headline ? `${t('translate')}: ${headline}` : t('translate'));
    translateBtn.appendChild(svgIcon('translate'));

    let translated = false;
    let cachedTranslation = null;
    let translating = false;

    translateBtn.addEventListener('click', async () => {
      if (translating) return;

      // Toggle back to original if already translated in-place
      if (translated) {
        titleNode.textContent = headline;
        if (articleLang) titleNode.lang = articleLang;
        if (summaryEl) {
          summaryEl.textContent = summaryText;
          if (articleLang) summaryEl.lang = articleLang;
        }
        translated = false;
        translateBtn.setAttribute('aria-pressed', 'false');
        translateBtn.title = t('translate');
        return;
      }

      // Use cached in-place translation if available
      if (cachedTranslation) {
        titleNode.textContent = cachedTranslation.title;
        titleNode.lang = targetLang;
        if (summaryEl && cachedTranslation.summary) {
          summaryEl.textContent = cachedTranslation.summary;
          summaryEl.lang = targetLang;
        }
        translated = true;
        translateBtn.setAttribute('aria-pressed', 'true');
        translateBtn.title = t('showOriginal');
        return;
      }

      // Try local on-device translation first (desktop Chrome/Edge)
      translating = true;
      translateBtn.disabled = true;
      translateBtn.title = t('translating');

      try {
        const [trTitle, trSummary] = await Promise.all([
          headline
            ? translateInBrowser(headline, { sourceLang: articleLang || 'en', targetLang })
            : Promise.resolve(''),
          summaryText
            ? translateInBrowser(summaryText, { sourceLang: articleLang || 'en', targetLang })
            : Promise.resolve('')
        ]);

        if (trTitle) {
          cachedTranslation = { title: trTitle, summary: trSummary || summaryText };
          titleNode.textContent = cachedTranslation.title;
          titleNode.lang = targetLang;
          if (summaryEl && cachedTranslation.summary) {
            summaryEl.textContent = cachedTranslation.summary;
            summaryEl.lang = targetLang;
          }
          translated = true;
          translateBtn.setAttribute('aria-pressed', 'true');
          translateBtn.title = t('showOriginal');
          return;
        }

        // Fallback for mobile, Safari, Firefox: open Google Translate web viewer
        if (articleUrl) {
          window.open(googleTranslateUrl(articleUrl, targetLang), '_blank', 'noopener,noreferrer');
        }
      } finally {
        translating = false;
        translateBtn.disabled = false;
        if (!translated) translateBtn.title = t('translate');
      }
    });

    actions.appendChild(translateBtn);
  }

  if (articleUrl) {
    const shareBtn = el('button', 'icon-btn icon-btn--sm');
    shareBtn.type = 'button';
    const shareLabel = t('share');
    shareBtn.title = shareLabel;
    shareBtn.setAttribute('aria-label', headline ? `${shareLabel}: ${headline}` : shareLabel);
    shareBtn.appendChild(svgIcon('share'));
    shareBtn.addEventListener('click', () => {
      try {
        onShare?.(item);
      } catch (err) {
        console.warn('[news-card] share failed:', err);
      }
    });

    const readLabel = t('readAt', { source: sourceName || articleUrl });
    const read = externalLink(articleUrl, 'icon-btn icon-btn--sm');
    read.title = readLabel;
    read.setAttribute('aria-label', readLabel);
    read.appendChild(svgIcon('external'));

    actions.append(shareBtn, read);
  }

  foot.appendChild(actions);
  body.appendChild(foot);
  card.appendChild(body);
  return card;
}

/** Replace the feed contents with cards for `articles`. */
export function renderFeed(container, articles, { isSaved, onToggleSave, onShare } = {}) {
  if (!container) return;
  const fragment = document.createDocumentFragment();
  if (Array.isArray(articles)) {
    for (const article of articles) {
      if (!article || typeof article !== 'object') continue;
      const saved = typeof isSaved === 'function' ? Boolean(isSaved(article.id)) : false;
      fragment.appendChild(createNewsCard(article, { saved, onToggleSave, onShare }));
    }
  }
  container.replaceChildren(fragment);
  container.setAttribute('aria-busy', 'false');
}
