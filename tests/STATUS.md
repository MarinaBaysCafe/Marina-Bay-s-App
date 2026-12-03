Status: tests

Checked on 2 December 2026, after Phase 4.

Run everything with node tests/run.js after npm install. It runs every tests-*.js file one after another. All 24 test files pass: backup, charge, datasafety, dom, escape, inventory, legacy, lockedbackup, merge, money, pages, perf, pos-update, printer, public, rules, security, settings, shift, storage, sw, sync, util and vault. The npm packages are only for testing (jsdom and fake-indexeddb). The app itself has no dependencies.

The real starting files (menu, inventory and payment methods) are empty on purpose. So the tests bring their own sample data from fixtures.js. If you add a new test that needs a menu, use fixtures.js.

New in Phases 1 and 2: fixtures.js, tests-vault.js (9 checks) and two rounding checks in tests-shift.js.

Gaps: no test of its own for the analytics, receipts, recipes, checks, security and sync pages. They are only checked by tests-pages.js, which only proves each page loads without errors. The Safety copy buttons on the Data page are not driven by a page test, because jsdom has no IndexedDB. index.html in this folder is a browser test page.

New in Phase 3: tests-security.js (37 checks), tests-lockedbackup.js (13) and tests-rules.js (18, a check of the file because the Firebase emulator cannot run here). tests-storage.js gained 4 checks for the storage forecast.

New in Phase 4: tests-pos-update.js (28 checks).

(3 December 2026) New tests-roles.js (93 checks, needs no jsdom): the roles.js logic in a small fake browser (no role, cashier, manager, owner, none, remembered after reopening, unlock for 10 minutes, a damaged saved role), that every page loads roles.js before cloud.js and that exactly the manager pages are closed, that Shift, Home and the POS Orders list hide what a cashier must not see, and that there are no loose text links. In this environment jsdom and fake-indexeddb are not installed and there is no network, so the jsdom test files and tests-vault.js could not be run here. The other 16 files that can run without jsdom passed. Run npm install and npm test on your side to run all 25.

(3 December 2026) New tests-sheets.js (50 checks, needs no jsdom): the rows for an order (Philippine time, add-ons, line discounts, totals on the first row only, refund and owner order), nothing sent before setup or with a wrong address, the 3 day window, batches of 15, confirmed once and not again, refund sent again, no internet or a refusal keeps the order waiting, a wrong address is not counted as success, deletes (one order, a whole shift, not for orders that only went missing), and docs/google-sheets/Code.gs run in a fake Google Sheet (header once, replace rows without doubling, neighbouring orders replaced together, Deleted marking, wrong or missing secret refused, busy, ping). Also checked by hand in a real browser against a mock of the Google address: the Data page boxes, Test connection and one sale sent as a row.

(3 December 2026) New tests-ui.js (123 checks, needs no jsdom): every page loads app, wide, brand and ui css in that order, has the brand header with the cafe name, a Home button, at most two header buttons, no "All apps" and no separate back-arrow header; Settings has its <main>; Inventory has the same header words and button-style actions; ui.css has the heading rules, one chip look, mouse-only hover and reduced motion; the service worker keeps ui.css. Also checked in a real browser: every page at 390 and 1100 px wide has no script error and no sideways scrolling. Same limits as before: jsdom and fake-indexeddb are not installed here, so the jsdom test files and tests-vault.js were not run.
