/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* Phase 5 on the real pages (jsdom): the Error log card in Settings, an error on a real page reaching the log, the log kept out of a backup,
   and the PIN auto-lock (the idle timeout) that the audit marked "done, check". Fake browser only, never real data. Needs jsdom. */
var K = require('./jsdom-kit'), webcrypto = require('node:crypto').webcrypto, ok = K.ok, sleep = K.sleep;
function pre(w) { w.scrollTo = function () {}; Object.defineProperty(w, 'crypto', { value: webcrypto, configurable: true }); w.TextEncoder = TextEncoder; }
function q(d, s) { return d.querySelector(s); }
async function until(f, ms) { var t = Date.now(); while (Date.now() - t < (ms || 3000)) { if (f()) return true; await sleep(30); } return false; }

(async function () {
  await K.start();

  // ---- Settings: the Error log card
  var dom = await K.open('apps/settings/', { seed: {}, wait: 1500, pre: pre }), w = dom.window, d = w.document;
  ok(dom.errors.length === 0 && !!w.MBErrLog, 'settings: opens with no script errors and the error log is loaded (' + dom.errors.join('|') + ')');
  ok(/No errors saved/.test(q(d, '#elInfo').textContent), 'settings: an empty log says so');
  ok(w.localStorage.getItem('marinabays_errlog_v1') === null, 'settings: just opening the page writes no log');
  w.dispatchEvent(new w.ErrorEvent('error', { message: 'test error one', filename: 'http://x/shared/js/cloud.js', lineno: 7 }));
  var p = w.Promise.reject(new w.Error('test promise one')); p.catch(function () {});
  await sleep(100);
  ok(w.MBErrLog.count() >= 1 && w.MBErrLog.list().some(function (r) { return r.msg === 'test error one' && r.where === 'shared/js/cloud.js:7' && r.page === 'settings'; }), 'a script error on a real page reaches the log with file, line and page');
  w.close();
  var raw = JSON.stringify([{ t: Date.now(), kind: 'error', msg: 'earlier <b>problem</b>', where: 'a.js:1', page: 'pos', ver: '1.5.0', stack: '', n: 3 }]);
  dom = await K.open('apps/settings/', { seed: { marinabays_errlog_v1: raw }, wait: 1500, pre: pre }); w = dom.window; d = w.document;
  ok(/1 line saved on this phone/.test(q(d, '#elInfo').textContent) && /earlier <b>problem<\/b>/.test(q(d, '#elList').textContent) && /\(x3\)/.test(q(d, '#elList').textContent), 'settings: a saved line is listed with its count');
  ok(q(d, '#elList').querySelector('b') === null, 'settings: the log text is shown as text, not as page code');
  w.confirm = function () { return false; };
  K.click(w, q(d, '#elClear')); await sleep(80);
  ok(w.MBErrLog.count() === 1, 'settings: Clear does nothing when the person says no');
  w.confirm = function () { return true; };
  K.click(w, q(d, '#elClear')); await sleep(80);
  ok(w.MBErrLog.count() === 0 && /No errors saved/.test(q(d, '#elInfo').textContent), 'settings: Clear empties the log when the person says yes');
  w.close();

  // ---- a backup never carries the log
  dom = await K.open('apps/data/', { seed: { marinabays_errlog_v1: raw, marinabays_posname_v1: 'P1' }, wait: 1500 }); w = dom.window;
  var keys = Object.keys(JSON.parse(JSON.stringify(w.MBBackup.build())).keys || {});
  ok(keys.indexOf('marinabays_errlog_v1') < 0 && keys.indexOf('marinabays_posname_v1') > -1, 'data: a backup leaves out the error log and keeps the other data');
  w.close();

  // ---- the PIN auto-lock (session timeout)
  dom = await K.open('apps/settings/', { seed: {}, wait: 1200, pre: pre }); w = dom.window; d = w.document;
  var S = w.MBSecurity;
  await S.setPin('1234'); S.setAuto(1);
  w.sessionStorage.setItem('mb_unlocked', '1'); w.sessionStorage.setItem('mb_last', String(Date.now()));
  w.document.dispatchEvent(new w.Event('visibilitychange')); await sleep(100);
  ok(!q(d, '#mb-lock'), 'timeout: a person who just used the app stays unlocked');
  w.sessionStorage.setItem('mb_last', String(Date.now() - 50000));
  w.document.dispatchEvent(new w.Event('visibilitychange')); await sleep(100);
  ok(!q(d, '#mb-lock'), 'timeout: 50 seconds idle with a 1 minute limit stays unlocked');
  w.sessionStorage.setItem('mb_last', String(Date.now() - 61000));
  w.document.dispatchEvent(new w.Event('visibilitychange')); await sleep(150);
  ok(!!q(d, '#mb-lock') && w.document.documentElement.classList.contains('mb-locked'), 'timeout: 61 seconds idle with a 1 minute limit shows the lock screen');
  var pad = q(d, '#mb-pad'), digits = ['9', '9', '9', '9'];
  ok(!!pad, 'timeout: the lock screen has the PIN pad');
  var btn = function (k) { return Array.prototype.filter.call(pad.querySelectorAll('button'), function (b) { return (b.getAttribute('data-k') || b.textContent.trim()) === k; })[0]; };
  digits.forEach(function (k) { if (btn(k)) K.click(w, btn(k)); });
  await sleep(500);
  ok(!!q(d, '#mb-lock'), 'timeout: a wrong PIN does not open it');
  '1234'.split('').forEach(function (k) { K.click(w, btn(k)); });
  ok(await until(function () { return !q(d, '#mb-lock'); }, 4000), 'timeout: the right PIN opens it again');
  S.setAuto(0); w.sessionStorage.setItem('mb_last', String(Date.now() - 86400000));
  w.document.dispatchEvent(new w.Event('visibilitychange')); await sleep(100);
  ok(!q(d, '#mb-lock'), 'timeout: with "only when the app is closed" a long idle time does not lock (the lock comes back when the app is closed and opened again)');
  w.close();

  K.done();
})().catch(function (e) { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
