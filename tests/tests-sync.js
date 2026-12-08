/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* Two-phone sync simulation. Runs the real cloud.js against a fake in-memory Firestore. Run all tests with:  node tests/run.js */
var vm = require('vm'), fs = require('fs'), path = require('path');
var CLOUD = fs.readFileSync(path.join(__dirname, '..', 'shared', 'js', 'cloud.js'), 'utf8');
var INV = 'marinabays_inventory_v1', EXP = 'marinabays_expenses_v1';
var tick = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 15); }); };

function makeDb() { return { colls: {}, clock: 1000, listeners: [], writes: 0 }; }
function coll(db, c) { return db.colls[c] || (db.colls[c] = {}); }
function put(db, c, d) {
  db.clock += 1; db.writes += 1;
  coll(db, c)[d.id] = { v: d.data.v, d: d.data.d, by: d.data.by, s: db.clock };
  db.listeners.filter(function (l) { return l.coll === c; }).forEach(function (l) { deliver(l, [{ id: d.id, v: d.data.v, d: d.data.d ? 1 : 0, s: db.clock }]); });
}
function deliver(l, docs) {
  if (!l.phone.online || l.phone.hold) { l.queue = l.queue.concat(docs); return; }
  setTimeout(function () { l.cb(docs, false); }, 0);
}
function makeBackend(db, phone) {
  return {
    init: function () { return Promise.resolve(); },
    onAuth: function (cb) { setTimeout(function () { cb({ email: phone.name + '@x.com', uid: phone.name }); }, 0); },
    signIn: function () { return Promise.resolve(); }, signInGoogle: function () { return Promise.resolve(); }, signOut: function () { return Promise.resolve(); },
    setMany: async function (c, docs) { if (phone.quota) { phone.calls = (phone.calls || 0) + 1; var qe = new Error('Quota exceeded.'); qe.code = 'resource-exhausted'; throw qe; } if (!phone.online) throw new Error('Failed to get document because the client is offline.'); docs.forEach(function (d) { put(db, c, d); }); },
    publishMenu: async function (json, email) { if (!phone.online) throw new Error('Failed to get document because the client is offline.'); db.public = { json: json, by: email }; },
    setManyChecked: async function (c, docs, H) {
      if (phone.quota) { phone.calls = (phone.calls || 0) + 1; var qe = new Error('Quota exceeded.'); qe.code = 'resource-exhausted'; throw qe; }
      if (!phone.online) throw new Error('Failed to get document because the client is offline.');
      var res = { written: [], conflicts: [] };
      docs.forEach(function (d) {
        var x = coll(db, c)[d.id];
        if (x && !(H(String(x.v || '')) === d.expect.h && (x.d ? 1 : 0) === d.expect.d)) res.conflicts.push({ id: d.id, v: x.v, d: x.d ? 1 : 0, s: x.s });
        else { put(db, c, d); res.written.push(d.id); }
      });
      return res;
    },
    // a list read ONE time (no listener stays open). phone.readFail = an error code to throw, as a refused or failed read.
    read: async function (c, since) {
      (phone.readLog = phone.readLog || []).push(c);
      if (phone.readFail) { var re = new Error('read failed'); re.code = phone.readFail; throw re; }
      if (!phone.online) return { docs: [], fromCache: true };
      var ids = Object.keys(coll(db, c)).filter(function (id) { return coll(db, c)[id].s >= (since || 0); });
      return { docs: ids.map(function (id) { var x = coll(db, c)[id]; return { id: id, v: x.v, d: x.d ? 1 : 0, s: x.s }; }), fromCache: false };
    },
    listen: function (c, since, cb) {
      (phone.listenLog = phone.listenLog || []).push(c);
      var l = { coll: c, cb: cb, phone: phone, queue: [] }; db.listeners.push(l);
      var docs = Object.keys(coll(db, c)).filter(function (id) { return coll(db, c)[id].s >= (since || 0); }).map(function (id) { var x = coll(db, c)[id]; return { id: id, v: x.v, d: x.d ? 1 : 0, s: x.s }; });
      deliver(l, docs.length || !since ? docs : []);
      if (!docs.length) setTimeout(function () { if (phone.online && !phone.hold) cb([], false); }, 0);
      return function () { db.listeners = db.listeners.filter(function (x) { return x !== l; }); };
    }
  };
}
function makePhone(name, db, opts) {
  opts = opts || {};
  var phone = { name: name, online: true, hold: false, failKey: null, reloads: 0, handlers: {}, btn: { onclick: null }, els: [] };
  function Store() { this.m = {}; }
  Store.prototype.getItem = function (k) { return k in this.m ? this.m[k] : null; };
  Store.prototype.setItem = function (k, v) { if (phone.failKey === k) throw new Error('QuotaExceededError'); this.m[k] = String(v); };
  Store.prototype.removeItem = function (k) { delete this.m[k]; };
  var ls = new Store(); phone.ls = ls;
  Object.keys(opts.preload || {}).forEach(function (k) { ls.m[k] = JSON.stringify(opts.preload[k]); });
  Object.keys(opts.raw || {}).forEach(function (k) { ls.m[k] = opts.raw[k]; });   // the storage a phone had at the end of an earlier page load
  ls.m.marinabays_cloud_on = '1';
  var sb = { Storage: Store, localStorage: ls, sessionStorage: new Store(), console: console, JSON: JSON, Date: Date, Math: Math, Promise: Promise, Object: Object, Array: Array, String: String, Number: Number, Error: Error, RegExp: RegExp,
             setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: function () {}, parseInt: parseInt, parseFloat: parseFloat, isNaN: isNaN };
  sb.window = sb;
  sb.addEventListener = function (t, f) { phone.handlers[t] = f; };
  sb.location = { reload: function () { phone.reloads++; } };
  sb.MB_FIREBASE_CONFIG = { projectId: 'test' };
  sb.MBCloudBackend = makeBackend(db, phone);
  sb.document = {
    currentScript: { getAttribute: function (k) { return k === 'data-uses' ? (opts.uses || '') : k === 'data-listen' ? (opts.listen == null ? null : opts.listen) : null; } }, hidden: false, addEventListener: function () {},
    getElementById: function (id) { return phone.els.filter(function (e) { return e.id === id; })[0] || null; },
    createElement: function () { return { style: {}, id: '', querySelector: function () { return phone.btn; } }; },
    body: { appendChild: function (el) { phone.els.push(el); } }
  };
  vm.createContext(sb); vm.runInContext(CLOUD, sb);
  phone.cloud = sb.MBCloud;
  phone.get = function (k) { var v = ls.getItem(k); return v ? JSON.parse(v) : null; };
  phone.set = function (k, o) { ls.setItem(k, JSON.stringify(o)); };
  phone.goOffline = function () { phone.online = false; };
  phone.goOnline = function () { phone.online = true; phone.release(); };
  phone.release = function () { phone.hold = false; if (!phone.online) return; db.listeners.filter(function (l) { return l.phone === phone; }).forEach(function (l) { var last = {}; l.queue.forEach(function (d) { last[d.id] = d; }); var q = Object.keys(last).map(function (k) { return last[k]; }); l.queue = []; if (q.length) setTimeout(function () { l.cb(q, false); }, 0); }); };
  return phone;
}
async function settle(phones, rounds) {
  for (var i = 0; i < (rounds || 6); i++) { phones.forEach(function (p) { p.cloud.syncNow(); }); await tick(20); }
}
function pendingTotal(p) { var t = 0, o = p.cloud.pending(); Object.keys(o).forEach(function (k) { t += o[k]; }); return t; }
function days(p, day) { var o = p.get(EXP); return ((o && o.days && o.days[day]) || []).map(function (e) { return e.id; }).sort(); }
function qty(p, id) { var o = p.get(INV); var it = o && o.items.filter(function (i) { return i.id === id; })[0]; return it ? it.qty : undefined; }
function cloudDoc(db, c, id) { var x = coll(db, c)[id]; return x ? JSON.parse(x.v) : undefined; }
function eq(a, b) { var x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error('expected ' + y + ' but got ' + x); }

