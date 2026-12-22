/* Copyright (c) 2026 Marina Bay's Cafe. All rights reserved. */
/* The "Lid used" field on the item form of the Menu editor (jsdom): where it is, that an old menu is read without a write, that an older lid
   saved on a size is kept, that Automatic saves no lid, that food has no lid field, and that a cashier phone never saves the menu. Fake browser only. */
var kit = require('./jsdom-kit'), ok = kit.ok, sleep = kit.sleep;
var MENU = { categories: [
  { id: 'c1', name: 'Coffee', group: 'Drinks', sizes: ['12 oz hot', '16 oz iced'], optionGroups: [] },
  { id: 'c2', name: 'Cakes', group: 'Food', sizes: [], lid: 'none', optionGroups: [] } ],
  items: [
    { id: 'i1', cat: 'c1', name: 'Latte', desc: '', options: [{ label: '12 oz hot', price: 100, lid: 'dome' }, { label: '16 oz iced', price: 120 }] },
    { id: 'i2', cat: 'c2', name: 'Cake slice', desc: '', options: [{ label: 'Regular', price: 90 }] } ], addonGroups: [] };
var RAW = JSON.stringify(MENU);
function saved(w) { return JSON.parse(w.localStorage.getItem('marinabays_menu_v1')); }
async function openItem(w, d, cat, id) {
  kit.click(w, d.querySelector('.tab[data-v="menu"]')); await sleep(30);
  kit.click(w, d.querySelector('#grpList .gcard[data-g="' + (cat === 'c1' ? 0 : 1) + '"]')); await sleep(30);
  kit.click(w, d.querySelector('#catList [data-id="' + cat + '"]')); await sleep(30);
  kit.click(w, d.querySelector('button[data-id="' + id + '"]')); await sleep(40);
}
(async function () {
  await kit.start();
  var dom = await kit.open('apps/menu/', { seed: { marinabays_menu_v1: RAW }, wait: 1500 }), w = dom.window, d = w.document, $ = function (id) { return d.getElementById(id); };
  ok(dom.errors.length === 0, 'menu: opens with no script errors (' + dom.errors.join('|') + ')');
  ok(w.localStorage.getItem('marinabays_menu_v1') === RAW, 'menu: reading an old menu writes nothing');

  await openItem(w, d, 'c1', 'i1');
  var lid = $('iLid');
  ok(!!lid && !$('iLidRow').hidden, 'item form: a drink item has a Lid used field');
  var pos = function (a, b) { return !!(a.compareDocumentPosition(b) & 4); };
  ok(pos($('iName'), $('iCat')) && pos($('iCat'), $('optRows')) && pos($('optRows'), lid) && pos(lid, $('iLidHelp')), 'item form: the order is name, section, sizes, then Lid used');
  ok(d.querySelectorAll('#optRows .o-lid').length === 0 && d.querySelectorAll('#optRows select').length === 0, 'item form: there is no lid dropdown on each size row any more');
  ok(lid.value === '' && /Automatic: hot sizes get a black lid/.test($('iLidHelp').textContent), 'item form: an item with no lid shows Automatic and explains it');
  ok(/12 oz hot \(Dome lid\)/.test($('iLidHelp').textContent) && /still used/.test($('iLidHelp').textContent), 'item form: a lid saved on a size before is listed and said to be still used');

  kit.click(w, $('saveItem')); await sleep(60);
  var m = saved(w), it = m.items.filter(function (x) { return x.id === 'i1'; })[0];
  ok(it.lid === undefined && it.options[0].lid === 'dome' && it.options[1].lid === undefined, 'save with Automatic: no item lid is written and the older size lid is kept');

  await openItem(w, d, 'c1', 'i1');
  $('iLid').value = 'flat'; $('iLid').dispatchEvent(new w.Event('change', { bubbles: true }));
  ok(/not used while a lid is picked/.test($('iLidHelp').textContent), 'item form: picking a lid says the older size lids are not used');
  kit.click(w, $('saveItem')); await sleep(60);
  it = saved(w).items.filter(function (x) { return x.id === 'i1'; })[0];
  ok(it.lid === 'flat' && it.options[0].lid === 'dome', 'save with Flat: the item lid is saved and the older size lid is not deleted');
  ok(saved(w).items.filter(function (x) { return x.id === 'i2'; })[0].lid === undefined, 'the other items are not changed');

  await openItem(w, d, 'c1', 'i1');
  ok($('iLid').value === 'flat', 'item form: the saved lid shows again when the item is opened');
  $('iLid').value = ''; kit.click(w, $('saveItem')); await sleep(60);
  it = saved(w).items.filter(function (x) { return x.id === 'i1'; })[0];
  ok(!('lid' in it), 'back to Automatic: the lid key is removed, not saved as empty');

  await openItem(w, d, 'c2', 'i2');
  ok($('iLidRow').hidden, 'item form: a food item has no Lid used field');
  kit.click(w, $('saveItem')); await sleep(60);
  ok(!('lid' in saved(w).items.filter(function (x) { return x.id === 'i2'; })[0]), 'a food item never gets a lid');
  w.close();

  // a cashier phone never saves the menu
  dom = await kit.open('apps/menu/', { seed: { marinabays_menu_v1: RAW, marinabays_role_v1: { role: 'cashier' } }, wait: 1500 }); w = dom.window;
  ok(w.localStorage.getItem('marinabays_menu_v1') === RAW, 'cashier phone: the menu page does not change the saved menu');
  w.close();
  kit.done();
})().catch(function (e) { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
