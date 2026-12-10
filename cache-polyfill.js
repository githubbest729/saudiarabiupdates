/*
 * Lightweight compatibility layer for older browsers and WebViews.
 * Safe to load in a window or a service worker (classic script, no modules).
 *  - Cache.prototype.add / addAll (very old Chrome, some embedded engines)
 *  - Promise.allSettled (Safari < 13)
 *  - a no-op `caches` stub so feature checks never throw on http:// or private modes
 */
(function (global) {
  'use strict';

  if (typeof Promise !== 'undefined' && !Promise.allSettled) {
    Promise.allSettled = function (items) {
      return Promise.all(
        Array.prototype.map.call(items, function (item) {
          return Promise.resolve(item).then(
            function (value) { return { status: 'fulfilled', value: value }; },
            function (reason) { return { status: 'rejected', reason: reason }; }
          );
        })
      );
    };
  }

  if (typeof Cache !== 'undefined') {
    if (!Cache.prototype.add) {
      Cache.prototype.add = function add(request) {
        return this.addAll([request]);
      };
    }
    if (!Cache.prototype.addAll) {
      Cache.prototype.addAll = function addAll(requests) {
        var cache = this;
        return Promise.all(
          requests.map(function (request) {
            var req = request instanceof Request ? request : new Request(request);
            return fetch(req.clone()).then(function (response) {
              if (!response.ok) throw new TypeError('Bad response status for ' + req.url);
              return cache.put(req, response);
            });
          })
        ).then(function () { return undefined; });
      };
    }
  }

  if (!('caches' in global) && typeof global.window !== 'undefined') {
    var empty = Promise.resolve(undefined);
    global.caches = {
      open: function () {
        return Promise.resolve({
          match: function () { return empty; },
          put: function () { return empty; },
          add: function () { return empty; },
          addAll: function () { return empty; },
          delete: function () { return Promise.resolve(false); },
          keys: function () { return Promise.resolve([]); }
        });
      },
      match: function () { return empty; },
      keys: function () { return Promise.resolve([]); },
      delete: function () { return Promise.resolve(false); },
      has: function () { return Promise.resolve(false); },
      __polyfilled: true
    };
  }
})(typeof self !== 'undefined' ? self : this);
