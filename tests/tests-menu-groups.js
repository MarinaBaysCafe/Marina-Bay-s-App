/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* The category list (Drinks, Food, Pastries...) in the Menu editor: add, rename, reorder, remove, and the choice in the section editor.
   Test tool only, needs jsdom. Run:  node tests/tests-menu-groups.js */
var kit = require('./jsdom-kit'), ok = kit.ok, sleep = kit.sleep;
var MENU = { categories: [
  { id: 'c1', name: 'Coffee', group: 'Drinks', sizes: [], optionGroups: [] },
  { id: 'c2', name: 'Cakes', group: 'Food', sizes: [], optionGroups: [] },
  { id: 'c3', name: 'Tea', group: 'drinks', sizes: [], optionGroups: [] } ],
  items: [{ id: 'i1', cat: 'c1', name: 'Latte', desc: '', options: [{ label: '12 oz', price: 100 }] }], addonGroups: [] };
function saved(w) { return JSON.parse(w.localStorage.getItem('marinabays_menu_v1')); }
(async function () {
  await kit.start();
  var dom = await kit.open('apps/menu/', { seed: { marinabays_menu_v1: MENU }, wait: 1500 }), w = dom.window, d = w.document, $ = function (id) { return d.getElementById(id); };
  kit.click(w, d.querySelector('.tab[data-v="cats"]')); await sleep(30);
  var names = function () { return [].map.call(d.querySelectorAll('#grpRows input.g-n'), function (i) { return i.value; }); };
  ok(names().join('|') === 'Drinks|Food', 'old menu: the list is read from the sections, Drinks and drinks are one category: ' + names());
  // add
  kit.type(w, $('newGrp'), 'Pastries'); kit.click(w, $('addGrp')); await sleep(30);
  ok(names().join('|') === 'Drinks|Food|Pastries' && saved(w).groups.join('|') === 'Drinks|Food|Pastries', 'add a category: shown and saved into the menu');
  kit.type(w, $('newGrp'), 'food'); kit.click(w, $('addGrp')); await sleep(30);
  ok(names().length === 3, 'a name that already exists (any case) is refused');
  // move up
  kit.click(w, d.querySelector('button[data-gup="2"]')); await sleep(30);
  ok(names().join('|') === 'Drinks|Pastries|Food' && saved(w).groups.join('|') === 'Drinks|Pastries|Food', 'move a category up changes the print order');
  // rename: every section that used it follows
  var inp = d.querySelectorAll('#grpRows input.g-n')[0]; inp.value = 'Beverages'; kit.change(w, inp); await sleep(30);
  var s = saved(w);
  ok(s.groups[0] === 'Beverages' && s.categories.filter(function (c) { return c.group === 'Beverages'; }).length === 2 && !s.categories.some(function (c) { return /^drinks$/i.test(c.group); }), 'rename moves both sections (Drinks and drinks) to the new name');
  ok(/2 sections/.test(d.querySelector('#grpRows .mini-row').textContent), 'the count of sections is shown');
  // section editor offers the list and saves the choice
  kit.click(w, d.querySelector('#catList [data-id="c2"]')); await sleep(30);
  var opts = [].map.call($('cGroup').options, function (o) { return o.value; });
  ok(opts.join('|') === '|Beverages|Pastries|Food' && $('cGroup').value === 'Food', 'section editor: a pick list with the categories and Other, the current one selected: ' + opts);
  $('cGroup').value = 'Pastries'; kit.click(w, $('saveCat')); await sleep(30);
  ok(saved(w).categories.filter(function (c) { return c.id === 'c2'; })[0].group === 'Pastries', 'the section keeps the category picked');
  // remove: confirm text, sections go to Other, nothing deleted
  var before = saved(w).items.length, rm = d.querySelectorAll('button[data-grm]'); kit.click(w, rm[0]); await sleep(30);
  s = saved(w);
  ok(dom.asked.some(function (m) { return /Beverages/.test(m) && /Other/.test(m); }), 'remove asks first and says what happens');
  ok(s.groups.join('|') === 'Pastries|Food' && s.categories.length === 3 && s.items.length === before && s.categories.filter(function (c) { return !c.group; }).length === 2, 'remove: sections stay, their category is cleared, items are kept');
  ok(dom.errors.length === 0, 'no page errors: ' + dom.errors.join(' / '));
  kit.done();
})().catch(function (e) { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
