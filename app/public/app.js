/* ===========================================================================
   app.js — the little bit of scripting the Wiki pages need:
     • "Are you sure?" questions on Delete and Cancel
     • title suggestions while typing in a search box, and going straight to
       an article when a suggestion is picked
     • the reader: keeping the address bar and tab title in step with the
       article shown, and opening links to other websites in a new tab
     • live progress bars on the Downloads page
   Everything works without it too; it only makes things smoother.
   =========================================================================== */
(function () {
  'use strict';

  // Forms with data-confirm="question" ask before they submit.
  document.addEventListener('submit', function (e) {
    var q = e.target.getAttribute && e.target.getAttribute('data-confirm');
    if (q && !window.confirm(q)) e.preventDefault();
  });

  // ---- Suggestions ----
  // Each search box (data-suggest) fills its <datalist> with article titles
  // from the chosen book. Picking one (or typing a title exactly) opens it.
  document.querySelectorAll('[data-search-form]').forEach(function (form) {
    var input = form.querySelector('[data-suggest]');
    var list = form.querySelector('datalist');
    var bookField = form.querySelector('[name="book"]');
    if (!input || !list || !bookField) return;
    var found = {};          // title → reader address, for the last suggestions
    var timer = null;
    var asked = '';
    input.addEventListener('input', function () {
      var q = input.value.trim();
      // A suggestion was picked from the list: go straight to it.
      if (found[input.value]) { window.location.href = found[input.value]; return; }
      clearTimeout(timer);
      if (q.length < 2 || q === asked) return;
      timer = setTimeout(function () {
        asked = q;
        fetch('/api/suggest?book=' + encodeURIComponent(bookField.value) + '&q=' + encodeURIComponent(q), { credentials: 'same-origin' })
          .then(function (r) { return r.json(); })
          .then(function (items) {
            found = {};
            list.textContent = '';
            items.forEach(function (s) {
              found[s.title] = s.href;
              var o = document.createElement('option');
              o.value = s.title;
              list.appendChild(o);
            });
          })
          .catch(function () {});
      }, 180);
    });
    // Enter on an exact title opens that article instead of searching.
    form.addEventListener('submit', function (e) {
      if (found[input.value]) { e.preventDefault(); window.location.href = found[input.value]; }
    });
  });

  // ---- The reader ----
  var frame = document.querySelector('[data-reader]');
  if (frame) {
    var openAlone = document.querySelector('[data-open-alone]');
    var brand = document.title.replace(/^.* - /, '');
    frame.addEventListener('load', function () {
      var doc;
      var loc;
      try { doc = frame.contentDocument; loc = frame.contentWindow.location; } catch (e) { return; }
      if (!doc || !loc) return;
      // /k/content/<book>/<path> → /read/<book>/<path> in the address bar.
      var at = loc.pathname.indexOf('/k/content/');
      if (at === 0) {
        var readUrl = '/read/' + loc.pathname.slice('/k/content/'.length) + loc.search + loc.hash;
        if (window.location.pathname + window.location.search + window.location.hash !== readUrl) history.replaceState(null, '', readUrl);
        if (openAlone) openAlone.setAttribute('href', loc.pathname + loc.search);
      }
      if (doc.title) document.title = doc.title + ' - ' + brand;
      // Links to other websites open in a new tab (the reader frame only shows this server).
      doc.querySelectorAll('a[href]').forEach(function (a) {
        var href = a.getAttribute('href') || '';
        if (/^(https?:)?\/\//i.test(href) && a.host !== window.location.host) {
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noopener noreferrer');
        }
      });
    });
  }

  // ---- Download progress ----
  // Rows with data-download are updated every 2 seconds while anything is
  // waiting or downloading; when one changes state, the page reloads.
  function fmt(n) { return n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB'; }
  var rows = document.querySelectorAll('[data-download]');
  function busy() {
    return Array.prototype.some.call(rows, function (r) { return /^(queued|downloading|checking)$/.test(r.getAttribute('data-status')); });
  }
  function poll() {
    fetch('/api/downloads', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (list) {
        var reload = false;
        list.forEach(function (d) {
          var row = document.querySelector('[data-download="' + d.id + '"]');
          if (!row) return;
          if (row.getAttribute('data-status') !== d.status) { reload = true; return; }
          if (d.status !== 'downloading') return;
          var pct = d.size ? Math.min(100, Math.floor((d.received / d.size) * 100)) : 0;
          var bar = row.querySelector('.cl-progress > i');
          var text = row.querySelector('[data-text]');
          if (bar) bar.style.width = pct + '%';
          if (text) text.textContent = pct + '% \u00b7 ' + fmt(d.received) + ' of ' + fmt(d.size) + (d.speed ? ' \u00b7 ' + fmt(d.speed) + '/s' : '');
        });
        if (reload) window.location.reload();
        else setTimeout(poll, 2000);
      })
      .catch(function () { setTimeout(poll, 5000); });
  }
  if (rows.length && busy()) setTimeout(poll, 1500);
}());
