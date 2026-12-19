/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved.
   Order storage in IndexedDB (Phase 4). The 5 MB localStorage limit fills at about 6,000 orders; IndexedDB does not.
   It is OFF until a manager moves a phone to it from the Data page. Until then nothing here runs and the old storage is untouched.

   How it keeps orders safe:
   - Orders and shift reports live in memory (shift-lib.js) so every screen works as before. This module saves them.
   - Every save first writes the changed records to a small WRITE-AHEAD entry in localStorage (marinabays_wal_v1), then to IndexedDB in the background.
     The entry is removed only after IndexedDB confirms. If the phone dies in between, the next start puts the entry back into IndexedDB.
     If the entry cannot be written, the save fails and the sale keeps its cart (nothing is lost, nothing half saved).
   - Other tabs of the same phone hear about a save through that same entry (a storage event).
   - Moving: backup copy first, copy, check order count, shift count and money in whole centavos, then switch. The old localStorage copy stays (and keeps being
     written while it fits) until a manager approves deleting it. A rollback writes the data back to the old keys.
   - If this phone is set to IndexedDB but cannot open it, saving is turned off (never a silent fall back to the older copy). */
(function () {
  var FLAG = 'marinabays_orderstore_v1', WAL = 'marinabays_wal_v1', DBN = 'mbc-orders', SALES_K = 'marinabays_sales_v1', SHIFTS_K = 'marinabays_shifts_v1';
  var dbP = null, pend = fresh(), inflight = fresh(), flushing = false, flushP = Promise.resolve(), lastError = null, retryT = null, gen = 0;
  function fresh() { return { sales: {}, hist: {}, badSales: null, badHist: null, meta: null, extra: null }; }
  function empty(p) { return !Object.keys(p.sales).length && !Object.keys(p.hist).length && p.badSales === null && p.badHist === null && p.meta === null && p.extra === null; }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function flag() { var f = lsGet(FLAG); return f && typeof f === 'object' ? f : null; }
  function setFlag(f) { try { localStorage.setItem(FLAG, JSON.stringify(f)); return true; } catch (e) { return false; } }
  function mode() { var f = flag(); return f && f.mode === 'idb' ? 'idb' : 'ls'; }
  function supported() { try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch (e) { return false; } }

  /* ---------- the database ---------- */
  function open() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      if (!supported()) { rej(new Error('IndexedDB is not available on this phone.')); return; }
      var r; try { r = indexedDB.open(DBN, 1); } catch (e) { rej(e); return; }
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains('sales')) db.createObjectStore('sales', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('shifts')) db.createObjectStore('shifts', { keyPath: 'no' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
        if (!db.objectStoreNames.contains('backup')) db.createObjectStore('backup', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('autobackup')) db.createObjectStore('autobackup', { keyPath: 'day' });
      };
      r.onsuccess = function () { var db = r.result; db.onversionchange = function () { try { db.close(); } catch (e) {} dbP = null; }; res(db); };
      r.onerror = function () { rej(r.error || new Error('Could not open the order storage.')); };
      r.onblocked = function () { rej(new Error('The order storage is busy. Close other tabs of this app.')); };
    });
    dbP.catch(function () { dbP = null; });
    return dbP;
  }
  function run(db, stores, rw, fn) {
    return new Promise(function (res, rej) {
      var t = db.transaction(stores, rw ? 'readwrite' : 'readonly'), out;
      t.oncomplete = function () { res(out); }; t.onerror = function () { rej(t.error || new Error('Storage error')); }; t.onabort = function () { rej(t.error || new Error('Storage was cancelled')); };
      try { out = fn(t); } catch (e) { try { t.abort(); } catch (x) {} rej(e); }
    });
  }
  function getAll(store) { return new Promise(function (res, rej) { var q = store.getAll(); q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); }; }); }
  function getOne(store, k) { return new Promise(function (res, rej) { var q = store.get(k); q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); }; }); }

  /* ---------- the write-ahead entry ---------- */
  function walRead() { var w = lsGet(WAL); return w && typeof w === 'object' ? w : null; }
  function walWrite(p) {
    try {
      if (empty(p)) { localStorage.removeItem(WAL); return true; }
      localStorage.setItem(WAL, JSON.stringify({ g: ++gen, t: Date.now(), sales: p.sales, hist: p.hist, badSales: p.badSales, badHist: p.badHist, meta: p.meta, extra: p.extra })); return true;
    } catch (e) { return false; }
  }
  function mergeInto(p, ch) {
    (ch.sales || []).forEach(function (r) { if (r && r.id) p.sales[r.id] = r; });
    (ch.hist || []).forEach(function (h) { if (h && h.no != null) p.hist[h.no] = h; });
    if (ch.badSales) p.badSales = ch.badSales; if (ch.badHist) p.badHist = ch.badHist; if (ch.meta) p.meta = ch.meta; if (ch.extra) p.extra = ch.extra;
  }

  /* ---------- saving (called by shift-lib.js on every save) ---------- */
  // ch = { sales: [changed orders], hist: [changed shift reports], badSales, badHist, meta: { cur, nextNo }, extra: {other properties of the sales object} }
  // Returns true when the change is safely written to the write-ahead entry (IndexedDB follows in the background).
  function asCh(p) { return { sales: vals(p.sales), hist: vals(p.hist), badSales: p.badSales, badHist: p.badHist, meta: p.meta, extra: p.extra }; }
  function persist(ch) {
    var np = fresh(); mergeInto(np, asCh(pend)); mergeInto(np, ch);
    var wal = fresh(); mergeInto(wal, asCh(inflight)); mergeInto(wal, asCh(np));      // the entry holds what is being written right now as well, so a failed write can never drop it
    if (!walWrite(wal)) return false;           // nothing changed: the caller keeps its cart and shows the storage message
    pend = np; schedule(0); return true;
  }
  function schedule(ms) { if (retryT) clearTimeout(retryT); retryT = setTimeout(function () { retryT = null; flush(); }, ms); }
  function flush() {
    if (flushing) return flushP; if (empty(pend)) return Promise.resolve(true);
    flushing = true; var snap = pend; pend = fresh(); inflight = snap;
    flushP = open().then(function (db) {
      return run(db, ['sales', 'shifts', 'meta'], true, function (t) {
        var s = t.objectStore('sales'), h = t.objectStore('shifts'), m = t.objectStore('meta');
        Object.keys(snap.sales).forEach(function (k) { s.put(snap.sales[k]); }); Object.keys(snap.hist).forEach(function (k) { h.put(snap.hist[k]); });
        if (snap.badSales !== null) m.put({ k: 'badSales', v: snap.badSales }); if (snap.badHist !== null) m.put({ k: 'badHist', v: snap.badHist });
        if (snap.meta !== null) m.put({ k: 'shiftMeta', v: snap.meta }); if (snap.extra !== null) m.put({ k: 'salesExtra', v: snap.extra });
      });
    }).then(function () { lastError = null; inflight = fresh(); walWrite(pend); return true; }).catch(function (e) {
      lastError = e; var back = fresh(); mergeInto(back, asCh(snap)); mergeInto(back, asCh(pend)); pend = back; inflight = fresh();
      schedule(5000); return false;      // the write-ahead entry still holds everything, so nothing is lost; try again in 5 seconds
    }).then(function (ok) { flushing = false; if (ok && !empty(pend)) schedule(0); return ok; });
    return flushP;
  }
  function vals(o) { return Object.keys(o).map(function (k) { return o[k]; }); }
  // resolves when everything saved so far is in IndexedDB (used before moving, backing up and in tests)
  function idle() {
    return new Promise(function (res) {
      var n = 0;
      (function step() { flush().then(function () { if (empty(pend) && !flushing) return res(!lastError); if (lastError || ++n > 20) return res(false); setTimeout(step, 0); }); })();      // gives up (false) when IndexedDB is failing, instead of waiting for ever
    });
  }

  /* ---------- loading ---------- */
  // Reads everything, then puts back anything the write-ahead entry still holds (a save that was cut short last time). Returns plain data for shift-lib.
  function hydrate() {
    return open().then(function (db) {
      return run(db, ['sales', 'shifts', 'meta'], false, function (t) {
        var o = {}; o.p1 = getAll(t.objectStore('sales')); o.p2 = getAll(t.objectStore('shifts')); o.p3 = getAll(t.objectStore('meta')); return o;
      });
    }).then(function (o) { return Promise.all([o.p1, o.p2, o.p3]); }).then(function (r) {
      var meta = {}; r[2].forEach(function (x) { meta[x.k] = x.v; });
      var sales = r[0].slice(), hist = r[1].slice(), badSales = meta.badSales || [], badHist = meta.badHist || [], shiftMeta = meta.shiftMeta || { cur: null, nextNo: 1 }, extra = meta.salesExtra || {}, replayed = 0;
      var w = walRead();
      if (w) {
        var ix = {}; sales.forEach(function (x, i) { ix[x.id] = i; }); var hx = {}; hist.forEach(function (x, i) { hx[x.no] = i; });
        Object.keys(w.sales || {}).forEach(function (k) { var rec = w.sales[k]; if (k in ix) sales[ix[k]] = rec; else { ix[k] = sales.length; sales.push(rec); } replayed++; });
        Object.keys(w.hist || {}).forEach(function (k) { var rec = w.hist[k]; if (k in hx) hist[hx[k]] = rec; else { hx[k] = hist.length; hist.push(rec); } replayed++; });
        if (w.badSales) badSales = w.badSales; if (w.badHist) badHist = w.badHist; if (w.meta) shiftMeta = w.meta; if (w.extra) extra = w.extra;
        mergeInto(pend, { sales: vals(w.sales || {}), hist: vals(w.hist || {}), badSales: w.badSales, badHist: w.badHist, meta: w.meta, extra: w.extra }); schedule(0);
      }
      return { sales: sales, hist: hist, badSales: badSales, badHist: badHist, shiftMeta: shiftMeta, extra: extra, replayed: replayed };
    });
  }
  function onRemote(cb) {      // a save made in another tab of this phone arrives as a change to the write-ahead entry
    window.addEventListener('storage', function (e) { if (e.key !== WAL || !e.newValue) return; try { var w = JSON.parse(e.newValue); cb({ sales: vals(w.sales || {}), hist: vals(w.hist || {}), badSales: w.badSales, badHist: w.badHist, meta: w.meta }); } catch (x) {} });
  }

  /* ---------- sizes, checks ---------- */
  function centsOf(list) { var t = 0; list.forEach(function (x) { t += Math.round((Number(x && x.net) || 0) * 100); }); return t; }
  function totals(sales, hist) { return { orders: sales.length, centavos: centsOf(sales), shifts: hist.length }; }
  // read everything straight from IndexedDB and count it (the daily check, and the check right after a move)
  function readTotals() {
    return open().then(function (db) { return run(db, ['sales', 'shifts'], false, function (t) { return { a: getAll(t.objectStore('sales')), b: getAll(t.objectStore('shifts')) }; }); })
      .then(function (o) { return Promise.all([o.a, o.b]); }).then(function (r) { return totals(r[0], r[1]); });
  }

  /* ---------- the move from localStorage ---------- */
  function parseText(t) { try { var o = JSON.parse(t); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }
  function lsTotals() {
    var s = parseText(localStorage.getItem(SALES_K)) || {}, h = parseText(localStorage.getItem(SHIFTS_K)) || {};
    return totals(Array.isArray(s.sales) ? s.sales : [], Array.isArray(h.hist) ? h.hist : []);
  }
  /* Steps: 1 backup copy into IndexedDB, 2 copy, 3 check counts and money, 4 switch. The old localStorage copy is not touched.
     opts.onStep(text) reports progress. Returns { ok, error, totals }. If any check fails everything copied is removed again and the phone stays as it was. */
  async function migrate(opts) {
    opts = opts || {}; var say = opts.onStep || function () {}, f = flag();
    if (mode() === 'idb') return { ok: false, error: 'This phone already uses the new storage.' };
    if (!supported()) return { ok: false, error: 'This phone cannot use the new storage (IndexedDB is not available).' };
    if (opts.requireBackupWithin) { var at = window.MBBackup && window.MBBackup.lastAt ? window.MBBackup.lastAt() : 0; if (!at || Date.now() - at > opts.requireBackupWithin) return { ok: false, error: 'Save a backup file first (Data page, Save a backup of everything). It must be from the last 10 minutes.' }; }
    var salesText = localStorage.getItem(SALES_K), shiftsText = localStorage.getItem(SHIFTS_K), src = parseText(salesText) || { sales: [] }, srcH = parseText(shiftsText) || { hist: [], nextNo: 1, cur: null };
    var before = lsTotals(); var sales = Array.isArray(src.sales) ? src.sales : [], hist = Array.isArray(srcH.hist) ? srcH.hist : [];
    var db; try { db = await open(); } catch (e) { return { ok: false, error: 'Could not open the new storage: ' + (e && e.message) }; }
    try {
      say('Saving a backup copy');
      await run(db, ['backup'], true, function (t) { t.objectStore('backup').put({ id: 'pre-' + Date.now(), at: Date.now(), sales: salesText, shifts: shiftsText, totals: before }); });
      say('Clearing any earlier test copy');
      await run(db, ['sales', 'shifts', 'meta'], true, function (t) { t.objectStore('sales').clear(); t.objectStore('shifts').clear(); t.objectStore('meta').clear(); });
      say('Copying ' + before.orders + ' orders and ' + before.shifts + ' shifts');
      var good = [], bad = []; sales.forEach(function (x) { if (x && typeof x === 'object' && typeof x.id === 'string' && x.id) good.push(x); else bad.push(x); });
      var gh = [], bh = []; hist.forEach(function (x) { if (x && typeof x === 'object' && x.no != null) gh.push(x); else bh.push(x); });
      var extra = {}; Object.keys(src).forEach(function (k) { if (k !== 'sales') extra[k] = src[k]; });
      await run(db, ['sales', 'shifts', 'meta'], true, function (t) {
        var s = t.objectStore('sales'), h = t.objectStore('shifts'), m = t.objectStore('meta');
        good.forEach(function (x) { s.put(x); }); gh.forEach(function (x) { h.put(x); });
        m.put({ k: 'badSales', v: bad }); m.put({ k: 'badHist', v: bh }); m.put({ k: 'shiftMeta', v: { cur: srcH.cur || null, nextNo: srcH.nextNo || 1 } }); m.put({ k: 'salesExtra', v: extra });
      });
      say('Checking the copy');
      var after = await readTotals(), wantOrders = good.length, wantShifts = gh.length, wantC = centsOf(good);
      if (after.orders !== wantOrders || after.shifts !== wantShifts || after.centavos !== wantC) {
        await run(db, ['sales', 'shifts', 'meta'], true, function (t) { t.objectStore('sales').clear(); t.objectStore('shifts').clear(); t.objectStore('meta').clear(); });
        return { ok: false, error: 'The check failed (orders ' + after.orders + ' of ' + wantOrders + ', shifts ' + after.shifts + ' of ' + wantShifts + ', money ' + after.centavos + ' of ' + wantC + ' centavos). Nothing was changed.', totals: after };
      }
      var nf = { mode: 'idb', at: Date.now(), verified: { orders: wantOrders, shifts: wantShifts, centavos: wantC, at: Date.now() }, dual: true, finished: false, lastCheck: { ok: true, at: Date.now() } };
      if (!setFlag(nf)) { await run(db, ['sales', 'shifts', 'meta'], true, function (t) { t.objectStore('sales').clear(); t.objectStore('shifts').clear(); t.objectStore('meta').clear(); }); return { ok: false, error: 'This phone could not save the switch. Nothing was changed.' }; }
      return { ok: true, totals: after };
    } catch (e) { return { ok: false, error: 'The move stopped: ' + (e && e.message) + '. Nothing was changed on this phone.' }; }
  }
  function status() {
    var f = flag(); return { mode: mode(), supported: supported(), at: f && f.at || 0, verified: f && f.verified || null, dual: !!(f && f.dual), finished: !!(f && f.finished), lastCheck: f && f.lastCheck || null, error: lastError ? String(lastError.message || lastError) : '' };
  }
  function patchFlag(p) { var f = flag(); if (!f) return false; Object.keys(p).forEach(function (k) { f[k] = p[k]; }); return setFlag(f); }
  // compare what IndexedDB holds with what is in memory (shift-lib passes its totals). Run once a day.
  async function check(memTotals) {
    await idle(); var d = await readTotals(), ok = d.orders === memTotals.orders && d.shifts === memTotals.shifts && d.centavos === memTotals.centavos;
    patchFlag({ lastCheck: { ok: ok, at: Date.now(), db: d, mem: memTotals } }); return { ok: ok, db: d, mem: memTotals };
  }
  function canFinish() { var f = flag(); if (!f || f.mode !== 'idb' || f.finished) return { ok: false, why: 'Nothing to delete.' }; var days = (Date.now() - (f.at || 0)) / 86400000; if (days < 7) return { ok: false, why: 'Available after 7 days of using the new storage (' + Math.ceil(7 - days) + ' more).' }; if (!f.lastCheck || !f.lastCheck.ok || Date.now() - f.lastCheck.at > 86400000 * 1.5) return { ok: false, why: 'The daily check has not passed in the last day. Open this page again after a sale.' }; return { ok: true }; }
  // the manager approved: remove the old localStorage copy and the move backup
  async function finish() {
    var c = canFinish(); if (!c.ok) return { ok: false, error: c.why };
    try { localStorage.removeItem(SALES_K); localStorage.removeItem(SHIFTS_K); } catch (e) {}
    try { var db = await open(); await run(db, ['backup'], true, function (t) { t.objectStore('backup').clear(); }); } catch (e) {}
    patchFlag({ finished: true, dual: false, finishedAt: Date.now() }); return { ok: true };
  }
  // go back to the old storage: write everything to the old keys. If it does not fit, nothing changes.
  function rollback(texts) {
    var oldS = localStorage.getItem(SALES_K), oldH = localStorage.getItem(SHIFTS_K);
    try { localStorage.setItem(SALES_K, texts.sales); localStorage.setItem(SHIFTS_K, texts.shifts); }
    catch (e) { try { if (oldS == null) localStorage.removeItem(SALES_K); else localStorage.setItem(SALES_K, oldS); if (oldH == null) localStorage.removeItem(SHIFTS_K); else localStorage.setItem(SHIFTS_K, oldH); } catch (x) {} return { ok: false, tooBig: true, error: 'The orders are too big to go back into the old storage (about 5 MB). Nothing was changed. Save a backup file instead.' }; }
    var f = flag() || {}; f.mode = 'ls'; f.rolledBackAt = Date.now(); setFlag(f); try { localStorage.removeItem(WAL); } catch (e) {} return { ok: true };
  }

  /* ---------- automatic backups: one snapshot a day, the last 7 kept, on this phone ---------- */
  async function autoBackup(textOrFn, day) {      // textOrFn: the text, or a function that makes it (so nothing is built when today's copy already exists)
    try {
      var db = await open(), have = await run(db, ['autobackup'], false, function (t) { return getOne(t.objectStore('autobackup'), day); }); if (have) return { ok: true, already: true };
      var text = typeof textOrFn === 'function' ? textOrFn() : textOrFn;
      await run(db, ['autobackup'], true, function (t) { t.objectStore('autobackup').put({ day: day, at: Date.now(), size: text.length, text: text }); });
      var all = await run(db, ['autobackup'], false, function (t) { return getAll(t.objectStore('autobackup')); }); all = await all;
      var days = all.map(function (x) { return x.day; }).sort().reverse(); var drop = days.slice(7);
      if (drop.length) await run(db, ['autobackup'], true, function (t) { drop.forEach(function (d) { t.objectStore('autobackup').delete(d); }); });
      return { ok: true };
    } catch (e) { return { ok: false, error: e && e.message }; }
  }
  async function autoBackups() { try { var db = await open(), l = await run(db, ['autobackup'], false, function (t) { return getAll(t.objectStore('autobackup')); }); l = await l; return l.map(function (x) { return { day: x.day, at: x.at, size: x.size }; }).sort(function (a, b) { return a.day < b.day ? 1 : -1; }); } catch (e) { return []; } }
  async function autoBackupText(day) { try { var db = await open(), x = await run(db, ['autobackup'], false, function (t) { return getOne(t.objectStore('autobackup'), day); }); x = await x; return x ? x.text : null; } catch (e) { return null; } }
  // ask the browser to keep this site's storage (it may otherwise clear it when the phone is short of space). Returns true, false or null (not supported).
  async function protect() { try { if (navigator.storage && navigator.storage.persist) { if (navigator.storage.persisted && await navigator.storage.persisted()) return true; return await navigator.storage.persist(); } } catch (e) {} return null; }
  async function protectedNow() { try { if (navigator.storage && navigator.storage.persisted) return await navigator.storage.persisted(); } catch (e) {} return null; }

  function stopDual() { patchFlag({ dual: false, dualStoppedAt: Date.now() }); }
  window.MBOrderDB = { stopDual: stopDual, mode: mode, supported: supported, open: open, hydrate: hydrate, persist: persist, flush: flush, idle: idle, onRemote: onRemote, migrate: migrate, status: status, check: check, canFinish: canFinish, finish: finish, rollback: rollback,
    readTotals: readTotals, lsTotals: lsTotals, totals: totals, autoBackup: autoBackup, autoBackups: autoBackups, autoBackupText: autoBackupText, protect: protect, protectedNow: protectedNow, lastError: function () { return lastError; }, FLAG: FLAG, WAL: WAL };
})();
