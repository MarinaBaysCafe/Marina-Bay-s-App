/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* Fixes after Phase 4: kitchen tickets leave the board when the shift ends, the per-shift report, no "-0.00". (The print queue and stock warning fixes are in
   tests-phase3-core.js and tests-phase2-core.js.) Real shift-lib.js, kitchen.js, reports.js on a fake storage. Run with:  node tests/tests-fixes-core.js */
var fs = require('fs'), path = require('path'), store = {};
global.localStorage = { getItem: function (k) { return k in store ? store[k] : null; }, setItem: function (k, v) { store[k] = String(v); }, removeItem: function (k) { delete store[k]; }, key: function (i) { return Object.keys(store)[i]; }, get length() { return Object.keys(store).length; } };
global.sessionStorage = global.localStorage; global.window = global; global.navigator = {}; global.addEventListener = function () {}; global.dispatchEvent = function () {}; global.Event = function () {};
global.document = { addEventListener: function () {}, getElementById: function () { return null; }, createElement: function () { return { style: {} }; }, body: null, readyState: 'complete' };
function src(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }
function boot(pre) {
  store = {}; ['MBShift', 'MBKitchen', 'MBReports', 'MBData', 'MBMoney', 'MBStock', 'MBProblems', 'MBVersion', 'MBConfig'].forEach(function (k) { delete global[k]; });
  Object.keys(pre || {}).forEach(function (k) { store[k] = typeof pre[k] === 'string' ? pre[k] : JSON.stringify(pre[k]); });
  ['money.js', 'menu-default.js', 'inventory-default.js', 'app-data.js', 'daily-inv.js', 'version.js', 'problems.js', 'shift-lib.js', 'kitchen.js', 'stock.js', 'pos-config.js', 'reports.js'].forEach(function (f) { (0, eval)(src('shared/js/' + f)); });
  return global.MBShift;
}
function eq(a, b, m) { var x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m ? m + ': ' : '') + 'expected ' + y + ' but got ' + x); }
var tests = []; function test(n, f) { tests.push({ n: n, f: f }); }
function sell(S, price, pay) { var g = price; var s = S.makeSale([{ name: 'Latte', price: g, qty: 1, addons: [] }], { disc: 0, discs: [], splits: [pay === 'gcash' ? { id: 'gcash', name: 'GCash', cash: false, amt: g } : { id: 'cash', name: 'Cash', cash: true, amt: g }], type: 'dine' }); S.addSale(s); return s; }
function tickets() { return JSON.parse(store.marinabays_kitchen_v1).tickets; }