var D1 = '2026-11-17';
var inv0 = function (q) { return { items: [{ id: 'cup', name: 'Cups', qty: q, unit: 'pcs' }, { id: 'lid', name: 'Lids', qty: 50, unit: 'pcs' }], countedOn: '', layout: 1 }; };
var exp0 = function (list) { var d = {}; d[D1] = list; return { days: d, cats: ['Food'], lastCat: '', lastSrc: 'cash' }; };
var E = function (id, amt) { return { id: id, amt: amt, cat: 'Food', note: '', src: 'cash', t: 1 }; };

async function pair(q, list, optsB) {
  var db = makeDb();
  var A = makePhone('A', db, { preload: (function () { var o = {}; o[INV] = inv0(q); o[EXP] = exp0(list); return o; })() });
  await settle([A]);
  var B = makePhone('B', db, optsB || {});
  await settle([A, B]);
  return { db: db, A: A, B: B };
}
var tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }

test('new phone downloads what another phone uploaded', async function () {
  var x = await pair(100, [E('e1', 10)]);
  eq(qty(x.B, 'cup'), 100); eq(days(x.B, D1), ['e1']);
});
test('two phones add expenses on the same day while offline: both are kept', async function () {
  var x = await pair(100, [E('e1', 10)]);
  x.A.goOffline(); x.B.goOffline();
  var a = x.A.get(EXP); a.days[D1].push(E('eA', 20)); x.A.set(EXP, a);
  var b = x.B.get(EXP); b.days[D1].push(E('eB', 30)); x.B.set(EXP, b);
  x.A.goOnline(); await settle([x.A, x.B]); x.B.goOnline(); await settle([x.A, x.B]);
  eq(days(x.A, D1), ['e1', 'eA', 'eB']); eq(days(x.B, D1), ['e1', 'eA', 'eB']);
  eq(cloudDoc(x.db, 'sync_expenses', 'day:' + D1).map(function (e) { return e.id; }).sort(), ['e1', 'eA', 'eB']);
});
test('one phone deletes an expense, the other adds one: the delete stays and the new one is kept', async function () {
  var x = await pair(100, [E('e1', 10), E('e2', 20)]);
  x.A.goOffline(); x.B.goOffline();
  var a = x.A.get(EXP); a.days[D1] = a.days[D1].filter(function (e) { return e.id !== 'e1'; }); x.A.set(EXP, a);
  var b = x.B.get(EXP); b.days[D1].push(E('e3', 5)); x.B.set(EXP, b);
  x.A.goOnline(); await settle([x.A, x.B]); x.B.goOnline(); await settle([x.A, x.B]);
  eq(days(x.A, D1), ['e2', 'e3']); eq(days(x.B, D1), ['e2', 'e3']);
});
test('the order of the categories (Drinks, Food...) travels with the menu and a reorder on one phone reaches the other', async function () {
  var K = 'marinabays_menu_v1', cats = [{ id: 'a', name: 'Hot', group: 'Drinks' }, { id: 'b', name: 'Mains', group: 'Food' }];
  var x = await pair(100, []);
  x.A.set(K, { categories: cats, items: [], addonGroups: [], groups: ['Drinks', 'Food'] }); await settle([x.A, x.B]);
  eq(x.B.get(K).groups, ['Drinks', 'Food']);
  x.B.set(K, { categories: cats, items: [], addonGroups: [], groups: ['Food', 'Pastries', 'Drinks'] }); await settle([x.A, x.B]);
  eq(x.A.get(K).groups, ['Food', 'Pastries', 'Drinks']);
});
var CFGK = 'marinabays_config_v1';
test('a changed setting on one phone reaches the other, and the other phone does not upload its old copy over it', async function () {
  var x = await pair(100, []);
  x.A.set(CFGK, { a: 1 }); await settle([x.A, x.B]); eq(x.B.get(CFGK), { a: 1 });
  x.A.set(CFGK, { a: 2 }); await settle([x.A, x.B]);
  eq(x.B.get(CFGK), { a: 2 }); eq(x.A.get(CFGK), { a: 2 }); eq(cloudDoc(x.db, 'sync_config', 'cfg'), { a: 2 });
});
test('the second phone can change it back and the first one follows (no ping-pong)', async function () {
  var x = await pair(100, []);
  x.A.set(CFGK, { a: 1 }); await settle([x.A, x.B]);
  x.B.set(CFGK, { a: 3 }); await settle([x.A, x.B]);
  eq(x.A.get(CFGK), { a: 3 }); eq(x.B.get(CFGK), { a: 3 }); eq(cloudDoc(x.db, 'sync_config', 'cfg'), { a: 3 });
});
test('two phones change the same setting while offline: nothing is lost silently, both end up the same', async function () {
  var x = await pair(100, []);
  x.A.set(CFGK, { a: 1 }); await settle([x.A, x.B]);
  x.A.goOffline(); x.B.goOffline(); x.A.set(CFGK, { a: 'A' }); x.B.set(CFGK, { a: 'B' });
  x.A.goOnline(); await settle([x.A, x.B]); x.B.goOnline(); await settle([x.A, x.B]);
  eq(JSON.stringify(x.A.get(CFGK)), JSON.stringify(x.B.get(CFGK)));
});
var AVAIL = 'marinabays_avail_v1';
test('out of stock: marking an item on one phone reaches the other, and putting it back reaches the first', async function () {
  var x = await pair(100, [E('e1', 10)]);
  x.A.set(AVAIL, { i1: { o: 1, t: 100 } }); await settle([x.A, x.B]);
  eq(x.B.get(AVAIL), { i1: { o: 1, t: 100 } }); eq(cloudDoc(x.db, 'sync_avail', 'i:i1'), { o: 1, t: 100 });
  x.B.set(AVAIL, { i1: { o: 0, t: 200 }, i2: { o: 1, t: 150 } }); await settle([x.A, x.B]);
  eq(x.A.get(AVAIL), { i1: { o: 0, t: 200 }, i2: { o: 1, t: 150 } });
});
test('two phones sell stock at the same time: both sales count', async function () {
  var x = await pair(100, []);
  x.A.goOffline(); x.B.goOffline();
  var a = x.A.get(INV); a.items[0].qty = 95; x.A.set(INV, a);
  var b = x.B.get(INV); b.items[0].qty = 97; x.B.set(INV, b);
  x.A.goOnline(); await settle([x.A, x.B]); x.B.goOnline(); await settle([x.A, x.B]);
  eq(qty(x.A, 'cup'), 92); eq(qty(x.B, 'cup'), 92); eq(cloudDoc(x.db, 'sync_inventory', 'item:cup').qty, 92);
});
test('a restock on one phone and a sale on an offline phone: both count', async function () {
  var x = await pair(100, []);
  x.B.goOffline();
  var a = x.A.get(INV); a.items[0].qty = 200; x.A.set(INV, a); await settle([x.A]);
  var b = x.B.get(INV); b.items[0].qty = 99; x.B.set(INV, b);
  x.B.goOnline(); await settle([x.A, x.B]);
  eq(qty(x.A, 'cup'), 199); eq(qty(x.B, 'cup'), 199);
});
test('phone comes online and uploads BEFORE it hears about the other change: it merges instead of overwriting', async function () {
  var x = await pair(100, []);
  x.B.goOffline();
  var b = x.B.get(INV); b.items[0].qty = 97; x.B.set(INV, b);
  var a = x.A.get(INV); a.items[0].qty = 95; x.A.set(INV, a); await settle([x.A]);
  x.B.hold = true; x.B.online = true;
  await settle([x.A, x.B]);
  x.B.release(); await settle([x.A, x.B]);
  eq(qty(x.A, 'cup'), 92); eq(qty(x.B, 'cup'), 92); eq(cloudDoc(x.db, 'sync_inventory', 'item:cup').qty, 92);
});
test('quantity never goes below zero when both phones sold the last items', async function () {
  var x = await pair(3, []);
  x.A.goOffline(); x.B.goOffline();
  var a = x.A.get(INV); a.items[0].qty = 0; x.A.set(INV, a);
  var b = x.B.get(INV); b.items[0].qty = 0; x.B.set(INV, b);
  x.A.goOnline(); await settle([x.A, x.B]); x.B.goOnline(); await settle([x.A, x.B]);
  eq(qty(x.A, 'cup'), 0); eq(qty(x.B, 'cup'), 0);
});
test('a page that holds stock in memory waits for Refresh, and does not upload over the other phone meanwhile', async function () {
  var x = await pair(100, [], { uses: 'inventory' });
  x.B.handlers.pointerdown && x.B.handlers.pointerdown();       // the person already touched the page
  x.B.goOffline();
  var b = x.B.get(INV); b.items[0].qty = 97; x.B.set(INV, b);
  var a = x.A.get(INV); a.items[0].qty = 95; x.A.set(INV, a); await settle([x.A]);
  x.B.goOnline(); await settle([x.A, x.B]);
  eq(cloudDoc(x.db, 'sync_inventory', 'item:cup').qty, 95);      // not overwritten by 97
  eq(qty(x.B, 'cup'), 97);                                       // the page's own data is untouched until Refresh
  if (!x.B.btn.onclick) throw new Error('no Refresh bar shown');
  x.B.btn.onclick(); await settle([x.A, x.B]);
  eq(qty(x.B, 'cup'), 92); eq(cloudDoc(x.db, 'sync_inventory', 'item:cup').qty, 92); eq(x.B.reloads > 0, true);
});
test('a page watches only the lists it shows (fewer Firestore reads), but still uploads the others', async function () {
  var x = await pair(100, [E('e1', 10)]);
  var keep = {}; Object.keys(x.B.ls.m).forEach(function (k) { try { keep[k] = JSON.parse(x.B.ls.m[k]); } catch (e) {} });
  var C = makePhone('C', x.db, { preload: keep, uses: 'inventory' });
  await settle([x.A, C]);
  var n = x.db.listeners.filter(function (l) { return l.phone === C; }).length;
  eq(n, 1);                                                      // only the stock list, not all 12
  var e = C.get(EXP); e.days[D1].push(E('eC', 7)); C.set(EXP, e); await settle([x.A, C]);
  eq(days(x.A, D1), ['e1', 'eC']);                               // a list it does not watch still uploads
});
test('when Firestore says the daily quota is used up, the phone stops retrying and keeps the data', async function () {
  var x = await pair(100, [E('e1', 10)]);
  x.A.quota = true;
  var a = x.A.get(EXP); a.days[D1].push(E('eA', 20)); x.A.set(EXP, a);
  await settle([x.A], 4); await tick(3000);
  if (!(x.A.calls >= 1)) throw new Error('never tried');
  if (x.A.calls > 3) throw new Error('kept retrying: ' + x.A.calls + ' calls');
  eq(days(x.A, D1), ['e1', 'eA']);                               // nothing lost on the phone
});
test('storage full on a phone does not delete anything in the cloud, and it recovers later', async function () {
  var x = await pair(100, [E('e1', 10)]);
  var before = Object.keys(coll(x.db, 'sync_inventory')).length;
  var C = makePhone('C', x.db, {}); C.failKey = INV;
  await settle([x.A, x.B, C], 8);
  var docs = coll(x.db, 'sync_inventory'), deleted = Object.keys(docs).filter(function (k) { return docs[k].d; });
  eq(Object.keys(docs).length, before); eq(deleted, []);
  eq(C.cloud.status().state, 'error');
  C.failKey = null; C.cloud.resync(); await settle([x.A, x.B, C], 8);
  eq(qty(C, 'cup'), 100); eq(deleted.length, 0);
});
test('everything settles: no pending changes and a second round writes nothing', async function () {
  var x = await pair(100, [E('e1', 10)]);
  x.A.goOffline(); x.B.goOffline();
  var a = x.A.get(INV); a.items[0].qty = 90; x.A.set(INV, a);
  var b = x.B.get(INV); b.items[0].qty = 80; x.B.set(INV, b);
  var b2 = x.B.get(EXP); b2.days[D1].push(E('eB', 1)); x.B.set(EXP, b2);
  x.A.goOnline(); x.B.goOnline(); await settle([x.A, x.B], 8);
  eq(pendingTotal(x.A), 0); eq(pendingTotal(x.B), 0);
  var w = x.db.writes; await settle([x.A, x.B], 4); eq(x.db.writes, w);
  eq(qty(x.A, 'cup'), 70); eq(qty(x.B, 'cup'), 70);
});

