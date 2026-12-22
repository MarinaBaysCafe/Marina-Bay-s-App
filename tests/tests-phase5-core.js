/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* Phase 5, no browser needed: the local error log (caps, repeats, flood limit, full storage, never throws), that it is kept out of backups and the cloud,
   that the offline cache has it, and that the CI file runs the tests. Uses a fake window only, never real data. */
var fs = require('fs'), path = require('path'), vm = require('vm'), ROOT = path.join(__dirname, '..');
var fails = 0, n = 0;
function ok(c, m) { n++; if (c) console.log('PASS ' + m); else { fails++; console.log('FAIL ' + m); } }
var src = fs.readFileSync(path.join(ROOT, 'shared/js/errlog.js'), 'utf8');

function boot(opts) {
  opts = opts || {};
  var store = {}, handlers = {}, setCalls = 0;
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { setCalls++; if (opts.full) throw new Error('QuotaExceededError'); store[k] = String(v); },
    removeItem: function (k) { delete store[k]; }
  };
  var w = { localStorage: ls, addEventListener: function (t, f) { handlers[t] = f; } };
  w.window = w; w.location = { pathname: '/Marina-Bay-s-App/apps/pos/index.html' };
  w.MBVersion = { label: '1.5.0 (cache 70)' };
  vm.runInNewContext(src, { window: w, localStorage: ls, location: w.location, Date: Date, JSON: JSON, String: String, Array: Array, Object: Object, Math: Math }, {});
  return { w: w, store: store, h: handlers, calls: function () { return setCalls; } };
}

// ---- catches errors and failed promises
var b = boot(), L = b.w.MBErrLog;
ok(L && typeof b.h.error === 'function' && typeof b.h.unhandledrejection === 'function', 'the log listens for script errors and failed promises');
ok(L.count() === 0 && b.calls() === 0, 'nothing is written when the app only starts or reads');
b.h.error({ message: 'x is not defined', filename: 'https://site/Marina-Bay-s-App/shared/js/cloud.js', lineno: 42, error: { stack: 'ReferenceError\n at a' } });
b.h.unhandledrejection({ reason: new Error('sync failed') });
var a = L.list();
ok(a.length === 2 && a[0].msg === 'sync failed' && a[0].kind === 'promise' && a[1].msg === 'x is not defined', 'one line for each, newest first');
ok(a[1].where === 'shared/js/cloud.js:42' && a[1].page === 'pos' && a[1].ver === '1.5.0 (cache 70)', 'each line has the file and line, the page and the app version');
ok(/x is not defined/.test(L.text()) && /sync failed/.test(L.text()), 'the text for Copy and Download has the lines');
b.h.error({ target: {}, message: '' });
ok(L.count() === 2, 'a picture or file that did not load is not logged');
b.h.error({ message: 'ResizeObserver loop limit exceeded' });
ok(L.count() === 2, 'the harmless ResizeObserver warning is not logged');

// ---- the same error is counted, not repeated
b = boot(); L = b.w.MBErrLog;
for (var i = 0; i < 30; i++) b.h.error({ message: 'same problem', filename: 'a.js', lineno: 1 });
ok(L.count() === 1 && L.list()[0].n === 30, 'the same error 30 times is one line with a count of 30');

// ---- the 100 line cap and the 50 KB cap
b = boot(); L = b.w.MBErrLog;
var realNow = Date.now, clock = 1e12; Date.now = function () { return clock; };
for (i = 0; i < 300; i++) { clock += 61000; b.h.error({ message: 'problem number ' + i, filename: 'a.js', lineno: i }); }   // a minute apart, so the flood limit does not apply
ok(L.count() === 100 && L.list()[0].msg === 'problem number 299' && L.list()[99].msg === 'problem number 200', '300 different errors keep only the newest 100');
b = boot(); L = b.w.MBErrLog;
var big = new Array(400).join('word '), stack = new Array(2000).join('s');
for (i = 0; i < 100; i++) { clock += 61000; b.h.error({ message: big + i, filename: 'f' + i + '.js', lineno: i, error: { stack: stack } }); }
ok(b.store[L.key].length <= 50000, 'the saved log is never over 50 KB (' + b.store[L.key].length + ' bytes with very long messages)');
ok(L.list()[0].msg.length <= 303 && L.list()[0].stack.length <= 403, 'one line cannot be long: message cut at 300 and stack at 400 characters');

