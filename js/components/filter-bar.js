import { categoryLabel } from '../utils/i18n.js';

const NOOP = () => {};

/**
 * Category chips. Buttons already exist in index.html (works before JS loads);
 * this wires clicks, keyboard navigation, and translations.
 */
export function initFilterBar(nav, { onChange = NOOP } = {}) {
  if (!nav) {
    return { setActive: NOOP, relabel: NOOP, destroy: NOOP };
  }

  const buttons = [...nav.querySelectorAll('button[data-category]')];
  if (!buttons.length) {
    return { setActive: NOOP, relabel: NOOP, destroy: NOOP };
  }

  const controller = new AbortController();
  const { signal } = controller;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let current = buttons.find((b) => b.classList.contains('is-active'))?.dataset.category ?? buttons[0].dataset.category;

  function resolveCategory(category) {
    if (buttons.some((b) => b.dataset.category === category)) return category;
    return buttons.find((b) => b.dataset.category === 'all')?.dataset.category ?? buttons[0].dataset.category;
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
    if (typeof onChange === 'function') onChange(category);
  }, { signal });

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

  return {
    setActive,
    relabel,
    destroy: () => controller.abort()
  };
}
