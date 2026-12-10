// Hand off to the app once the splash is ready; the <meta http-equiv="refresh"> is the no-JS safety net.
window.addEventListener('load', function () {
  setTimeout(function () {
    location.replace('/');
  }, 600);
});
