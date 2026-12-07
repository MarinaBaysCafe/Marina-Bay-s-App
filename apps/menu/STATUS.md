Status: Menu editor

Checked on 2 December 2026, after Phase 2.

Edit categories, items, sizes, prices and add-ons. It can publish a safe copy of the menu for the public menu page. The publish copy has no costs, recipes or stock.

The starting menu in shared/js/menu-default.js is empty on purpose. In this test build you add the items yourself.

Tested by tests-dom.js (publish box) and tests-public.js. The menu tests now use a sample menu from tests/fixtures.js.

The PIN lock is on this page. The PIN is checked on the phone only, and there are no roles yet, so every signed in staff account can do everything. That is planned for Phase 3.

Roles (3 December 2026): this page is now for the owner and managers. A cashier phone sees a "Managers only" screen with a Back to home button, and a Manager PIN button when a Manager PIN is set (it opens the page for 10 minutes). It is the same for a phone signed in with an account that is not on the staff list. Phones that never signed in are not limited. See shared/STATUS.md for how roles work. This also covers Publish menu, which a cashier could not use anyway (the cloud rules refuse it). The Preview and Print QR code links are now buttons.

Look (3 December 2026): same header and headings as every page (shared/css/ui.css). Header buttons are Home and POS.

POS update (7 December 2026): items can be moved up and down inside a section (pick the section on the Items tab; the order is the POS order). A section has Option groups (name, choices separated by commas, required or optional; duplicates and empty choices are dropped, a group needs a name and a choice). The group list for a section is built from the groups already in the menu (there is no fixed Drinks or Food list), and a new section starts with no group. The Sold out box is now Out of stock and shares the list with the POS button. The CSV has an Out of stock column. Lid is labelled Lid (for stock counts). The page also reacts when out of stock changes on another phone (data-uses has avail).

Categories (7 December 2026): the Sections tab has a Categories list under the sections. Add a category (the same name in another letter case is refused), rename it by editing the name (every section using it follows), move it up or down (the print order on receipts and tickets), or remove it (it asks first, the sections go to Other, no section or item is deleted). The list is saved in the menu as groups. In the section editor the old Group text box is now a Category pick list with Other (no category). An older menu with no list shows the categories its sections already use, in section order. Tested by tests-menu-groups.js.
