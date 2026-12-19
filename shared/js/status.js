/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved.
   The sync status chip (Phase 4): "Online · all saved", "Online · 3 waiting", "Offline · 12 waiting", "Sync problem · 3 waiting, trying again in 40 s",
   "Paused (free limit) · 5 waiting". It only reads the status the cloud code already keeps, so it costs no reads or writes.
   Tapping it asks for a sync now. A phone that is not signed in to cloud sync shows nothing. */
(function () {
  /* Only orders and shift reports are counted, and the answer is kept for 20 seconds unless the phone just went online or offline or the chip was tapped:
     counting changes in every list is slow on a phone with many orders and must never slow the till. */
  var cache = { t: 0, d: null };
  function describe(force) {
    if (!force && cache.d && Date.now() - cache.t < 20000) return cache.d;
    var d = compute(); cache = { t: Date.now(), d: d }; return d;
  }
  function compute() {
    var C = window.MBCloud, s = null, total = 0, bo = { waiting: 0, nextAt: 0 };
    try { s = C && C.configured ? C.status() : null; if (s && s.user) { var p = C.pending(['sales', 'shifts']); Object.keys(p).forEach(function (k) { total += p[k] || 0; }); } if (C && C.backoff) bo = C.backoff(); } catch (e) { s = null; }
    if (!s || !s.user) return { show: false };
    var off = false; try { off = typeof navigator !== 'undefined' && navigator.onLine === false; } catch (e) {}
    var w = total ? ' · ' + total + ' waiting' : '';
    if (s.paused) return { show: true, level: 'bad', text: 'Paused (free limit used)' + w + '. Selling goes on.', total: total };
    if (off || s.state === 'offline') return { show: true, level: total ? 'bad' : 'wait', text: 'Offline' + w, total: total };
    if (s.state === 'error') { var secs = bo.nextAt ? Math.max(1, Math.round((bo.nextAt - Date.now()) / 1000)) : 0; return { show: true, level: 'bad', text: 'Sync problem' + w + (secs ? ', trying again in ' + (secs >= 90 ? Math.round(secs / 60) + ' min' : secs + ' s') : ''), total: total }; }
    if (total) return { show: true, level: 'wait', text: 'Online' + w, total: total };
    return { show: true, level: 'ok', text: s.state === 'syncing' ? 'Online · syncing' : 'Online · all saved', total: 0 };
  }
  function paint(el, force) { if (!el) return; var d = describe(force); if (!d.show) { el.hidden = true; return d; } el.hidden = false; el.textContent = d.text; el.className = 'syncchip ' + d.level; el.setAttribute('role', 'status'); return d; }
  function mount(el) {
    if (!el) return function () {};
    var t = setInterval(function () { paint(el); }, 5000); paint(el);
    function again() { paint(el, true); } window.addEventListener('online', again); window.addEventListener('offline', again);
    el.style.cursor = 'pointer'; el.onclick = function () { try { if (window.MBCloud && window.MBCloud.syncNow) window.MBCloud.syncNow(); } catch (e) {} setTimeout(again, 600); };
    return function () { clearInterval(t); };
  }
  window.MBStatus = { describe: describe, paint: paint, mount: mount };
})();
