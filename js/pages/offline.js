(function () {
  var status = document.getElementById('status');
  var retry = document.getElementById('retry');
  if (retry) {
    retry.addEventListener('click', function () {
      if (navigator.onLine) {
        location.replace('/');
      } else if (status) {
        status.textContent = 'Still offline. We will reconnect automatically.';
      }
    });
  }
  window.addEventListener('online', function () {
    location.replace('/');
  });
})();
