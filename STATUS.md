Status: Marina Bay's Cafe app (test build)

Checked on 2 December 2026, after Phase 4.

Goal for this work: security, accuracy, POS changes and data handling, designed as if for a cafe as big as Starbucks, using only what is available now (plain HTML and JavaScript, Firebase, no build step). The work is done in four phases and stops after each one.

Phase 1 is done. Rounding to the centavo is exact and the sale total is added in whole centavos. The four old tests were fixed with sample data.

Phase 2 is done in a safe form. Every order is also copied to a safety vault in IndexedDB. The Data page shows it and can put back missing orders or download them. A storage forecast tells you about how many days of orders fit in the room left. The live sales are still in localStorage. I did not build the archive that removes old orders from live storage. Cloud sync treats an order missing on a phone as deleted and deletes it for everyone, so that archive needs a change in cloud.js first. That is a separate piece of work.

Phase 3 is done, except for encryption of the data on the device. There is now a Manager PIN for refund, delete, correct and manual discount. Backups can be locked with a password. firestore.rules has owner, manager and cashier roles. I did not encrypt the data kept in the browser, because every app and the cloud sync read it directly, so it needs a new data layer first. The cloud rules could not be run in the emulator here, so they need a test in the Firebase Rules Playground before they are published.

Phase 4 is done in a smaller form. The POS shows how many orders are waiting to sync. The new POS screens (edit an order line, the Change box) now have tests. I measured speed and did not change it: the speed test with 6,000 orders passes, and the 5 MB storage limit is reached at about that many orders, so storage is the limit, not speed.

Not built in Phase 4, on purpose. A daily close lock: closed shifts are already fixed in their reports, refunds of old orders count in the open shift, and only the open shift's orders can be deleted. A lock on whole days would also block deleting test shifts, which you need now, and a lock kept only on one phone does not protect the others. Better to add it after go live and decide the rule then. Branch support: you did not say there is more than one branch, so I planned for one cafe. Several branches would need a branch tag on every order and branch rules in firestore.rules.

The new POS screens (toolbar, edit order line, big Change box) were added from the POS update zip. The menu, business details, starting settings and inventory in that zip were not copied on purpose. The owner wants a clean slate and will enter those by hand.

Each app folder has its own STATUS.md. The shared code and the tests have one too. All 24 test files pass.

Open questions for the owner: one cafe or several branches, and the real owner and staff emails for firestore.rules.

Update on 3 December 2026: roles and buttons

Cashier screens: the app now knows if a phone is owner, manager or cashier, from the staff list in Firestore (see firestore.rules and shared/STATUS.md). A cashier does not see Analytics, Calendar, Check data, Backup and reset, Menu, Recipes, Settings, Security, QR print, the History of shifts, the day totals on Home or in the POS Orders list, or the shift report. A cashier can still start and end a shift, but closes it blind: no expected cash, no difference, no report. Managers and owners see everything. A manager can open a cashier phone for 10 minutes with the Manager PIN. This hides screens; it is not protection against a technical person, because sales still sync onto every phone.

Design: links in text are buttons now. The top bar links, the text buttons and the quick links are bordered buttons with one shared look (shared/css/brand.css).

Before you rely on it: put the real owner and staff emails in firestore.rules, make the staff list, and sign in with a cashier account on a second phone. The role lookup could not be tried against real Firebase here.

Update on 3 December 2026: orders in Google Sheets

Every order can now also be written to a Google Sheet, one row per item, through a small Google Apps Script. Setup is in docs/google-sheets/README.md (about 10 minutes: paste Code.gs into the sheet's Apps Script, set a secret code, deploy as a web app). Then, on each phone that takes orders, open Backup and reset (Data), paste the web address and the secret code, tick the switch and press Test connection. Orders wait and are retried if there is no internet. Refunds replace the order's rows. Deleted orders are marked Deleted. The address and code stay on the phone and are not in backups or cloud sync. The sheet is a report copy; nothing is read back from it.

Before you rely on it: try it once against your real Google account (Test connection, then one sale). It was tested here only against a copy of the script in a fake sheet and a mock of the Google address.

Update on 3 December 2026: one clean look

What was different, and is now the same: Settings and Receipts had their own back-arrow header (now the same header as the rest); Inventory had its own header words, underlined text actions and a different bottom bar marker (now matches); headings were serif on some pages and plain on others (now plain, with the cafe name as the only serif); the header had one, two or three buttons depending on the page (now Home plus at most one related page); two copies of the date chips; two cards that both said calendar; the "Sign in" label above a "Sign in with Google" button on Sync. Fixed a real bug: on Settings the cards were squeezed and cut off on a phone because they were not inside <main>.

Also: Money counter and Expenses had a "See this day in the calendar" button next to a Calendar tab. It is now "Day summary". Home said "1 items in 1 sections"; now "1 item in 1 section".

Not changed on purpose: the public menu page (what customers see) keeps its own design. The Inventory bottom bar keeps its icons, and its date bar stays in the header (it is a separate module with dark mode). Desktop width still differs by page on purpose: pages with two panels (POS, Calendar, Money counter, Expenses, Menu, Recipes, Home) use the wide layout, list and form pages stay in a narrow column.
