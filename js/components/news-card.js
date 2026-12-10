import { t, getLang, categoryLabel } from '../utils/i18n.js';
import { relativeTime, formatKSA } from '../utils/date-ksa.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  verified: 'M12 2l2.4 2.1 3.2-.2 1 3 2.8 1.6-.9 3.1 .9 3.1-2.8 1.6-1 3-3.2-.2L12 22l-2.4-2.1-3.2.2-1-3-2.8-1.6.9-3.1-.9-3.1 2.8-1.6 1-3 3.2.2zM8.5 12.2l2.4 2.4 4.6-4.9',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  share: 'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'
};

function svgIcon(name, { filled = false } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name]);
  path.setAttribute('fill', filled ? 'currentColor' : 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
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
  button.setAttribute('aria-pressed', String(saved));
  button.classList.toggle('is-saved', saved);
  const label = saved ? t('saved') : t('save');
  button.setAttribute('aria-label', label);
  button.title = label;
  button.replaceChildren(svgIcon('bookmark', { filled: saved }));
}

/**
 * Build one story card. All text uses textContent (no innerHTML), so feed content
 * can never inject markup.
 */
export function createNewsCard(article, { saved = false, onToggleSave, onShare } = {}) {
  const lang = getLang();
  const card = el('article', 'card');
  card.dataset.id = article.id;
  card.dataset.category = article.category;

  if (article.image) {
    const media = externalLink(article.url, 'card__media');
    media.tabIndex = -1;
    media.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img');
    img.src = article.image;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => media.remove(), { once: true });
    media.appendChild(img);
    card.appendChild(media);
  }

  const body = el('div', 'card__body');

  const meta = el('div', 'card__meta');
  const source = el('span', 'source');
  if (article.source.verified) {
    const badge = el('span', 'source__badge');
    badge.title = t('verified');
    badge.setAttribute('role', 'img');
    badge.setAttribute('aria-label', t('verified'));
    badge.appendChild(svgIcon('verified'));
    source.appendChild(badge);
  }
  source.appendChild(el('span', 'source__name', article.source.name));
  meta.append(source, el('span', 'card__cat', categoryLabel(article.category)));
  body.appendChild(meta);

  const title = el('h2', 'card__title');
  const titleLink = externalLink(article.url);
  titleLink.textContent = article.title;
  // dir="auto" lets each story take the direction of its own first strong character,
  // so English stories keep correct punctuation inside the Arabic (RTL) interface and vice versa.
  titleLink.lang = article.lang;
  titleLink.dir = 'auto';
  title.appendChild(titleLink);
  body.appendChild(title);

  if (article.summary) {
    const summary = el('p', 'card__summary', article.summary);
    summary.lang = article.lang;
    summary.dir = 'auto';
    body.appendChild(summary);
  }

  if (article.alsoBy && article.alsoBy.length) {
    body.appendChild(el('p', 'card__also', t('alsoBy', { names: article.alsoBy.join(', ') })));
  }

  const foot = el('div', 'card__foot');
  const time = document.createElement('time');
  time.dateTime = article.publishedAt;
  time.title = formatKSA(article.publishedAt, { lang, withZone: true });
  time.textContent = relativeTime(article.publishedAt, { lang });
  foot.appendChild(time);

  const actions = el('div', 'card__actions');

  const saveBtn = el('button', 'icon-btn icon-btn--sm');
  saveBtn.type = 'button';
  setSavedState(saveBtn, saved);
  saveBtn.addEventListener('click', async () => {
    const nowSaved = await onToggleSave?.(article);
    if (typeof nowSaved === 'boolean') setSavedState(saveBtn, nowSaved);
  });

  const shareBtn = el('button', 'icon-btn icon-btn--sm');
  shareBtn.type = 'button';
  shareBtn.title = t('share');
  shareBtn.setAttribute('aria-label', `${t('share')}: ${article.title}`);
  shareBtn.appendChild(svgIcon('share'));
  shareBtn.addEventListener('click', () => onShare?.(article));

  const read = externalLink(article.url, 'icon-btn icon-btn--sm');
  read.title = t('readAt', { source: article.source.name });
  read.setAttribute('aria-label', t('readAt', { source: article.source.name }));
  read.appendChild(svgIcon('external'));

  actions.append(saveBtn, shareBtn, read);
  foot.appendChild(actions);
  body.appendChild(foot);
  card.appendChild(body);
  return card;
}

/** Replace the feed contents with cards for `articles`. */
export function renderFeed(container, articles, { isSaved, onToggleSave, onShare }) {
  const fragment = document.createDocumentFragment();
  for (const article of articles) {
    fragment.appendChild(createNewsCard(article, { saved: isSaved(article.id), onToggleSave, onShare }));
  }
  container.replaceChildren(fragment);
  container.setAttribute('aria-busy', 'false');
}
