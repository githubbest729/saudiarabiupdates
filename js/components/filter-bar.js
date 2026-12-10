import { categoryLabel } from '../utils/i18n.js';

/**
 * Category chips. Buttons already exist in index.html (works before JS loads);
 * this wires clicks, keyboard arrows and translations.
 */
export function initFilterBar(nav, { onChange }) {
  const buttons = [...nav.querySelectorAll('[data-category]')];

  function setActive(category, { scroll = false } = {}) {
    for (const b of buttons) {
      const on = b.dataset.category === category;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
      if (on && scroll) b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }
  }

  function relabel() {
    for (const b of buttons) b.textContent = categoryLabel(b.dataset.category);
  }

  nav.addEventListener('click', (event) => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    setActive(button.dataset.category, { scroll: true });
    onChange(button.dataset.category);
  });

  nav.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    const rtl = document.documentElement.dir === 'rtl';
    const step = (event.key === 'ArrowRight') === !rtl ? 1 : -1;
    const next = buttons[(index + step + buttons.length) % buttons.length];
    next.focus();
    event.preventDefault();
  });

  relabel();
  return { setActive, relabel };
}
