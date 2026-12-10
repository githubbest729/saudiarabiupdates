(function () {
  'use strict';

  var PROBE_TIMEOUT_MS = 5000;
  var FALLBACK_HOME = '/saudiarabiupdates/';

  function resolveHomeUrl() {
    var homeLink = document.getElementById('home');
    var rawHref = homeLink ? homeLink.getAttribute('href') : '';
    if (rawHref && rawHref !== '/') {
      try {
        return new URL(rawHref, window.location.href).href;
      } catch (_err) {
        /* fall through */
      }
    }
    try {
      return new URL('./', window.location.href).href;
    } catch (_err) {
      return FALLBACK_HOME;
    }
  }

  function resolveReturnUrl() {
    var path = window.location.pathname || '';
    if (/\/offline\.html$/i.test(path)) {
      return resolveHomeUrl();
    }
    return window.location.href;
  }

  function init() {
    var status = document.getElementById('status');
    var retry = document.getElementById('retry');
    var checking = false;
    var redirecting = false;
    var activeController = null;
    var activeTimer = null;

    function setStatus(message) {
      if (status) status.textContent = message;
    }

    function setBusy(busy) {
      checking = busy;
      if (retry) {
        retry.disabled = busy;
        retry.setAttribute('aria-busy', String(busy));
      }
    }

    function cancelProbe() {
      if (activeTimer !== null) {
        window.clearTimeout(activeTimer);
        activeTimer = null;
      }
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
    }

    function navigateBack() {
      if (redirecting) return;
      redirecting = true;
      cancelProbe();

      var target = resolveReturnUrl();
      try {
        if (target === window.location.href) {
          window.location.reload();
        } else {
          window.location.replace(target);
        }
      } catch (_err) {
        window.location.href = target;
      }
    }

    function probeConnection() {
      if (navigator.onLine === false) {
        return Promise.resolve(false);
      }
      if (typeof window.fetch !== 'function') {
        return Promise.resolve(true);
      }

      cancelProbe();

      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      activeController = controller;

      var options = {
        method: 'HEAD',
        cache: 'no-store',
        credentials: 'same-origin'
      };
      if (controller) {
        options.signal = controller.signal;
        activeTimer = window.setTimeout(function () {
          controller.abort();
        }, PROBE_TIMEOUT_MS);
      }

      // HEAD bypasses typical GET-only service worker caches to verify real server reachability.
      return window
        .fetch(resolveHomeUrl(), options)
        .then(function (response) {
          return Boolean(response && (response.ok || response.status === 304 || response.status === 405));
        })
        .catch(function () {
          return false;
        })
        .finally(function () {
          if (activeController === controller) {
            if (activeTimer !== null) {
              window.clearTimeout(activeTimer);
              activeTimer = null;
            }
            activeController = null;
          }
        });
    }

    function attemptReconnect(manual) {
      if (checking || redirecting) return;

      if (navigator.onLine === false) {
        if (manual) {
          setStatus('Still offline. We will reconnect automatically when your connection returns.');
        }
        return;
      }

      setBusy(true);
      if (manual) setStatus('Checking connection...');

      probeConnection().then(function (reachable) {
        if (reachable) {
          setStatus('Connection restored. Reloading...');
          navigateBack();
          return;
        }
        setBusy(false);
        if (manual) {
          setStatus('Still offline. We will reconnect automatically when your connection returns.');
        }
      });
    }

    if (retry) {
      retry.addEventListener('click', function () {
        attemptReconnect(true);
      });
    }

    window.addEventListener('online', function () {
      attemptReconnect(false);
    });

    window.addEventListener('offline', function () {
      cancelProbe();
      setBusy(false);
      setStatus('Connection lost. Waiting to reconnect...');
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        attemptReconnect(false);
      }
    });

    window.addEventListener('pagehide', cancelProbe);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
