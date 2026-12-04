Status: Menu editor

Checked on 2 December 2026, after Phase 2.

Edit categories, items, sizes, prices and add-ons. It can publish a safe copy of the menu for the public menu page. The publish copy has no costs, recipes or stock.

The starting menu in shared/js/menu-default.js is empty on purpose. In this test build you add the items yourself.

Tested by tests-dom.js (publish box) and tests-public.js. The menu tests now use a sample menu from tests/fixtures.js.

The PIN lock is on this page. The PIN is checked on the phone only, and there are no roles yet, so every signed in staff account can do everything. That is planned for Phase 3.

Roles (3 December 2026): this page is now for the owner and managers. A cashier phone sees a "Managers only" screen with a Back to home button, and a Manager PIN button when a Manager PIN is set (it opens the page for 10 minutes). It is the same for a phone signed in with an account that is not on the staff list. Phones that never signed in are not limited. See shared/STATUS.md for how roles work. This also covers Publish menu, which a cashier could not use anyway (the cloud rules refuse it). The Preview and Print QR code links are now buttons.

Look (3 December 2026): same header and headings as every page (shared/css/ui.css). Header buttons are Home and POS.
