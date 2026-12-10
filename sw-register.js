/* Service worker registration with update detection (classic script, loaded with defer). */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;

  var isLocalhost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (location.protocol !== 'https:' && !isLocalhost) return;

  var boundControllerChange = false;
  var boundMessage = false;
  var boundVisibility = false;
  var pollTimer = null;

  function showUpdateToast(worker) {
    if (!worker) return;
    var toast = document.getElementById('update-toast');
    var button = document.getElementById('update-reload');
    if (!toast || !button) return;

    button.disabled = false;
    toast.hidden = false;
    button.onclick = function () {
      button.disabled = true;
      try {
        worker.postMessage({ type: 'SKIP_WAITING' });
      } catch (err) {
        console.warn('[sw] skipWaiting failed:', err);
        button.disabled = false;
      }
    };
  }

  function watchInstalling(installing) {
    if (!installing) return;
    installing.addEventListener('statechange', function () {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        showUpdateToast(installing);
      }
    });
  }

  window.addEventListener('load', function () {
    navigator.serviceWorker
      .register('./service-worker.js', { scope: './', updateViaCache: 'none' })
      .then(function (registration) {
        // An update downloaded in a previous visit and is waiting.
        if (registration.waiting && navigator.serviceWorker.controller) {
          showUpdateToast(registration.waiting);
        }
        if (registration.installing) {
          watchInstalling(registration.installing);
        }

        registration.addEventListener('updatefound', function () {
          watchInstalling(registration.installing);
        });

        // Reload once when the new worker takes over.
        if (!boundControllerChange) {
          boundControllerChange = true;
          var reloading = false;
          navigator.serviceWorker.addEventListener('controllerchange', function () {
            if (reloading) return;
            reloading = true;
            location.reload();
          });
        }

        // Worker -> page messages (e.g. fresh news data available).
        if (!boundMessage) {
          boundMessage = true;
          navigator.serviceWorker.addEventListener('message', function (event) {
            if (event.data && event.data.type === 'DATA_UPDATED') {
              window.dispatchEvent(new CustomEvent('ksa:data-updated', { detail: event.data }));
            }
          });
        }

        // Check for updates hourly and whenever the tab becomes visible again.
        if (pollTimer == null) {
          pollTimer = setInterval(function () {
            registration.update().catch(function () {});
          }, 60 * 60 * 1000);
        }
        if (!boundVisibility) {
          boundVisibility = true;
          document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') {
              registration.update().catch(function () {});
            }
          });
        }
      })
      .catch(function (error) {
        console.warn('[sw] registration failed:', error);
      });
  });
})();