test('publishing the public menu works when signed in and says why when not', async function () {
  var db = makeDb(), A = makePhone('A', db, {}); await settle([A]);
  await A.cloud.publishMenu('{"v":1,"cats":[]}'); eq(db.public, { json: '{"v":1,"cats":[]}', by: 'A@x.com' });
  A.goOffline(); var err = ''; try { await A.cloud.publishMenu('{}'); } catch (e) { err = e.message; } if (!/offline/.test(err)) throw new Error('no offline error: ' + err);
});
var SALES = 'marinabays_sales_v1';
function bigSales(n) { var a = []; for (var i = 0; i < n; i++) a.push({ id: 'sale-' + i, rno: '#1-' + (i + 1), t: 1000 + i, shift: 1, n: i + 1, lines: [{ name: 'Spanish Latte', opt: '16 oz Iced', price: 120, addons: [{ n: 'Extra shot', p: 30 }], note: 'less sugar', qty: 1, cup: '16oz dabba', lid: 'Flat lids' }], gross: 150, disc: 0, net: 150, pay: 'cash', ca: 150, pays: [], discs: [], tend: 200, change: 50, ref: 0 }); return { sales: a }; }
test('the sync memory is small: sales are kept as short fingerprints, not a second full copy', async function () {
  var db = makeDb(), pre = {}; pre[SALES] = bigSales(300);
  var A = makePhone('A', db, { preload: pre }); await settle([A]);
  var meta = JSON.parse(A.ls.getItem('marinabays_sync_v2')), recs = meta.ds.sales.rec, ids = Object.keys(recs);
  eq(ids.length, 300); eq(Object.keys(recs[ids[0]]).sort(), ['d', 'h']);
  var dataSize = A.ls.getItem(SALES).length, metaSize = A.ls.getItem('marinabays_sync_v2').length;
  if (metaSize > dataSize * 0.25) throw new Error('sync memory ' + metaSize + ' is more than a quarter of the data ' + dataSize);
  eq(pendingTotal(A), 0);
});
test('changing one sale uploads only that sale', async function () {
  var db = makeDb(), pre = {}; pre[SALES] = bigSales(50);
  var A = makePhone('A', db, { preload: pre }); await settle([A]);
  var w = db.writes, o = A.get(SALES); o.sales[7].cor = 1; A.set(SALES, o); await settle([A]);
  eq(db.writes - w, 1);
});
test('upgrade from the older sync memory: nothing is uploaded again and nothing is lost', async function () {
  var db = makeDb(), pre = {}; pre[SALES] = bigSales(40); pre[INV] = inv0(100); pre[EXP] = exp0([E('e1', 10)]);
  var A = makePhone('A', db, { preload: pre }); await settle([A]);
  var v1 = { v: 1, last: 0, ds: {} };
  Object.keys(db.colls).forEach(function (c) { var n = c.replace('sync_', ''), rec = {}; Object.keys(db.colls[c]).forEach(function (id) { rec[id] = { v: db.colls[c][id].v, d: db.colls[c][id].d ? 1 : 0 }; }); v1.ds[n] = { init: true, since: 0, rec: rec }; });
  var pre2 = {}; pre2[SALES] = A.get(SALES); pre2[INV] = A.get(INV); pre2[EXP] = A.get(EXP); pre2.marinabays_sync_v1 = v1;
  var w = db.writes, C = makePhone('C', db, { preload: pre2 }); await settle([C], 5);
  eq(db.writes, w); eq(pendingTotal(C), 0);
  if (!C.ls.getItem('marinabays_sync_v2')) throw new Error('no new sync memory written');
  if (!C.ls.getItem('marinabays_sync_v1')) throw new Error('older sync memory removed too early');
  var o = C.get(SALES); o.sales[3].cor = 1; C.set(SALES, o); await settle([C]);
  eq(db.writes - w, 1);
});

