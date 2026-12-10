import { categoryLabel } from '../utils/i18n.js';

const NOOP = () => {};

/**
 * Category & language chips. Buttons already exist in index.html (works before JS loads);
 * this wires clicks, keyboard navigation, and translations.
 */
export function initFilterBar(nav, { onChange = NOOP, onLangChange = NOOP } = {}) {
  if (!nav) {
    return { setActive: NOOP, setLang: NOOP, getLang: () => 'all', relabel: NOOP, destroy: NOOP };
  }

  const buttons = [...nav.querySelectorAll('button[data-category]')];
  if (!buttons.length) {
    return { setActive: NOOP, setLang: NOOP, getLang: () => 'all', relabel: NOOP, destroy: NOOP };
  }

  const scope = nav.parentElement || document;
  const langGroup = scope.querySelector('[data-lang-filter]') || document.querySelector('[data-lang-filter]');
  const langButtons = langGroup ? [...langGroup.querySelectorAll('button[data-article-lang]')] : [];

  const controller = new AbortController();
  const { signal } = controller;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  let current = buttons.find((b) => b.classList.contains('is-active'))?.dataset.category ?? buttons[0].dataset.category;
  let activeLang = langButtons.find((b) => b.classList.contains('is-active'))?.dataset.articleLang ?? 'all';

  function resolveCategory(category) {
    if (buttons.some((b) => b.dataset.category === category)) return category;
    return buttons.find((b) => b.dataset.category === 'all')?.dataset.category ?? buttons[0].dataset.category;
  }

  function resolveLang(lang) {
    return lang === 'en' || lang === 'ar' ? lang : 'all';
  }

  function setActive(category, { scroll = false } = {}) {
    const target = resolveCategory(category);
    current = target;

    for (const b of buttons) {
      const on = b.dataset.category === target;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
      if (on && scroll) {
        b.scrollIntoView({
          block: 'nearest',
          inline: 'center',
          behavior: reducedMotion?.matches ? 'auto' : 'smooth'
        });
      }
    }
  }

  function setLang(lang, { notify = false } = {}) {
    const target = resolveLang(lang);
    activeLang = target;

    for (const btn of langButtons) {
      const on = btn.dataset.articleLang === target;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    }

    if (notify) {
      if (typeof onLangChange === 'function') onLangChange(activeLang);
      if (typeof onChange === 'function') onChange(current, { category: current, lang: activeLang });
    }
  }

  function relabel() {
    for (const b of buttons) {
      const label = categoryLabel(b.dataset.category);
      if (label) b.textContent = label;
    }
  }

  nav.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('button[data-category]');
    if (!button || !nav.contains(button)) return;

    const category = button.dataset.category;
    if (category === current) return;

    setActive(category, { scroll: true });
    if (typeof onChange === 'function') onChange(current, { category: current, lang: activeLang });
  }, { signal });

  for (const btn of langButtons) {
    btn.addEventListener('click', () => {
      const next = resolveLang(btn.dataset.articleLang);
      if (next === activeLang) return;
      setLang(next, { notify: true });
    }, { signal });
  }

  nav.addEventListener('keydown', (event) => {
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;

    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const rtl = getComputedStyle(nav).direction === 'rtl';
      const step = (event.key === 'ArrowRight') === !rtl ? 1 : -1;
      nextIndex = (index + step + buttons.length) % buttons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = buttons.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    const next = buttons[nextIndex];
    next.focus();
    next.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: reducedMotion?.matches ? 'auto' : 'smooth'
    });
  }, { signal });

  relabel();
  setActive(current);
  setLang(activeLang);

  return {
    setActive,
    setLang,
    getLang: () => activeLang,
    relabel,
    destroy: () => controller.abort()
  };
}
