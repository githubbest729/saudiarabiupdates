// Hand off to the app once the splash is ready; the <meta http-equiv="refresh"> is the no-JS safety net.
(function () {
  'use strict';

  var redirected = false;
  var reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var HANDOFF_DELAY_MS = reducedMotion ? 150 : 600;
  var MAX_WAIT_MS = 3000;

  function resolveTargetUrl() {
    try {
      var target = new URL('./', window.location.href);
      target.search = window.location.search;
      target.hash = window.location.hash;
      return target.href;
    } catch (_err) {
      return '/saudiarabiupdates/';
    }
  }

  function redirect() {
    if (redirected) return;
    var target = resolveTargetUrl();
    // Guard against an accidental reload loop if this script is ever loaded on index.html.
    if (target === window.location.href) return;
    redirected = true;
    try {
      window.location.replace(target);
    } catch (_err) {
      window.location.href = target;
    }
  }

  var safetyTimer = window.setTimeout(redirect, MAX_WAIT_MS);

  function scheduleRedirect() {
    window.clearTimeout(safetyTimer);
    window.setTimeout(redirect, HANDOFF_DELAY_MS);
  }

  if (document.readyState === 'complete') {
    scheduleRedirect();
  } else {
    window.addEventListener('load', scheduleRedirect, { once: true });
  }
})();
