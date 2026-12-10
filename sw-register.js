/* Service worker registration with update detection (classic script, loaded with defer). */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;

  var isLocalhost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (location.protocol !== 'https:' && !isLocalhost) return;

  function showUpdateToast(worker) {
    var toast = document.getElementById('update-toast');
    var button = document.getElementById('update-reload');
    if (!toast || !button) return;
    toast.hidden = false;
    button.onclick = function () {
      button.disabled = true;
      worker.postMessage({ type: 'SKIP_WAITING' });
    };
  }

  window.addEventListener('load', function () {
    navigator.serviceWorker
      .register('/service-worker.js', { scope: '/', updateViaCache: 'none' })
      .then(function (registration) {
        // An update downloaded in a previous visit and is waiting.
        if (registration.waiting && navigator.serviceWorker.controller) {
          showUpdateToast(registration.waiting);
        }

        registration.addEventListener('updatefound', function () {
          var installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', function () {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdateToast(installing);
            }
          });
        });

        // Reload once when the new worker takes over.
        var reloading = false;
        navigator.serviceWorker.addEventListener('controllerchange', function () {
          if (reloading) return;
          reloading = true;
          location.reload();
        });

        // Worker -> page messages (e.g. fresh news data available).
        navigator.serviceWorker.addEventListener('message', function (event) {
          if (event.data && event.data.type === 'DATA_UPDATED') {
            window.dispatchEvent(new CustomEvent('ksa:data-updated', { detail: event.data }));
          }
        });

        // Check for updates hourly and whenever the tab becomes visible again.
        setInterval(function () { registration.update().catch(function () {}); }, 60 * 60 * 1000);
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') registration.update().catch(function () {});
        });
      })
      .catch(function (error) {
        console.warn('[sw] registration failed:', error);
      });
  });
})();