test('ending a shift clears that shift\'s open kitchen tickets, and only that shift\'s', function () {
  var S = boot({ marinabays_kitchen_v1: { tickets: [
    { id: 't1', oid: 'o1', shift: 1, t: 1, items: [] }, { id: 't2', oid: 'o2', shift: 1, t: 2, items: [], done: 1, doneT: 5 }, { id: 't3', oid: 'o3', shift: 2, t: 3, items: [] }, { id: 't4', oid: 'o4', shift: null, t: 4, items: [] }, { id: 't5', oid: 'o5', shift: 1, t: 5, items: [], void: 1 }] } });
  S.start(100, 'Ana'); eq(S.current().no, 1); sell(S, 100); S.close('Ana', 200);
  var t = tickets(), by = {}; t.forEach(function (x) { by[x.id] = x; });
  eq([!!by.t1.done, !!by.t1.auto, typeof by.t1.doneT], [true, true, 'number'], 'the open ticket of the closed shift is cleared (marked done by the system)');
  eq(by.t2.doneT, 5, 'an already done ticket is not touched'); eq([!!by.t3.done, !!by.t4.done], [false, false], 'another shift\'s ticket and one with no shift stay');
  eq(MBKitchen.open().map(function (x) { return x.id; }).sort(), ['t3', 't4', 't5'].filter(function (id) { return !by[id].done; }).sort(), 'the kitchen board shows only what is still open');
  eq(MBKitchen.recent().some(function (x) { return x.id === 't1'; }), true, 'Recall can still bring it back');
});
test('ending a shift with nothing on the kitchen board changes nothing and does not crash', function () {
  var S = boot({}); S.start(0, 'Ana'); sell(S, 50); var before = store.marinabays_kitchen_v1; S.close('Ana', 50); eq(store.marinabays_kitchen_v1, before);
  var S2 = boot({ marinabays_kitchen_v1: '{bad' }); S2.start(0, 'Ana'); eq(!!S2.close('Ana', 0), true, 'a broken kitchen list does not stop the shift from closing');
});
test('the shift report: one row per shift with its money and cash count, deleted and other-mode shifts left out, total adds up', function () {
  var S = boot({}); var d = S.phDate(Date.now());
  S.start(500, 'Ana'); sell(S, 100); sell(S, 50, 'gcash'); S.close('Bo', 590);       // expected 500 + 100 = 600, counted 590
  S.start(100, 'Cy'); sell(S, 70); S.close('Cy', 170); S.start(0, 'Di'); sell(S, 40);
  var r = MBReports.shiftsReport(d, d); eq(r.rows.map(function (x) { return [x.no, x.open, x.orders]; }), [[1, false, 2], [2, false, 1], [3, true, 1]]);
  var a = r.rows[0]; eq([a.openedBy, a.closedBy, a.gross, a.net, a.cash, a.ewallet, a.startCash, a.expected, a.actual, a.diff], ['Ana', 'Bo', 15000, 15000, 10000, 5000, 50000, 60000, 59000, -1000]);
  eq([r.rows[2].actual, r.rows[2].diff, r.rows[2].net], [null, null, 4000], 'the open shift has no counted cash yet');
  eq([r.total.orders, r.total.net, r.total.diff], [4, 15000 + 7000 + 4000, -1000]);
  S.deleteShift(2, { mgr: true, why: 'x' }); r = MBReports.shiftsReport(d, d); eq(r.rows.map(function (x) { return x.no; }), [1, 3]); eq(r.deleted, 1, 'a deleted shift is counted separately, not in the rows');
  eq(MBReports.shiftsReport('2020-01-01', '2020-01-02').rows.length, 0, 'other dates');
  var csv = MBReports.shiftsCsv(r).split('\r\n'); eq(csv[0].indexOf('Shift,POS,Opened by,Closed by,Opened,Closed,Orders') === 0, true); eq(csv.length, 4, 'header, 2 shifts, total'); eq(csv[1].split(',')[0], '1'); eq(/open$/.test(csv[2]), true);
});
test('shift totals add up to the day totals and the tax report (generated shifts, discounts, deletions)', function () {
  var S = boot({}), M = MBMoney, seed = 11; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  for (var sh = 1; sh <= 3; sh++) { S.start(500, 'Ana'); for (var i = 0; i < 30; i++) { var g = Math.round((50 + rnd() * 150) * 100), pct = [0, 0, 10, 20][Math.floor(rnd() * 4)], dC = Math.round(g * pct / 100);
    var s = S.makeSale([{ name: 'I' + (i % 5), price: g / 100, qty: 1, addons: [] }], { disc: dC / 100, discs: dC ? [{ name: 'Promo', amt: dC / 100 }] : [], splits: [{ id: 'cash', name: 'Cash', cash: true, amt: (g - dC) / 100 }], type: 'dine' }); S.addSale(s); if (rnd() < 0.05) S.deleteSale(s.id, { mgr: true }); }
    S.close('Ana', 0); }
  var d = S.phDate(Date.now()), r = MBReports.shiftsReport(d, d), day = S.day(d), tax = MBReports.taxReport(d, d).total;
  eq(r.total.orders, day.orders); eq(M.fromC(r.total.net), day.net); eq(r.total.net, tax.net); eq(r.total.gross, tax.gross); eq(r.rows.length, 3);
});
test('money is never shown as -0.00 or NaN', function () {
  boot({}); var P = MBData.peso; eq([P(-0), P(-0.001), P(0.004), P(NaN), P(undefined), P(1234.5), P(-5), P(0.005)], ['₱0.00', '₱0.00', '₱0.00', '₱0.00', '₱0.00', '₱1,234.50', '₱-5.00', '₱0.01']);
});

(async function () {
  var fail = 0;
  for (var i = 0; i < tests.length; i++) { try { await tests[i].f(); console.log('PASS ' + tests[i].n); } catch (e) { fail++; console.log('FAIL ' + tests[i].n + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e)); } }
  console.log(fail ? fail + ' failed' : 'all ' + tests.length + ' passed'); process.exit(fail ? 1 : 0);
})();