/* ---------- daily inventory sheets (one record per day and sheet, merged field by field) ---------- */
var DI = 'marinabays_dailyinv_v1', DAY = '2026-11-27';
function sheet0() { var r = {}; r['Dome lids'] = { o: '10', i: '', u: '', b: '' }; r['Fresh milk'] = { o: '4', i: '', u: '', b: '' }; var o = { v: 2, sheets: { bar: '# A\nDome lids\nFresh milk' }, days: {}, settings: { theme: 'auto' } }; o.days[DAY] = { bar: { staff: '', rows: r } }; return o; }
function rowOf(p, name) { return p.get(DI).days[DAY].bar.rows[name]; }
test('daily inventory: a closed shift on one phone and a count on another phone both stay', async function () {
  var db = makeDb(), pre = {}; pre[DI] = sheet0();
  var A = makePhone('A', db, { preload: pre }), B = makePhone('B', db, { preload: JSON.parse(JSON.stringify(pre)) }); await settle([A, B]);
  B.goOffline();
  var a = A.get(DI); a.days[DAY].bar.rows['Dome lids'].u = '7'; a.days[DAY].bar.rows['Dome lids'].a = '7'; A.set(DI, a);                  // the POS phone: shift closed
  var b = B.get(DI); b.days[DAY].bar.rows['Fresh milk'].u = '2'; b.days[DAY].bar.rows['Dome lids'].i = '20'; B.set(DI, b);              // the barista phone: counting
  await settle([A]); B.goOnline(); await settle([A, B], 8);
  [A, B].forEach(function (p) { eq([rowOf(p, 'Dome lids').u, rowOf(p, 'Dome lids').a, rowOf(p, 'Dome lids').i, rowOf(p, 'Fresh milk').u], ['7', '7', '20', '2']); });
  eq(pendingTotal(A) + pendingTotal(B), 0);
});
test('daily inventory: one small record per day and sheet, not one per item', async function () {
  var db = makeDb(), pre = {}; pre[DI] = sheet0();
  var A = makePhone('A', db, { preload: pre }); await settle([A]);
  var ids = Object.keys(coll(db, 'sync_dailyinv')).sort();
  eq(ids, ['d:' + DAY + '|bar', 'l:bar']);
});
test('daily inventory: item names with slashes or symbols are safe (they are not in the record id)', async function () {
  var db = makeDb(), pre = {}, o = sheet0(); o.days[DAY].bar.rows['A/B & C (1/2)'] = { o: '', i: '1', u: '', b: '' }; pre[DI] = o;
  var A = makePhone('A', db, { preload: pre }), B = makePhone('B', db, {}); await settle([A, B]);
  eq(rowOf(B, 'A/B & C (1/2)').i, '1');
  Object.keys(coll(db, 'sync_dailyinv')).forEach(function (id) { if (id.indexOf('/') > -1) throw new Error('slash in id ' + id); });
});
test('daily inventory: clearing every day (Start fresh) clears it on the other phone, lists stay', async function () {
  var db = makeDb(), pre = {}; pre[DI] = sheet0();
  var A = makePhone('A', db, { preload: pre }), B = makePhone('B', db, {}); await settle([A, B]);
  var a = A.get(DI); a.days = {}; A.set(DI, a); await settle([A, B], 8);
  eq(Object.keys(B.get(DI).days), []); eq(typeof B.get(DI).sheets.bar, 'string');
});

