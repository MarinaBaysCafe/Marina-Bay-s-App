/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* Phase 4: orders in IndexedDB. The safe move (backup, copy, check, switch, rollback, approve), saving with the write-ahead entry, a crash in the middle of a save,
   a full storage, two tabs, hydration failing, backups, the inventory sheet, automatic backups, and a random mix of actions with crashes.
   Real shift-lib.js, orderdb.js, backup.js, daily-inv.js on a fake storage and a fake IndexedDB (fake-indexeddb, test only). Never touches real data. Run:  node tests/tests-phase4-store.js */
var fs = require('fs'), path = require('path');
require('fake-indexeddb/auto');
var FDBFactory = require('fake-indexeddb/lib/FDBFactory'), FDBDatabase = require('fake-indexeddb/lib/FDBDatabase'), FDBObjectStore = require('fake-indexeddb/lib/FDBObjectStore');
var store = {}, failKey = null, listeners = [];
global.localStorage = { getItem: function (k) { return k in store ? store[k] : null; }, setItem: function (k, v) { if (k === failKey || (failKey === '*' && v.length > 2000)) throw new Error('QuotaExceededError'); store[k] = String(v); }, removeItem: function (k) { delete store[k]; }, key: function (i) { return Object.keys(store)[i]; }, get length() { return Object.keys(store).length; } };
global.sessionStorage = global.localStorage; global.window = global; Object.defineProperty(global, 'navigator', { configurable: true, writable: true, value: { storage: null } });
global.addEventListener = function (t, f) { listeners.push([t, f]); };
global.document = { addEventListener: function () {}, getElementById: function () { return null; }, createElement: function () { return { style: {} }; }, body: null, readyState: 'complete' };
function src(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }
var idbFail = false, dropPut = null;
var realTx = FDBDatabase.prototype.transaction; FDBDatabase.prototype.transaction = function () { if (idbFail) throw new Error('IndexedDB is failing (test)'); return realTx.apply(this, arguments); };
var realPut = FDBObjectStore.prototype.put; FDBObjectStore.prototype.put = function (v) { if (dropPut && v && v.id === dropPut) return realPut.call(this, { id: 'dropped-' + v.id }); return realPut.apply(this, arguments); };
function resetDb() { global.indexedDB = new FDBFactory(); }
var FILES = ['shared/js/money.js', 'shared/js/menu-default.js', 'shared/js/inventory-default.js', 'shared/js/app-data.js', 'shared/js/daily-inv.js', 'shared/js/version.js', 'shared/js/problems.js', 'shared/js/orderdb.js', 'shared/js/shift-lib.js', 'shared/js/stock.js', 'shared/js/backup.js'];
// start the "page": new script run, same localStorage and same IndexedDB (a phone restart). Waits for the orders to load.
async function boot(opt) {
  opt = opt || {}; listeners = []; idbFail = false; dropPut = null; failKey = null;
  ['MBCloud', 'MBProblems', 'MBBackup', 'MBData', 'MBVersion', 'MBGuard', 'MBPrinter', 'MBShift', 'MBStock', 'MBDailyInv', 'MBConfig', 'MBMoney', 'MBOrderDB'].forEach(function (k) { delete global[k]; });
  if (opt.fresh) { store = {}; resetDb(); }
  Object.keys(opt.ls || {}).forEach(function (k) { store[k] = typeof opt.ls[k] === 'string' ? opt.ls[k] : JSON.stringify(opt.ls[k]); });
  FILES.forEach(function (f) { (0, eval)(src(f)); });
  if (opt.wait !== false) await new Promise(function (r) { MBShift.ready(r); });
  return MBShift;
}
function eq(a, b, m) { var x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m ? m + ': ' : '') + 'expected ' + y + ' but got ' + x); }
var tests = []; function test(n, f) { tests.push({ n: n, f: f }); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
var LATTE = { name: 'Latte', opt: '16 oz', itemId: 'i1', price: 100, qty: 1, addons: [] };
function mk(S, o) { return S.makeSale([LATTE], Object.assign({ disc: 0, discs: [], splits: [{ id: 'cash', name: 'Cash', cash: true, amt: 999 }], type: 'dine' }, o || {})); }
function sell(S, o) { var s = mk(S, o); return S.addSale(s) ? s : null; }
function oldOrder(i) { return { id: 'sale-old-' + i, rno: 'P1-' + String(i).padStart(6, '0'), t: 1700000000000 + i * 60000, shift: 1 + Math.floor(i / 100), n: i, lines: [{ name: 'Latte', opt: '16 oz', price: 100.5, qty: 1, addons: [] }], gross: 100.5, disc: 0, net: 100.5, pay: 'cash', pays: [], discs: [], v: 1, u: 1, sv: 2 }; }
function oldData(n) {
  var sales = []; for (var i = 1; i <= n; i++) sales.push(oldOrder(i)); var hist = []; for (var k = 1; k <= Math.ceil(n / 100); k++) hist.push({ no: k, openedAt: 1, closedAt: 2, net: 1, openedBy: 'Ana', startCash: 0, orders: 100, v: 1, u: 1, sv: 2 });
  return { marinabays_sales_v1: { sales: sales }, marinabays_shifts_v1: { nextNo: hist.length + 1, cur: null, hist: hist } };
}
function recentBackup() { store.marinabays_backup_v1 = JSON.stringify({ t: Date.now(), size: 1 }); }
async function move(n) { await boot({ fresh: true, ls: oldData(n) }); recentBackup(); var r = await MBOrderDB.migrate({ requireBackupWithin: 600000 }); if (!r.ok) throw new Error('move failed: ' + r.error); return r; }
function stored(k) { return JSON.parse(store[k]); }

/* ---------- the move ---------- */
test('the move: backup copy, copy, check, switch. The old copy is untouched and the order count and money match', async function () {
  var r = await move(300); eq(r.ok, true); eq([r.totals.orders, r.totals.shifts, r.totals.centavos], [300, 3, 300 * 10050]);
  eq(MBOrderDB.mode(), 'idb'); eq(MBOrderDB.status().verified.orders, 300); eq(stored('marinabays_sales_v1').sales.length, 300, 'the old copy is still there');
  var db = await MBOrderDB.open(), n = await new Promise(function (res) { var t = db.transaction(['backup'], 'readonly'), q = t.objectStore('backup').count(); q.onsuccess = function () { res(q.result); }; }); eq(n, 1, 'a verbatim backup copy is in the new storage');
  var S = await boot(); eq(S.idbMode(), true); eq(S.sales().length, 300); eq(S.storeTotals(), { orders: 300, centavos: 300 * 10050, shifts: 3 }); eq(S.shifts().hist.length, 3); eq(S.shifts().nextNo, 4);
});
test('the move refuses without a recent backup file, when already moved, and when IndexedDB is missing; nothing changes', async function () {
  await boot({ fresh: true, ls: oldData(5) });
  var a = await MBOrderDB.migrate({ requireBackupWithin: 600000 }); eq(a.ok, false); eq(/backup file first/.test(a.error), true); eq(MBOrderDB.mode(), 'ls');
  store.marinabays_backup_v1 = JSON.stringify({ t: Date.now() - 3600000 }); eq((await MBOrderDB.migrate({ requireBackupWithin: 600000 })).ok, false, 'a backup from an hour ago is not recent');
  recentBackup(); var saveIdb = global.indexedDB; global.indexedDB = undefined; eq((await MBOrderDB.migrate({ requireBackupWithin: 600000 })).ok, false); global.indexedDB = saveIdb;
  eq((await MBOrderDB.migrate({ requireBackupWithin: 600000 })).ok, true); eq((await MBOrderDB.migrate({ requireBackupWithin: 600000 })).ok, false, 'already moved');
});
test('a copy that does not check out is thrown away and the phone stays as it was', async function () {
  await boot({ fresh: true, ls: oldData(40) }); recentBackup(); dropPut = 'sale-old-17';
  var r = await MBOrderDB.migrate({ requireBackupWithin: 600000 }); dropPut = null; eq(r.ok, false); eq(/check failed/.test(r.error), true, r.error); eq(MBOrderDB.mode(), 'ls');
  var t = await MBOrderDB.readTotals(); eq(t.orders, 0, 'the half copy was removed'); eq(stored('marinabays_sales_v1').sales.length, 40, 'the old copy is untouched');
  var S = await boot(); eq(S.sales().length, 40, 'the phone keeps working on the old storage');
});
test('old data with broken records moves too, and the broken ones are kept (not counted, not lost)', async function () {
  var d = oldData(20); d.marinabays_sales_v1.sales.push({ id: 'broken-1', net: 'x' }, null, 5); await boot({ fresh: true, ls: d }); recentBackup();
  var r = await MBOrderDB.migrate({ requireBackupWithin: 600000 }); eq(r.ok, true); var S = await boot(); eq(S.sales().length, 20); eq(MBProblems.count(), 3, 'the three broken records are still known'); eq(S.salesText().indexOf('broken-1') > -1, true);
});

/* ---------- saving ---------- */
test('saving in the new storage: the write-ahead entry first, IndexedDB confirms and clears it, a restart shows the order, the old copy stays up to date', async function () {
  await move(50); var S = await boot(); S.start(0, 'Ana'); var a = sell(S); eq(!!a, true);
  eq(!!store.marinabays_wal_v1, true, 'the safety entry exists right after the save'); eq(!!stored('marinabays_wal_v1').sales[a.id], true);
  await MBOrderDB.idle(); eq(store.marinabays_wal_v1, undefined, 'IndexedDB confirmed, the entry is gone');
  eq(stored('marinabays_sales_v1').sales.some(function (x) { return x.id === a.id; }), true, 'the old copy was written too (it still fits)');
  var S2 = await boot(); eq(S2.sales().length, 51); eq(S2.sales().filter(function (x) { return x.id === a.id; })[0].rno, 'P1-000051', 'the receipt number carries on after the 50 old orders'); eq(S2.current().openedBy, 'Ana', 'the open shift is there');
});
test('a crash in the middle of a save loses nothing: the entry puts the order back at the next start', async function () {
  await move(10); var S = await boot(); S.start(0, 'Ana'); await MBOrderDB.idle(); idbFail = true; var a = sell(S), b = sell(S); eq(!!a && !!b, true, 'the sales were accepted');
  eq(Object.keys(stored('marinabays_wal_v1').sales).length, 2); // phone dies here: IndexedDB never got them
  var S2 = await boot(); eq(S2.sales().length, 12, 'both orders are back'); await MBOrderDB.idle(); eq(store.marinabays_wal_v1, undefined); var t = await MBOrderDB.readTotals(); eq(t.orders, 12, 'and now in IndexedDB');
  var S3 = await boot(); eq(S3.sales().length, 12, 'not twice'); eq(S3.current().openedBy, 'Ana');
});
test('IndexedDB failing for a while: sales keep working, the entry holds everything, it is retried and cleared when IndexedDB is back', async function () {
  await move(5); var S = await boot(); S.start(0, 'Ana'); idbFail = true; for (var i = 0; i < 5; i++) sell(S); await sleep(30); eq(Object.keys(stored('marinabays_wal_v1').sales).length >= 5, true); eq(MBOrderDB.status().error !== '', true, 'the error is visible to the status');
  idbFail = false; await MBOrderDB.flush(); await MBOrderDB.idle(); eq(store.marinabays_wal_v1, undefined); eq((await MBOrderDB.readTotals()).orders, 10);
});
test('a full phone: if the safety entry cannot be written the sale is refused, the cart is kept, nothing is half saved', async function () {
  await move(5); var S = await boot(); S.start(0, 'Ana'); await MBOrderDB.idle(); var before = (await MBOrderDB.readTotals()).orders; failKey = 'marinabays_wal_v1';
  var x = mk(S); eq(S.addSale(x), false); failKey = null; eq(S.sales().length, 5); await MBOrderDB.idle(); eq((await MBOrderDB.readTotals()).orders, before); eq(S.addSale(x), true, 'the same order saves when there is room'); eq(S.sales().length, 6);
});
test('a double tap or a retry in the new storage saves one order', async function () {
  await move(3); var S = await boot(); S.start(0, 'Ana'); var oid = S.newId('sale'), a = mk(S, { oid: oid }), b = mk(S, { oid: oid }); S.addSale(a); S.addSale(b); S.addSale(a); await MBOrderDB.idle(); eq(S.sales().length, 4); eq((await MBOrderDB.readTotals()).orders, 4); eq(S.sales().filter(function (x) { return x.rno === a.rno; }).length, 1);
});
test('delete, restore, correction and versions are saved in the new storage and survive a restart', async function () {
  await move(4); var S = await boot(); S.start(0, 'Ana'); var a = sell(S), b = sell(S), c = sell(S);
  eq(S.deleteSale(a.id, { by: 'Ana', why: 'Wrong order', mgr: true }), true); eq(S.markCorrected(b.id, false), true); await MBOrderDB.idle();
  var S2 = await boot(); eq(S2.sales().length, 6, '7 orders, one deleted; the corrected one is still in the list'); eq(S2.deleted().sales.length, 1); eq(S2.deleted().sales[0].del.why, 'Wrong order');
  eq(S2.restoreSale(a.id, { mgr: true }), true); await MBOrderDB.idle(); var S3 = await boot(); eq(S3.deleted().sales.length, 0); eq(S3.sales().filter(function (x) { return x.id === a.id; })[0].v, 3, 'created, deleted, restored');
});
test('shifts: open, close, delete a shift and restore it, all saved and rebuilt after a restart', async function () {
  await move(6); var S = await boot(); S.start(100, 'Ana'); sell(S); sell(S); S.close('Ana', 300); await MBOrderDB.idle(); var S2 = await boot(); eq(S2.current(), null); eq(S2.shifts().hist.length, 2); eq(S2.sales().length, 8);
  eq(S2.deleteShift(S2.shifts().hist[1].no, { mgr: true, why: 'Test' }), true); await MBOrderDB.idle(); var S3 = await boot(); eq(S3.shifts().hist.length, 1); eq(S3.deleted().shifts.length, 1); eq(S3.sales().length, 6); eq(S3.restoreShift(S3.deleted().shifts[0].no, { mgr: true }), true); await MBOrderDB.idle(); var S4 = await boot(); eq(S4.sales().length, 8); eq(S4.shifts().hist.length, 2);
});
test('test mode keeps real and test orders apart in the new storage', async function () {
  await move(3); var S = await boot(); eq(S.setTestMode(true), true); S = await boot(); S.start(0, 'T'); var t = sell(S); eq(t.rno, 'T-000001'); eq(S.sales().length, 1); await MBOrderDB.idle();
  S.close('T', 1); eq(S.setTestMode(false), true); S = await boot(); eq(S.sales().length, 3); eq(S.storeTotals().orders, 4, 'the test order is kept');
});

/* ---------- two tabs ---------- */
test('two tabs of the same phone: a save in one reaches the other, newer wins, nothing is duplicated', async function () {
  await move(3); var S = await boot(); S.start(0, 'Ana'); await MBOrderDB.idle();
  var theirs = Object.assign(oldOrder(900), { id: 'sale-other-tab', shift: 1, rno: 'P2-000001' }); var w = { g: 1, t: 1, sales: { 'sale-other-tab': theirs }, hist: {}, badSales: null, badHist: null, meta: null, extra: null };
  listeners.filter(function (l) { return l[0] === 'storage'; }).forEach(function (l) { l[1]({ key: 'marinabays_wal_v1', newValue: JSON.stringify(w) }); });
  eq(S.sales().some(function (x) { return x.id === 'sale-other-tab'; }), true, 'the order from the other tab shows up'); eq(S.sales().length, 4);
  var newer = Object.assign({}, theirs, { v: 3, u: 5, del: { t: 9, by: 'X', why: 'x' } }); w.sales['sale-other-tab'] = newer;
  listeners.filter(function (l) { return l[0] === 'storage'; }).forEach(function (l) { l[1]({ key: 'marinabays_wal_v1', newValue: JSON.stringify(w) }); });
  eq(S.sales().length, 3, 'the delete from the other tab is taken'); w.sales['sale-other-tab'] = Object.assign({}, theirs, { v: 1 });
  listeners.filter(function (l) { return l[0] === 'storage'; }).forEach(function (l) { l[1]({ key: 'marinabays_wal_v1', newValue: JSON.stringify(w) }); }); eq(S.sales().length, 3, 'an old copy does not bring it back');
});

/* ---------- the cloud and other readers ---------- */
test('cloud adapter: rawObject gives every order, applyRemote saves what the cloud sends, and nothing works before the orders are loaded', async function () {
  await move(5); var S = await boot({ wait: false }); eq(S.isReady(), false); eq(S.rawObject('marinabays_sales_v1'), null, 'not loaded: no data, so the cloud skips the list'); eq(S.applyRemote('marinabays_sales_v1', { sales: [] }), false);
  await new Promise(function (r) { S.ready(r); }); var o = S.rawObject('marinabays_sales_v1'); eq(o.sales.length, 5);
  var add = Object.assign(oldOrder(77), { id: 'sale-from-cloud' }); o.sales = o.sales.concat([add]); eq(S.applyRemote('marinabays_sales_v1', o), true); eq(S.sales().length, 6); await MBOrderDB.idle(); eq((await MBOrderDB.readTotals()).orders, 6);
  var h = S.rawObject('marinabays_shifts_v1'); eq(h.hist.length, 1);
});
test('backup in the new storage: the file has every order (not the old copy), a restore adds what is missing and never removes a newer order', async function () {
  await move(10); var S = await boot(); S.start(0, 'Ana'); var a = sell(S); await MBOrderDB.idle(); var file = JSON.stringify(MBBackup.build()), ks = JSON.parse(file).keys;
  eq(JSON.parse(ks.marinabays_sales_v1).sales.length, 11, 'the new order is in the file even though the old copy may be stale'); eq(ks.marinabays_wal_v1 === undefined && ks.marinabays_orderstore_v1 === undefined, true);
  var b = sell(S); S.deleteSale(a.id, { mgr: true }); await MBOrderDB.idle(); var c = MBBackup.check(file); eq(c.ok, true, c.error); var pv = MBBackup.preview(c); eq(pv.orders.keepHere >= 1, true, 'the delete made after the backup is newer');
  eq(MBBackup.restore(c).ok, true); eq(S.sales().filter(function (x) { return x.id === b.id; }).length, 1, 'the newer order stays'); eq(S.deleted().sales.some(function (x) { return x.id === a.id; }), true, 'and the newer delete stays'); await MBOrderDB.idle(); eq((await MBOrderDB.readTotals()).orders, 12);
});
test('restoring onto an empty phone (new storage) brings every order back and saves them', async function () {
  await move(30); var S = await boot(); var file = JSON.stringify(MBBackup.build()); await boot({ fresh: true }); var s2 = await boot(); eq(s2.sales().length, 0);
  store.marinabays_orderstore_v1 = JSON.stringify({ mode: 'idb', at: 1, dual: false }); s2 = await boot(); eq(s2.idbMode(), true); eq(MBBackup.restore(MBBackup.check(file)).ok, true); eq(s2.sales().length, 30); await MBOrderDB.idle(); eq((await MBOrderDB.readTotals()).orders, 30);
});
test('the inventory sheet reads the orders from memory in the new storage, and changes nothing when the orders are not loaded', async function () {
  await move(2); store.marinabays_dailyinv_v1 = JSON.stringify({ v: 2, sheets: { bar: 'Cups' }, days: {}, settings: {} });
  var S = await boot(); S.start(0, 'Ana'); var s = mk(S); s.lines[0].cup = '16oz dabba'; s.lines[0].qty = 2; S.addSale(s); S.close('Ana', 5); await MBOrderDB.idle();
  var w = MBDailyInv.wantsByDate([S.phDate(Date.now())]); eq(w[S.phDate(Date.now())]['16oz dabba'], 2, 'computed from the loaded orders');
  var S2 = await boot({ wait: false }); var before = store.marinabays_dailyinv_v1; eq(MBDailyInv.wantsByDate([S.phDate(Date.now())]), null, 'not loaded yet: no answer'); eq(MBDailyInv.syncDates([S.phDate(Date.now())]), 0); eq(store.marinabays_dailyinv_v1, before, 'the sheet is not reset to zero');
  await new Promise(function (r) { S2.ready(r); });
});
test('the problems list works in the new storage', async function () {
  var d = oldData(5); d.marinabays_sales_v1.sales.push({ id: 'bad', net: 'x' }); await boot({ fresh: true, ls: d }); recentBackup(); await MBOrderDB.migrate({ requireBackupWithin: 600000 }); await boot(); eq(MBProblems.scan().length, 1);
});

/* ---------- when it cannot open ---------- */
test('set to the new storage but it cannot be opened: saving is OFF (never a quiet fall back to the old copy), pages still open, a message shows', async function () {
  await move(5); idbFail = false; var savedOpen = indexedDB.open; global.indexedDB = { open: function () { throw new Error('storage disabled'); } };
  var S = await boot({ wait: false }); await new Promise(function (r) { S.ready(r); }); eq(S.isReady(), false); eq(/could not be opened/.test(S.storeError()), true, S.storeError());
  S.start(0, 'Ana'); eq(S.saveShifts(), false, 'nothing can be saved'); eq(S.addSale(mk(S)), false, 'a sale is refused (the cart is kept)'); eq(S.saveSales(), false); eq(stored('marinabays_sales_v1').sales.length, 5, 'the old copy was not touched'); resetDb();
});

/* ---------- going back and approving ---------- */
test('go back to the old storage: the data is written back and the phone uses it again; if it does not fit nothing changes', async function () {
  await move(20); var S = await boot(); S.start(0, 'Ana'); sell(S); await MBOrderDB.idle();
  failKey = '*'; var t = MBOrderDB.rollback(S.goBackTexts()); eq(t.ok, false); eq(t.tooBig, true); eq(MBOrderDB.mode(), 'idb', 'still on the new storage'); failKey = null;
  var r = MBOrderDB.rollback(S.goBackTexts()); eq(r.ok, true); eq(MBOrderDB.mode(), 'ls'); var S2 = await boot(); eq(S2.idbMode(), false); eq(S2.sales().length, 21); eq(S2.current().openedBy, 'Ana');
});
test('delete the old copy only after 7 days and a good daily check, and only when approved', async function () {
  await move(10); var S = await boot(); eq(MBOrderDB.canFinish().ok, false); eq(/7 days/.test(MBOrderDB.canFinish().why), true);
  var f = JSON.parse(store.marinabays_orderstore_v1); f.at = Date.now() - 8 * 86400000; f.lastCheck = { ok: false, at: Date.now() }; store.marinabays_orderstore_v1 = JSON.stringify(f); eq(MBOrderDB.canFinish().ok, false, 'a failed check blocks it');
  var c = await MBOrderDB.check(S.storeTotals()); eq(c.ok, true); eq(MBOrderDB.canFinish().ok, true); var done = await MBOrderDB.finish(); eq(done.ok, true);
  eq(store.marinabays_sales_v1, undefined, 'the old copy is gone'); eq(store.marinabays_shifts_v1, undefined); var S2 = await boot(); eq(S2.sales().length, 10, 'the new storage has everything'); eq(MBOrderDB.status().finished, true);
});
test('the daily check notices when IndexedDB and memory disagree', async function () {
  await move(10); var S = await boot(); await MBOrderDB.idle(); var t = S.storeTotals(); t.orders++; var c = await MBOrderDB.check(t); eq(c.ok, false); eq(MBOrderDB.status().lastCheck.ok, false);
});

/* ---------- automatic backups, protection ---------- */
test('automatic backups: one a day, the last 7 kept, each one can be restored', async function () {
  await boot({ fresh: true, ls: oldData(5) }); var text = JSON.stringify(MBBackup.build());
  for (var d = 1; d <= 9; d++) eq((await MBOrderDB.autoBackup(text, '2026-12-0' + d)).ok, true);
  eq((await MBOrderDB.autoBackup('other', '2026-12-09')).already, true, 'only one a day'); var l = await MBOrderDB.autoBackups(); eq(l.map(function (x) { return x.day; }), ['2026-12-09', '2026-12-08', '2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03']);
  var back = await MBOrderDB.autoBackupText('2026-12-09'); eq(back, text); eq(MBBackup.check(back).ok, true);
});
test('storage protection: asked once, the answer is reported, and missing support is not an error', async function () {
  await boot({ fresh: true }); eq(await MBOrderDB.protect(), null); var asked = 0; Object.defineProperty(global, 'navigator', { configurable: true, writable: true, value: { storage: { persist: async function () { asked++; return true; }, persisted: async function () { return asked > 0; } } } });
  eq(await MBOrderDB.protectedNow(), false); eq(await MBOrderDB.protect(), true); eq(await MBOrderDB.protect(), true); eq(asked, 1, 'asked only once'); Object.defineProperty(global, 'navigator', { configurable: true, writable: true, value: { storage: null } });
});

/* ---------- random actions and crashes ---------- */
test('300 random actions with random crashes and failing IndexedDB: every order that was accepted is still there, with its newest version', async function () {
  await move(5); var S = await boot(), seed = 4242; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  S.start(0, 'Ana'); var model = {}; S.sales().forEach(function (x) { model[x.id] = { del: false }; }); var crashes = 0;
  for (var i = 0; i < 300; i++) {
    var r = rnd(), ids = Object.keys(model);
    if (r < 0.5) { var o = sell(S); if (o) model[o.id] = { del: false }; }
    else if (r < 0.6 && ids.length) { var id = ids[Math.floor(rnd() * ids.length)]; if (!model[id].del && S.deleteSale(id, { mgr: true })) model[id].del = true; }
    else if (r < 0.66 && ids.length) { var id2 = ids[Math.floor(rnd() * ids.length)]; if (model[id2].del && S.restoreSale(id2, { mgr: true })) model[id2].del = false; }
    else if (r < 0.7) { idbFail = !idbFail; }
    else if (r < 0.78) { crashes++; S = await boot(); idbFail = false; if (!S.current()) S.start(0, 'Ana'); }      // the phone restarts (sometimes with IndexedDB behind)
    else if (r < 0.82) { await MBOrderDB.idle(); }
  }
  idbFail = false; await MBOrderDB.idle(); S = await boot(); var all = S.allSales(), byId = {}; all.forEach(function (x) { byId[x.id] = x; });
  Object.keys(model).forEach(function (id) { if (!byId[id]) throw new Error('order lost: ' + id); if (!!byId[id].del !== model[id].del) throw new Error('state wrong for ' + id); });
  eq(all.length, Object.keys(model).length, 'no extra orders and none missing (' + crashes + ' restarts)'); eq((await MBOrderDB.readTotals()).orders, all.length, 'IndexedDB agrees');
});

/* ---------- speed ---------- */
test('speed with 6,000 and 20,000 orders: the old storage against the new one (fake IndexedDB in Node, not a phone)', async function () {
  var out = [];
  for (var N of [6000, 20000]) {
    var d = oldData(N); await boot({ fresh: true, ls: d }); var S = MBShift; S.start(0, 'Ana');
    var t0 = process.hrtime.bigint(); sell(S); var lsAdd = Number(process.hrtime.bigint() - t0) / 1e6;
    store.marinabays_backup_v1 = JSON.stringify({ t: Date.now() }); t0 = process.hrtime.bigint(); var m = await MBOrderDB.migrate({ requireBackupWithin: 600000 }); var mig = Number(process.hrtime.bigint() - t0) / 1e6; if (!m.ok) throw new Error(m.error);
    store.marinabays_sales_v1 = 'x'; store.marinabays_shifts_v1 = 'x'; var f = JSON.parse(store.marinabays_orderstore_v1); f.dual = false; store.marinabays_orderstore_v1 = JSON.stringify(f);
    t0 = process.hrtime.bigint(); var S2 = await boot(); var hyd = Number(process.hrtime.bigint() - t0) / 1e6; S2.start(0, 'Ana');
    t0 = process.hrtime.bigint(); var a = sell(S2); var add = Number(process.hrtime.bigint() - t0) / 1e6; t0 = process.hrtime.bigint(); await MBOrderDB.idle(); var fl = Number(process.hrtime.bigint() - t0) / 1e6;
    var S3 = await boot(); eq(S3.sales().length, N + 2, 'all orders there after a restart (' + N + ', plus the two sold in the test)');
    out.push('     ' + N + ' orders: move ' + Math.round(mig) + ' ms, open the page (load all orders) ' + Math.round(hyd) + ' ms, save one sale ' + Math.round(add) + ' ms (old storage: ' + Math.round(lsAdd) + ' ms), IndexedDB confirms in ' + Math.round(fl) + ' ms');
    if (hyd > 8000 || add > 1500) throw new Error('too slow');
  }
  console.log(out.join('\n'));
});

(async function () {
  var fail = 0;
  for (var i = 0; i < tests.length; i++) { try { await tests[i].f(); console.log('PASS ' + tests[i].n); } catch (e) { fail++; console.log('FAIL ' + tests[i].n + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e)); } }
  console.log(fail ? fail + ' failed' : 'all ' + tests.length + ' passed'); process.exit(fail ? 1 : 0);
})();
