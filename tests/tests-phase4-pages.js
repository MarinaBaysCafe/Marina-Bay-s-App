/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* Phase 4 on the real pages (jsdom + a fake IndexedDB put into each page): moving to the new storage from the Data page, the pages opening and selling in it,
   going back, the automatic backups list, the "Update ready" bar, the sync status chip, and long lists shown 50 at a time. Fake browser only. Needs jsdom and fake-indexeddb. */
require('fake-indexeddb/auto');
var FDBFactory = require('fake-indexeddb/lib/FDBFactory');
var K = require('./jsdom-kit'), ok = K.ok, sleep = K.sleep;
function oldOrder(i) { return { id: 'sale-old-' + i, rno: 'P1-' + String(i).padStart(6, '0'), t: Date.now() - (60 - i) * 60000, shift: 1, n: i, q: i, emp: 'Ana', lines: [{ name: 'Latte', opt: '16 oz', itemId: 'i1', price: 100.5, qty: 1, addons: [] }], gross: 100.5, disc: 0, net: 100.5, pay: 'cash', ca: 100.5, pays: [], discs: [], v: 1, u: 1, sv: 2 }; }
function base(n) {
  var sales = []; for (var i = 1; i <= n; i++) sales.push(oldOrder(i));
  return { marinabays_sales_v1: { sales: sales }, marinabays_shifts_v1: { nextNo: 2, hist: [{ no: 1, openedAt: Date.now() - 7200000, closedAt: Date.now() - 3600000, openedBy: 'Ana', startCash: 0, net: n * 100.5, orders: n, v: 1, u: 1, sv: 2 }], cur: null }, marinabays_backup_v1: { t: Date.now(), size: 1 } };
}
function dump(w) { var o = {}; for (var i = 0; i < w.localStorage.length; i++) { var k = w.localStorage.key(i); o[k] = w.localStorage.getItem(k); } return o; }
function setv(w, el, v) { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); }
(async function () {
  await K.start();
  var idb = new FDBFactory(), pre = function (w) { w.indexedDB = idb; w.location.reload = function () {}; };
  // ---- move from the Data page ----
  var dom = await K.open('apps/data/', { seed: base(40), wait: 900, pre: pre }), w = dom.window, d = w.document, $ = function (id) { return d.getElementById(id); };
  ok(dom.errors.length === 0, 'data: opens with no script errors (' + dom.errors.join('|') + ')');
  ok(/40 orders and 1 shifts are kept in the browser/.test($('osInfo').textContent) && !$('osMove').hidden && $('osBack').hidden, 'data: shows the orders are in the small storage and offers the move (' + $('osInfo').textContent.slice(0, 80) + ')');
  K.click(w, $('osMove')); await sleep(1500);
  ok(/Done\. 40 orders and 1 shifts were copied and checked/.test($('osMsg').textContent), 'data: the move reports what was copied and checked (' + $('osMsg').textContent.slice(0, 90) + ')');
  ok(JSON.parse(w.localStorage.getItem('marinabays_orderstore_v1')).mode === 'idb', 'data: the phone now uses the new storage'); var ls1 = dump(w);
  ok(JSON.parse(ls1.marinabays_sales_v1).sales.length === 40, 'data: the old copy is still there');
  ok(JSON.parse(w.localStorage.getItem('marinabays_audit_v1') || '[]').some(function (x) { return x.a === 'Move orders to the new storage'; }), 'data: the move is in the activity log'); w.close();
  // ---- the move needs a recent backup file ----
  var idb2 = new FDBFactory(), nb = base(10); delete nb.marinabays_backup_v1;
  dom = await K.open('apps/data/', { seed: nb, wait: 900, pre: function (w) { w.indexedDB = idb2; w.location.reload = function () {}; } }); w = dom.window; d = w.document; $ = function (id) { return d.getElementById(id); };
  K.click(w, $('osMove')); await sleep(300); ok(/backup file first/.test($('osMsg').textContent) && JSON.parse(w.localStorage.getItem('marinabays_orderstore_v1') || '{}').mode !== 'idb', 'data: without a recent backup file the move is refused and nothing changes'); w.close();

  // ---- the pages open and sell in the new storage ----
  dom = await K.open('apps/home/', { seed: ls1, wait: 1500, pre: pre }); w = dom.window; d = w.document;
  ok(dom.errors.length === 0 && w.MBShift.idbMode() && w.MBShift.isReady() && w.MBShift.sales().length === 40, 'home: opens in the new storage with all 40 orders and no errors (' + dom.errors.join('|') + ')'); w.close();
  dom = await K.open('apps/pos/', { seed: ls1, wait: 1500, pre: pre }); w = dom.window; d = w.document; var S = w.MBShift;
  ok(dom.errors.length === 0 && S.isReady(), 'pos: opens in the new storage with no errors (' + dom.errors.join('|') + ')');
  S.start(0, 'Ana'); var sale = S.makeSale([{ name: 'Latte', opt: '16 oz', itemId: 'i1', price: 100, qty: 1, addons: [] }], { disc: 0, discs: [], splits: [{ id: 'cash', name: 'Cash', cash: true, amt: 100 }], type: 'dine' }); ok(S.addSale(sale), 'pos: a sale is saved'); await w.MBOrderDB.idle();
  ok(S.sales().length === 41 && (await w.MBOrderDB.readTotals()).orders === 41, 'pos: IndexedDB has all 41 orders'); var ls2 = dump(w); w.close();
  dom = await K.open('apps/shift/', { seed: ls2, wait: 1500, pre: pre }); w = dom.window; d = w.document;
  ok(dom.errors.length === 0 && w.MBShift.current() && w.MBShift.current().openedBy === 'Ana' && /Ana/.test(d.body.textContent), 'shift: the open shift is there after a restart (' + dom.errors.join('|') + ')'); w.close();

  // ---- go back ----
  dom = await K.open('apps/data/', { seed: ls2, wait: 1200, pre: pre }); w = dom.window; d = w.document; $ = function (id) { return d.getElementById(id); };
  ok(!$('osBack').hidden && $('osMove').hidden && /Orders are in the new storage since/.test($('osInfo').textContent) && /Daily check: matches/.test($('osInfo').textContent), 'data: shows the new storage, the move check, the daily check and Go back (' + $('osInfo').textContent.slice(0, 120) + ')');
  ok(/7 days/.test($('osFinishWhy').textContent), 'data: Delete the old copy says it is not available yet (' + $('osFinishWhy').textContent + ')');
  K.click(w, $('osBack')); await sleep(200); K.click(w, d.getElementById('mdlOk')); await sleep(900);
  ok(JSON.parse(w.localStorage.getItem('marinabays_orderstore_v1')).mode === 'ls' && JSON.parse(w.localStorage.getItem('marinabays_sales_v1')).sales.length === 41, 'data: going back wrote all 41 orders to the old storage and switched'); w.close();

  // ---- automatic backups ----
  var idb3 = new FDBFactory(), pre3 = function (w) { w.indexedDB = idb3; w.location.reload = function () {}; };
  dom = await K.open('apps/home/', { seed: base(5), wait: 6500, pre: pre3 }); w = dom.window;
  var l = await w.MBOrderDB.autoBackups(); ok(l.length === 1 && l[0].day === w.MBData.todayPH(), 'home: made the daily automatic backup by itself (' + JSON.stringify(l) + ')'); w.close();
  dom = await K.open('apps/data/', { seed: base(5), wait: 1200, pre: pre3 }); w = dom.window; d = w.document; $ = function (id) { return d.getElementById(id); };
  ok(/keeps the last 7/.test($('abInfo').textContent) && $('abList').querySelectorAll('[data-ab]').length === 1, 'data: the automatic backup is listed with a Restore button'); w.close();

  // ---- update ready bar ----
  var swl = {}, fakeSw = { controller: {}, addEventListener: function (t, f) { swl[t] = f; }, getRegistration: function () { return Promise.resolve(null); } };
  dom = await K.open('apps/home/', { seed: base(2), wait: 900, pre: function (w) { Object.defineProperty(w.navigator, 'serviceWorker', { value: fakeSw, configurable: true }); } }); w = dom.window; d = w.document;
  ok(!d.getElementById('mbUpdateReady'), 'update: no bar before an update'); swl.controllerchange(); await sleep(60);
  ok(!!d.getElementById('mbUpdateReady') && /Update ready/.test(d.getElementById('mbUpdateReady').textContent) && !!d.querySelector('#mbUpdateReady button'), 'update: a new version installed in the background shows "Update ready" with a Reload button'); w.close();
  var fresh = { controller: null, addEventListener: function (t, f) { swl[t] = f; }, getRegistration: function () { return Promise.resolve(null); } };
  dom = await K.open('apps/home/', { seed: base(2), wait: 900, pre: function (w) { Object.defineProperty(w.navigator, 'serviceWorker', { value: fresh, configurable: true }); } }); w = dom.window; d = w.document; swl.controllerchange(); await sleep(60);
  ok(!d.getElementById('mbUpdateReady'), 'update: the very first install is not called an update'); w.close();

  // ---- sync status chip ----
  dom = await K.open('apps/home/', { seed: base(2), wait: 900 }); w = dom.window; d = w.document; var M = w.MBStatus;
  function stub(o) { w.MBCloud = { configured: true, status: function () { return Object.assign({ state: 'synced', user: 'a@b.c', paused: false }, o.status || {}); }, pending: function () { return o.pending || { sales: 0 }; }, backoff: function () { return o.backoff || { waiting: 0, nextAt: 0 }; }, syncNow: function () { stub.called = (stub.called || 0) + 1; } }; return M.describe(true); }
  var a = stub({}); ok(a.show && a.level === 'ok' && a.text === 'Online · all saved', 'chip: online and nothing waiting (' + a.text + ')');
  a = stub({ pending: { sales: 2, shifts: 1 } }); ok(a.level === 'wait' && a.text === 'Online · 3 waiting', 'chip: online with orders waiting (' + a.text + ')');
  a = stub({ status: { state: 'offline' }, pending: { sales: 12 } }); ok(a.level === 'bad' && a.text === 'Offline · 12 waiting', 'chip: offline with orders waiting is red (' + a.text + ')');
  a = stub({ status: { state: 'error' }, pending: { sales: 4 }, backoff: { waiting: 1, nextAt: Date.now() + 40000 } }); ok(a.level === 'bad' && /^Sync problem · 4 waiting, trying again in (39|40) s$/.test(a.text), 'chip: a problem with the count and the time to the next try (' + a.text + ')');
  a = stub({ status: { paused: true }, pending: { sales: 5 } }); ok(a.level === 'bad' && /Paused \(free limit used\) · 5 waiting\. Selling goes on\./.test(a.text), 'chip: paused for the free limit says selling goes on (' + a.text + ')');
  w.MBCloud = { configured: true, status: function () { return { state: 'signedout', user: null }; }, pending: function () { return {}; }, backoff: function () { return {}; } }; ok(M.describe(true).show === false, 'chip: shows nothing when not signed in to cloud sync');
  stub({ pending: { sales: 1 } }); var el = d.getElementById('syncChip'); M.paint(el, true); ok(!el.hidden && /Online · 1 waiting/.test(el.textContent), 'chip: painted into the page'); el.click(); await sleep(50); ok(stub.called === 1, 'chip: tapping asks for a sync now (' + stub.called + ')'); w.close();

  // ---- long lists, 50 at a time ----
  var dels = []; for (var i = 1; i <= 130; i++) { var o = oldOrder(i); o.del = { t: Date.now() - i * 1000, by: 'Ana', why: 'Wrong order', mgr: 1 }; o.v = 2; dels.push(o); }
  var bd = base(0); bd.marinabays_sales_v1 = { sales: dels }; bd.marinabays_shifts_v1 = { nextNo: 2, hist: [], cur: { id: 'shift-a', no: 1, openedAt: Date.now() - 60000, openedBy: 'Ana', startCash: 0, pos: 'POS 1' } };
  dom = await K.open('apps/data/', { seed: bd, wait: 1200 }); w = dom.window; d = w.document; $ = function (id) { return d.getElementById(id); };
  ok(/130 items are deleted/.test($('delInfo').textContent) && $('delList').querySelectorAll('.prow.static').length === 50 && !!$('delList').querySelector('[data-more]'), 'paging: 130 deleted items show 50 and a Show 50 more button');
  K.click(w, $('delList').querySelector('[data-more]')); await sleep(60); ok($('delList').querySelectorAll('.prow.static').length === 100, 'paging: Show 50 more adds 50'); w.close();
  var lg = []; for (i = 1; i <= 120; i++) lg.push({ t: Date.now() - i * 1000, a: 'Delete order', d: 'P1-' + i, by: 'Ana' });
  dom = await K.open('apps/settings/', { seed: { marinabays_audit_v1: lg }, wait: 1000 }); w = dom.window; d = w.document;
  ok(d.getElementById('audit').querySelectorAll('.row.stack').length === 50 && !!d.querySelector('#audit [data-more]'), 'paging: the activity log shows 50 and a Show 50 more button');
  K.click(w, d.querySelector('#audit [data-more]')); await sleep(60); ok(d.getElementById('audit').querySelectorAll('.row.stack').length === 100, 'paging: the activity log shows 100 after one tap'); w.close();
  K.done();
})().catch(function (e) { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
