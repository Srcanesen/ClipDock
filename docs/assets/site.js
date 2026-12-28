(function () {
  var THEME_KEY = 'clipdock-site-theme';
  var root = document.documentElement;
  var mqTheme = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  var mqMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function resolveInitialTheme() {
    var param = new URLSearchParams(window.location.search).get('theme');
    if (param === 'dark' || param === 'light') return param;
    try {
      var saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (_) {}
    if (mqTheme && mqTheme.matches) return 'light';
    return 'dark';
  }

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    var btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.textContent = theme === 'dark' ? 'Light' : 'Dark';
      btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    }
  }

  applyTheme(resolveInitialTheme());

  window.addEventListener('DOMContentLoaded', function () {
    applyTheme(root.getAttribute('data-theme') || 'dark');

    var btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.addEventListener('click', function () {
        var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
      });
    }

    if (mqTheme && mqTheme.addEventListener) {
      mqTheme.addEventListener('change', function (e) {
        var param = new URLSearchParams(window.location.search).get('theme');
        if (param === 'dark' || param === 'light') return;
        try {
          if (localStorage.getItem(THEME_KEY)) return;
        } catch (_) {}
        applyTheme(e.matches ? 'light' : 'dark');
      });
    }

    // Reduced-motion video handling
    var video = document.getElementById('demo-video');
    function syncMotion() {
      if (!video) return;
      if (mqMotion && mqMotion.matches) {
        video.removeAttribute('autoplay');
        video.pause();
        video.controls = true;
      } else {
        video.controls = false;
        video.muted = true;
        video.setAttribute('autoplay', '');
        var p = video.play();
        if (p && p.catch) p.catch(function () {});
      }
    }
    syncMotion();
    if (mqMotion && mqMotion.addEventListener) {
      mqMotion.addEventListener('change', syncMotion);
    }

    // OS tabs
    var tabs = document.querySelectorAll('.os-tab');
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var os = tab.getAttribute('data-os');
        tabs.forEach(function (t) { t.setAttribute('aria-selected', t === tab ? 'true' : 'false'); });
        document.querySelectorAll('.os-pane').forEach(function (pane) {
          pane.hidden = pane.getAttribute('data-os-pane') !== os;
        });
      });
    });

    // Copy buttons
    document.querySelectorAll('.copy-btn').forEach(function (cbtn) {
      cbtn.addEventListener('click', function () {
        var txt = cbtn.getAttribute('data-copy') || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).catch(function () {});
        }
        cbtn.textContent = 'Copied';
        setTimeout(function () { cbtn.textContent = 'Copy'; }, 1400);
      });
    });
  });
})();
