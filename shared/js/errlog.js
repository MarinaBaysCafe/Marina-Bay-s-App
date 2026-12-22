/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* A small error log kept ON THIS PHONE ONLY. It catches script errors and failed promises, keeps the last 100 lines (never more than about 50 KB),
   and is shown in Settings with Copy, Download and Clear. It is never sent to the cloud, never put in a backup, and it never stops the app:
   every step is wrapped, and if the phone cannot save a line the line is dropped. It writes only when an error happens, never when the app reads.
   The same error twice in a row is counted, not repeated. At most 20 new lines a minute, so one broken loop cannot fill the storage. */
(function () {
  if (window.MBErrLog) return;
  var KEY = 'marinabays_errlog_v1', MAX_LINES = 100, MAX_BYTES = 50000, MAX_PER_MIN = 20;
  var stamps = [];
  function load() { try { var a = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function save(a) {
    try {
      while (a.length > MAX_LINES) a.shift();
      var s = JSON.stringify(a);
      while (s.length > MAX_BYTES && a.length > 1) { a.shift(); s = JSON.stringify(a); }
      localStorage.setItem(KEY, s);
      return true;
    } catch (e) { return false; }
  }
  function clip(x, n) { x = String(x == null ? '' : x); return x.length > n ? x.slice(0, n) + '...' : x; }
  function page() { try { return clip((location.pathname || '').replace(/^.*\/apps\//, '').replace(/\/?index\.html$/, '').replace(/\/+$/, '') || 'home', 40); } catch (e) { return ''; } }
  function ver() { try { return window.MBVersion ? window.MBVersion.label : ''; } catch (e) { return ''; } }
  function add(kind, msg, where, stack) {
    try {
      msg = clip(msg, 300);
      if (!msg || /ResizeObserver loop/.test(msg)) return;
      var n = Date.now(), a = load(), last = a[a.length - 1];
      if (last && last.msg === msg && last.where === clip(where, 120) && n - last.t < 60000) { last.n = (last.n || 1) + 1; last.t = n; save(a); return; }
      stamps = stamps.filter(function (t) { return n - t < 60000; });
      if (stamps.length >= MAX_PER_MIN) return;
      stamps.push(n);
      a.push({ t: n, kind: kind, msg: msg, where: clip(where, 120), page: page(), ver: ver(), stack: clip(stack, 400), n: 1 });
      save(a);
    } catch (e) {}
  }
  window.addEventListener('error', function (ev) {
    try {
      if (!ev || (ev.target && ev.target !== window && !ev.message)) return;      // a picture or file that did not load is not a script error
      add('error', ev.message || 'Script error', (ev.filename || '').replace(/^.*\/shared\//, 'shared/').replace(/^.*\/apps\//, 'apps/') + (ev.lineno ? ':' + ev.lineno : ''), ev.error && ev.error.stack);
    } catch (e) {}
  });
  window.addEventListener('unhandledrejection', function (ev) {
    try { var r = ev && ev.reason; add('promise', (r && r.message) || r || 'Promise failed', '', r && r.stack); } catch (e) {}
  });
  function when(t) { try { return new Date(t).toLocaleString('en-PH', { timeZone: 'Asia/Manila', hour12: false }); } catch (e) { return String(t); } }
  window.MBErrLog = {
    key: KEY,
    list: function () { return load().slice().reverse(); },     // newest first
    count: function () { return load().length; },
    log: function (msg, where) { add('note', msg, where || '', ''); },
    clear: function () { try { localStorage.removeItem(KEY); return true; } catch (e) { return false; } },
    text: function () {
      var rows = load().slice().reverse().map(function (r) {
        return when(r.t) + (r.n > 1 ? '  (x' + r.n + ')' : '') + '  ' + r.kind + '  ' + r.msg + (r.where ? '  at ' + r.where : '') + (r.page ? '  page ' + r.page : '') + (r.ver ? '  ' + r.ver : '') + (r.stack ? '\n    ' + r.stack.replace(/\n/g, '\n    ') : '');
      });
      return "Marina Bay's Cafe error log\n" + rows.length + ' lines, newest first\n\n' + rows.join('\n');
    },
    when: when
  };
})();
