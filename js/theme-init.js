/*
 * Runs before first paint (classic, synchronous script in <head>) so the saved
 * theme and language are applied without a flash. Kept as an external file so
 * the Content-Security-Policy can stay at script-src 'self'.
 */
(function () {
  try {
    var theme = localStorage.getItem('ksa.theme');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    var lang = localStorage.getItem('ksa.lang');
    if (lang === 'ar') {
      document.documentElement.lang = 'ar-SA';
      document.documentElement.dir = 'rtl';
    }
  } catch (e) {
    /* storage unavailable: keep defaults */
  }
})();