/* ---------- which lists a page listens to (Phase 1 of the free-reads work) ---------- */
function liveOf(db, p) { return db.listeners.filter(function (l) { return l.phone === p; }).map(function (l) { return l.coll; }).sort(); }
function listenedOf(p) { return (p.listenLog || []).slice().sort(); }
function readOf(p) { return (p.readLog || []).slice().sort(); }
function allReady(p) { return p.cloud.names.every(function (n) { return p.cloud.ready(n); }); }
function savedStorage(p) { var o = {}; Object.keys(p.ls.m).forEach(function (k) { o[k] = p.ls.m[k]; }); return o; }
async function seeded() {            // a cloud that already holds an inventory and one expense day, written by phone A
  var db = makeDb(), pre = {}; pre[INV] = inv0(100); pre[EXP] = exp0([E('e1', 10)]);
  var A = makePhone('A', db, { preload: pre }); await settle([A]);
  return { db: db, A: A };
}
test('data-listen="none": a new phone opens no listener, reads every list once, and gets the data', async function () {
  var x = await seeded(), N = makePhone('N', x.db, { listen: 'none' }); await settle([N]);
  eq(liveOf(x.db, N), []); eq(listenedOf(N), []); eq(readOf(N).length, 12);
  eq(qty(N, 'cup'), 100); eq(days(N, D1), ['e1']); eq(allReady(N), true);
});
test('data-listen="none": the next page load reads nothing and still uploads its own change', async function () {
  var x = await seeded(), N = makePhone('N', x.db, { listen: 'none' }); await settle([N]);
  var N2 = makePhone('N2', x.db, { listen: 'none', raw: savedStorage(N) }); await settle([N2]);
  eq(liveOf(x.db, N2), []); eq(listenedOf(N2), []); eq(readOf(N2), []);
  var o = N2.get(EXP); o.days[D1].push(E('e2', 5)); N2.set(EXP, o); await settle([N2], 8);
  eq(cloudDoc(x.db, 'sync_expenses', 'day:' + D1).map(function (e) { return e.id; }).sort(), ['e1', 'e2']);
  eq(readOf(N2), []);               // uploading is a write, it needs no read and no listener
});
test('a page watches only the lists it shows; the rest were read once and are not watched', async function () {
  var x = await seeded(), P = makePhone('P', x.db, { uses: 'expenses', listen: 'expenses' }); await settle([P]);
  eq(liveOf(x.db, P), ['sync_expenses']); eq(listenedOf(P), ['sync_expenses']);
  eq(readOf(P).length, 11); eq(allReady(P), true);
  var P2 = makePhone('P2', x.db, { uses: 'expenses', listen: 'expenses', raw: savedStorage(P) }); await settle([P2]);
  eq(listenedOf(P2), ['sync_expenses']); eq(readOf(P2), []);          // second page load: one listener, no full read again
});
test('a page with data-uses and no data-listen listens to its data-uses lists only', async function () {
  var x = await seeded(), P = makePhone('P', x.db, { uses: 'inventory,expenses' }); await settle([P]);
  eq(liveOf(x.db, P), ['sync_expenses', 'sync_inventory']); eq(readOf(P).length, 10);
});
test('a change in a list the page does not watch reaches it only when it reads', async function () {
  var x = await seeded(), N = makePhone('N', x.db, { listen: 'none' }); await settle([N]);
  var a = x.A.get(INV); a.items[0].qty = 77; x.A.set(INV, a); await settle([x.A, N]);
  eq(qty(N, 'cup'), 100);                                              // not watched, so not here yet
  var before = readOf(N).length, r = await N.cloud.pullNow();
  eq(r, { ok: 12, failed: 0 }); eq(readOf(N).length - before, 12); eq(qty(N, 'cup'), 77);
  eq(liveOf(x.db, N), []);                                             // and still no listener
});
test('Sync now: a change made on this phone while it waited is uploaded after the read', async function () {
  var x = await seeded(), N = makePhone('N', x.db, { listen: 'none' }); await settle([N]);
  var o = N.get(EXP); o.days[D1].push(E('eN', 7)); N.set(EXP, o);
  var r = await N.cloud.pullNow(); await tick(40);
  eq(r.failed, 0); eq(pendingTotal(N), 0);
  eq(cloudDoc(x.db, 'sync_expenses', 'day:' + D1).map(function (e) { return e.id; }).sort(), ['e1', 'eN']);
});
test('offline: nothing is marked as read, no data is lost, and it reads again when online', async function () {
  var db = makeDb(), pre = {}; pre[EXP] = exp0([E('e9', 3)]);
  var N = makePhone('N', db, { listen: 'none', preload: pre }); N.goOffline(); await tick(40);
  eq(N.cloud.ready('expenses'), false); eq(days(N, D1), ['e9']);       // not read, local data untouched
  N.goOnline(); await settle([N], 4);
  var r = await N.cloud.pullNow(); await tick(30);
  eq(r.failed, 0); eq(N.cloud.ready('expenses'), true);
  eq(cloudDoc(db, 'sync_expenses', 'day:' + D1).map(function (e) { return e.id; }), ['e9']);     // the phone's own record went up
  eq(days(N, D1), ['e9']);
});
test('a failed first read waits 10 minutes instead of repeating on every page load', async function () {
  var x = await seeded(), N = makePhone('N', x.db, { listen: 'none' }); N.readFail = 'permission-denied'; N.online = true;
  await settle([N], 2);
  var first = readOf(N).length; eq(first >= 1, true); eq(allReady(N), false);
  var N2 = makePhone('N2', x.db, { listen: 'none', raw: savedStorage(N) }); N2.readFail = 'permission-denied'; await settle([N2], 2);
  eq(readOf(N2), []);                                                  // waiting, no new read
  N2.readFail = null; var r = await N2.cloud.pullNow();                // the person pressing Sync now may retry
  eq(r.failed, 0); eq(allReady(N2), true);
});
test('the first read of a list a page does not show keeps this phone\'s own records and uploads them', async function () {
  var db = makeDb(), pre = {}; pre[INV] = inv0(40); pre[EXP] = exp0([E('mine', 9)]);
  var A = makePhone('A', db, { preload: pre, uses: 'expenses', listen: 'expenses' }); await settle([A], 8);
  eq(liveOf(db, A), ['sync_expenses']);
  eq(cloudDoc(db, 'sync_inventory', 'item:cup').qty, 40);               // the inventory was not watched, and still went up
  eq(cloudDoc(db, 'sync_expenses', 'day:' + D1).map(function (e) { return e.id; }), ['mine']);
});
test('a page watching only what it shows still gets that list live', async function () {
  var x = await seeded(), P = makePhone('P', x.db, { uses: 'expenses', listen: 'expenses' }); await settle([P]);
  var a = x.A.get(EXP); a.days[D1].push(E('eA', 4)); x.A.set(EXP, a); await settle([x.A, P], 8);
  eq(P.els.length > 0, true);                                          // a page that shows the list gets the "Updated on another phone" bar, as before
  P.btn.onclick(); eq(days(P, D1), ['e1', 'eA']);                      // Refresh puts the other phone's change in
});
test('status does not stay on Syncing when a page watches nothing', async function () {
  var x = await seeded(), N = makePhone('N', x.db, { listen: 'none' }); await settle([N]);
  var N2 = makePhone('N2', x.db, { listen: 'none', raw: savedStorage(N) }); await tick(60);
  eq(N2.cloud.status().state, 'synced');
});

(async function () {
  var fail = 0;
  for (var i = 0; i < tests.length; i++) {
    try { await tests[i].fn(); console.log('PASS ' + tests[i].name); }
    catch (e) { fail++; console.log('FAIL ' + tests[i].name + '\n     ' + e.message); }
  }
  console.log(fail ? fail + ' failed' : 'all ' + tests.length + ' passed');
  process.exit(fail ? 1 : 0);
})();