// ---- flood limit
b = boot(); L = b.w.MBErrLog; clock += 61000;
for (i = 0; i < 500; i++) b.h.error({ message: 'loop ' + i, filename: 'a.js', lineno: i });
ok(L.count() === 20 && b.calls() <= 21, 'a loop of 500 different errors in one minute writes only 20 lines (' + b.calls() + ' writes)');
clock += 61000; b.h.error({ message: 'later', filename: 'a.js', lineno: 1 });
ok(L.count() === 21, 'after a minute new errors are logged again');
Date.now = realNow;

// ---- the log can never break the app
b = boot({ full: true }); L = b.w.MBErrLog; var thrown = false;
try { b.h.error({ message: 'a', filename: 'a.js', lineno: 1 }); b.h.unhandledrejection({ reason: 'plain text' }); L.log('note'); L.clear(); L.text(); } catch (e) { thrown = true; }
ok(!thrown && L.count() === 0, 'a full phone storage: the line is dropped, nothing throws');
b = boot(); L = b.w.MBErrLog; b.store[L.key] = '{not json'; thrown = false;
try { L.list(); L.count(); b.h.error({ message: 'b', filename: 'a.js', lineno: 1 }); } catch (e) { thrown = true; }
ok(!thrown && L.count() === 1, 'a damaged saved log is read as empty and replaced, nothing throws');
b.h.error({ message: null, filename: null }); b.h.unhandledrejection({}); b.h.unhandledrejection(null); b.h.error(null);
ok(true, 'odd events (null message, no reason, no event) do not throw');
ok(L.clear() === true && L.count() === 0, 'Clear empties the log');

// ---- kept out of backups and the cloud, cached for offline use
var bk = fs.readFileSync(path.join(ROOT, 'shared/js/backup.js'), 'utf8'), cl = fs.readFileSync(path.join(ROOT, 'shared/js/cloud.js'), 'utf8'), sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
ok(/SKIP\['marinabays_errlog_v1'\] = 1/.test(bk), 'the error log is skipped by the backup');
ok(cl.indexOf('errlog') < 0 && cl.indexOf('MBErrLog') < 0, 'cloud.js does not know the error log, so it is never synced');
ok(/'\.\/shared\/js\/errlog\.js'/.test(sw), 'sw.js caches errlog.js');

// ---- pages load it
var pages = fs.readdirSync(path.join(ROOT, 'apps')).filter(function (d) { return fs.existsSync(path.join(ROOT, 'apps', d, 'index.html')); });
var without = pages.filter(function (d) { return d !== 'public-menu' && d !== 'qr-print' && fs.readFileSync(path.join(ROOT, 'apps', d, 'index.html'), 'utf8').indexOf('shared/js/errlog.js') < 0; });
ok(!without.length, 'every staff page loads errlog.js' + (without.length ? ': missing in ' + without.join(', ') : ''));
ok(fs.readFileSync(path.join(ROOT, 'apps/public-menu/index.html'), 'utf8').indexOf('errlog.js') < 0, 'the customer menu page does not load it');

// ---- CI
var ci = path.join(ROOT, '.github/workflows/test.yml');
ok(fs.existsSync(ci), 'the GitHub Actions file exists');
var y = fs.existsSync(ci) ? fs.readFileSync(ci, 'utf8').split('\n').filter(function (l) { return !/^\s*#/.test(l); }).join('\n') : '';
ok(/^on:[\s\S]*push/m.test(y) && /npm ci/.test(y) && /npm test/.test(y), 'it runs npm ci and npm test on every push');
ok(!/secrets\./.test(y) && !/firebase/i.test(y) && !/deploy/i.test(y), 'it uses no secrets and deploys nothing');

console.log(fails ? fails + ' failed' : 'all ' + n + ' passed'); process.exit(fails ? 1 : 0);
