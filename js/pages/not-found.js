(function () {
  'use strict';

  var MAX_LENGTH = 180;

  function safeDecode(value) {
    try {
      return decodeURI(value);
    } catch (_err) {
      return value;
    }
  }

  function formatPath() {
    var raw = (window.location.pathname || '') + (window.location.search || '');
    if (!raw) return '';

    // Decode readable UTF-8/Arabic paths safely and strip control or bidi-override characters.
    var clean = safeDecode(raw).replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, '');

    if (clean.length > MAX_LENGTH) {
      return clean.slice(0, MAX_LENGTH - 1) + '…';
    }
    return clean;
  }

  function renderPath() {
    var el = document.getElementById('path');
    if (!el) return;

    var displayPath = formatPath();
    if (!displayPath) {
      el.hidden = true;
      return;
    }

    el.dir = 'ltr';
    el.textContent = displayPath;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderPath, { once: true });
  } else {
    renderPath();
  }
})();
