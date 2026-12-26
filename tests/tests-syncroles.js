/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* Which phone uploads and downloads what, and what re-sync costs. Runs the real cloud.js against a fake in-memory Firestore. Run all tests with:  node tests/run.js */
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
    setMany: async function (c, docs) { if (phone.quota) { phone.calls = (phone.calls || 0) + 1; var qe = new Error('Quota exceeded.'); qe.code = 'resource-exhausted'; throw qe; } if (phone.denied) { phone.attempts = (phone.attempts || 0) + 1; var de = new Error('Missing or insufficient permissions.'); de.code = 'permission-denied'; throw de; } if (!phone.online) { phone.attempts = (phone.attempts || 0) + 1; throw new Error('Failed to get document because the client is offline.'); } docs.forEach(function (d) { put(db, c, d); }); },
    // who is this account (phone.roleAnswer: 'owner' | 'manager' | 'cashier' | 'none'). Offline it cannot tell, like the real one.
    getRole: async function () { phone.roleCalls = (phone.roleCalls || 0) + 1; if (!phone.online) return null; return phone.roleAnswer === undefined ? 'manager' : phone.roleAnswer; },
    publishMenu: async function (json, email) { if (!phone.online) throw new Error('Failed to get document because the client is offline.'); db.public = { json: json, by: email }; },
    setManyChecked: async function (c, docs, H) {
      if (phone.quota) { phone.calls = (phone.calls || 0) + 1; var qe = new Error('Quota exceeded.'); qe.code = 'resource-exhausted'; throw qe; }
      if (phone.denied) { phone.attempts = (phone.attempts || 0) + 1; var de2 = new Error('Missing or insufficient permissions.'); de2.code = 'permission-denied'; throw de2; }
      if (!phone.online) { phone.attempts = (phone.attempts || 0) + 1; throw new Error('Failed to get document because the client is offline.'); }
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
             setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: function (f) { (phone.timers = phone.timers || []).push(f); }, parseInt: parseInt, parseFloat: parseFloat, isNaN: isNaN };
  sb.window = sb;
  sb.addEventListener = function (t, f) { phone.handlers[t] = f; };
  sb.location = { reload: function () { phone.reloads++; } };
  sb.MB_FIREBASE_CONFIG = { projectId: 'test' };
  sb.MBCloudBackend = makeBackend(db, phone);
  if (opts.setup) opts.setup(sb, phone);      // a test can add things to the phone's page before the cloud code starts
  if (opts.role) {                       // a small copy of roles.js: the saved role, when it was confirmed, and set()
    var age = opts.role.ageMs || 0; phone.roleRec = { email: opts.role.email, role: opts.role.role, t: Date.now() - age }; phone.roleSets = [];
    sb.MBRole = { role: function () { return phone.roleRec.role || ''; }, email: function () { return phone.roleRec.email || ''; }, savedAt: function () { return +phone.roleRec.t || 0; },
                  set: function (e, r) { phone.roleSets.push(r); phone.roleRec = { email: String(e).toLowerCase(), role: r, t: Date.now() }; } };
  }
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

var fails = 0, passes = 0;
function ok(c, m) { if (c) passes++; else { fails++; console.log('FAIL ' + m); } }
var SALES = 'marinabays_sales_v1', MENU = 'marinabays_menu_v1';
function sale(i) { return { id: 'sale-' + i, t: i, v: 1, u: i, lines: [] }; }
(async function () {
  var db = makeDb(), i, many = [];
  for (i = 0; i < 500; i++) many.push(sale(i));
  var pre = {}; pre[SALES] = { sales: many }; pre[MENU] = { categories: [{ id: 'c', name: 'Coffee' }], items: [{ id: 'i1', cat: 'c', name: 'Latte', price: 100 }], addonGroups: [] };
  var all = makePhone('seed', db, { preload: pre, uses: 'menu,sales' }); all.cloud.start(); await tick(100);

  var m = makePhone('mgr', db, { uses: 'menu,sales', role: { email: 'mgr@x.com', role: 'manager' } }); m.cloud.start(); await tick(150);
  ok(m.get(SALES).sales.length === 500, 'manager downloads the sales');
  var c = makePhone('cash', db, { uses: 'menu,sales', role: { email: 'cash@x.com', role: 'cashier' } }); c.cloud.start(); await tick(150);
  ok(!c.get(SALES), 'cashier does not download sales');
  ok(c.get(MENU) && c.get(MENU).items.length === 1, 'cashier downloads the menu');
  ok(c.listenLog.indexOf('sync_sales') < 0, 'cashier does not watch sales');

  c.ls.setItem(SALES, JSON.stringify({ sales: [sale(1000)] })); await tick(1500);
  ok(coll(db, 'sync_sales')['sale:sale-1000'], 'cashier uploads a new sale');
  ok(m.cloud.sends('sales') === false && c.cloud.sends('menu') === false, 'manager never uploads sales, cashier never uploads the menu');
  var mm = m.get(MENU); mm.items[0].price = 120; m.ls.setItem(MENU, JSON.stringify(mm)); await tick(1500);
  ok(/120/.test(coll(db, 'sync_menu')['item:i1'].v), 'manager uploads a price change');
  var cm = c.get(MENU); cm.items[0].price = 1; var before = coll(db, 'sync_menu')['item:i1'].v; c.ls.setItem(MENU, JSON.stringify(cm)); await tick(1500);
  ok(coll(db, 'sync_menu')['item:i1'].v === before, 'a cashier menu change is not uploaded');

  [['cashier', c], ['manager', m]].forEach(function () {});
  for (var k = 0; k < 2; k++) {
    var p = k ? m : c, n = p.cloud.usage().reads; await p.cloud.resync(); await tick(200);
    var cost = p.cloud.usage().reads - n; console.log((k ? 'manager' : 'cashier') + ' re-sync reads with 501 sales in the cloud: ' + cost);
    ok(cost < 60, 're-sync does not download the sales again');
  }
  console.log(fails ? fails + ' failed' : 'all ' + passes + ' passed'); process.exit(fails ? 1 : 0);
})();
