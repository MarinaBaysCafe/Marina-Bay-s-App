Status: shared code

Checked on 2 December 2026, after Phase 4.

This folder holds the code and styles every app uses. There is no build step. Each page loads the files it needs with script tags, and sw.js lists them so the app works offline.

Main files. shift-lib.js keeps the sales and shifts and builds each sale. money.js does money in whole centavos and is used by the Charge screen. vault.js is new in Phase 2 and keeps a second copy of every order in IndexedDB. app-data.js holds the menu and inventory. cloud.js does the Firebase sync, one document per order. backup.js does backup and restore. security.js is the PIN lock. printer.js and receipt-logo.js do receipts. storage-guard.js and quota.js warn when storage gets full. checks.js is the data checks. pos-config.js holds the POS settings. The css folder has app.css, brand.css and wide.css.

Phase 1 changed r2 in shift-lib.js and daily-inv.js so half centavos round up, and the sale total is added in whole centavos. Phase 2 added vault.js and the hooks in shift-lib.js (vaultSync, vaultGone and restoreOrders).

Tests: tests-money.js, tests-shift.js, tests-vault.js, tests-merge.js, tests-storage.js, tests-backup.js, tests-sync.js, tests-printer.js and tests-util.js. Not directly tested yet: security.js, checks.js and inv-log.js.

Phase 2b added a storage forecast in storage-guard.js (MBStorage.forecast and forecastText). It reads the size of one order and the orders per day over the last 14 days, and says about how many days of room are left. The 70 percent warning now includes it.

Still open: live sales are still kept in localStorage (the vault is only a safety copy), so the 5 MB limit still applies to the normal data. I did not build the archive that removes old orders from live storage. Cloud sync reads an order that is missing on a phone as deleted and deletes it for everyone, so removing old orders needs a change in cloud.js first. Roles and encryption are Phase 3.

Phase 3 changed security.js (manager PIN: hasManager, verifyManager, setManagerPin, removeManagerPin), guard.js (needsManager, and the ask box uses the manager PIN for refund, delete, correct and manual discount) and backup.js (encrypt, decrypt, isEncrypted, saveLocked). New tests: tests-security.js, tests-lockedbackup.js and tests-rules.js, and the backup tests grew by 6.

Phase 4 changed cloud.js so pending() can look at only some lists.

Roles and buttons (3 December 2026)

New file shared/js/roles.js, loaded in the head of every app page after security.js. It knows who is using the phone: owner, manager, cashier, or none (signed in but not on the staff list). The answer comes from cloud.js after sign in and is kept in localStorage (marinabays_role_v1), so a cashier phone stays limited offline and signed out. A phone that never signed in has no role and is not limited. Limited means cashier or none.

How a page uses it:
- <script src="../../shared/js/roles.js" data-manager-only> closes the page to limited phones (Managers only screen).
- data-mgr on any element hides it on limited phones.
- MBRole.limited() tells a page script. MBRole.onChange(f) runs when the role changes. MBRole.label() gives the words for the screen.
- A manager can open a limited phone for 10 minutes with the Manager PIN (only when one is set in Security).
Manager only pages: analytics, calendar, checks, data, menu, recipes, settings, security, qr-print.

Limits, so nobody is surprised: this hides screens. Cashiers must write sales, so the sales data is still synced onto their phone and a technical person could read it. Real protection for the numbers would need the sales kept apart in the cloud, which is a bigger change. The role lookup was not run against real Firebase here (no network). Try it on a second phone with a cashier account after the staff list is made.

Buttons: shared/css/brand.css has a new block at the end. .btn and .btn.sm are outlined buttons that work on links and buttons. .text-btn is now a bordered button (it was underlined text). The links in the top bar are buttons. The old links in text are buttons now (Money counter, Expenses, Analytics table, Calendar quick links, Menu, QR print, reminder bars, 404 and the first page, and the Open Data button in the storage warning).

cloud.js: new getRole in the Firebase part and findRole after sign in. Nothing else in sync changed. quota.js: the Open Data link is a bordered button. sw.js: roles.js is kept for offline use and the cache name is now mbc-v53.

Orders to Google Sheets (3 December 2026)

New shared/js/sheets.js (loaded after shift-lib.js on POS, Shift, Receipts, Home and Data) and docs/google-sheets/Code.gs (the Google Apps Script) with docs/google-sheets/README.md (setup in plain steps).

How it works: the phone sends each order to the Apps Script web address, which writes one row per item to the Orders tab. The app looks at the last 3 days every 30 seconds (and when the internet comes back, and right after a delete) and sends whatever the sheet has not confirmed. The sheet confirms by answering ok, so an order is never counted as sent until Google says so. Sending is safe to repeat: the script removes the old rows of an order before writing its new rows. A refund changes the order, so it is sent again with Status Refunded. An order deleted on this phone (one order, or a whole shift) is marked Deleted in the sheet and its rows stay. Orders that are only missing on a phone (after a restore, for example) are never marked deleted.

Columns: Order ID, Order no., Date, Time (Philippine time), Shift, POS, Cashier, Type, Customer, Beeper, Table, Line, Item, Size, Add-ons, Note, Qty, Unit price, Line discount, Line total, Order gross, Order discount, Order net, Payment, Discounts used, Status, Refunded at, Owner order. The order totals sit on the first row of each order only, so a sum of a column never counts an order twice.

Keys on the phone: mbsheets_cfg_v1 (address, code, on/off), mbsheets_sent_v1 (what the sheet has confirmed, as a short fingerprint per order), mbsheets_del_v1 (deletes to mark), mbsheets_state_v1 (last sent, last problem). They start with mbsheets_, not marinabays_, on purpose: backup.js only saves marinabays_ keys, so the secret code is not in backup files. After a restore from a backup the app simply sends again what the sheet does not have.

Limits: the sheet is a report copy, nothing is read back. The secret code sits on each phone that sends, so a cashier phone that a manager sets up holds it (it is stored as plain text on the phone, like the other settings). The code only lets someone add or replace rows in this one sheet. Each phone that should send needs setting up. Google may take a few seconds to answer; the app waits up to 25 seconds, then tries again later. Only tested here against a mock of the Google endpoint and a copy of the script run in a fake sheet, not against real Google. Try Test connection, then one real sale.

sw.js: sheets.js is kept for offline use and the cache name is now mbc-v54.

One look for every page (3 December 2026)

New shared/css/ui.css, loaded last on every page (order is now app.css, wide.css, brand.css, ui.css). What it settles:
- Type: the serif is only for the cafe name in the header. Headings, tile titles and numbers are the system font. Two heading levels: a small capital label for a group (.sect, h2.sec) and a bold title for a block (h3, .exp-h, .day-h, .monthbar h2).
- Header: logo, the cafe name, the page name under it, and at most two buttons (one related page, and Home). "All apps" is now Home everywhere. The name no longer runs off the edge on a phone.
- Cards, fields, sheets and chips share one corner size, border and spacing (tokens at the top of ui.css). The Analytics date chips were their own copy of the chips; they now share the one look and wrap instead of hiding what is off to the side.
- Home: the Manage and Settings lists are a stack of cards on a phone (they had dark top borders and square corners).
- Hover feedback for a mouse (not on phones), and less motion for people who ask for it.
- sw.js: ui.css is kept for offline use and the cache name is now mbc-v55.

Header buttons by page: POS has Shift. Shift has POS. Calendar has Analytics. Analytics has Calendar. Menu has POS. Recipes and QR print have Menu. Every other page has Home only. The Menu link on the POS header and the Analytics link on the Shift header were taken out (they are one tap away on Home), to keep every header the same size.

POS update (7 December 2026)

app-data.js: normMenu (reads an older menu with empty optionGroups and a desc on every item, writes nothing), optionGroupsFor(catId), and the Out of stock list: isOut, setOut, outCount, reloadAvail (key marinabays_avail_v1, one record per item {o: 1 or 0, t: time}, newest wins, setOut re-reads storage first so two tabs do not undo each other). An item's old soldOut flag counts until a record exists for it.

shift-lib.js: markCorrected replaces refund (the order keeps its place, cor = 1, corT, corShift for the old way, ret for cups and lids); normSale and normReport rename the old field names whenever sales or shift reports are read, merged, restored or saved; day and report fields are corrected and cashCorrected (the formula is the same: start + cash payments - cash of corrected orders - paid out); correctPrompt (reasons list) replaces refundPrompt; groupLines groups lines by menu section and is used by the receipt, the printed order ticket and the POS; order lines keep cn (section name) and sel (option choices, shown under the size on the receipt). A corrected order's receipt says CORRECTED - NOT COUNTED. The report rows are Corrected, not counted (cash) and Corrected orders.

cloud.js: new list avail (sync_avail). Fixed classify: for lists that keep only a fingerprint of what was synced, a phone that had not changed a record counted as having changed it, so it ignored the other phone's newer version and uploaded its old copy over it (menu, settings, sales, shifts, counter, recipes). It now compares the local record with the synced fingerprint. firestore.rules: sync_avail is in names() and in cashierWrites(); the menu is still manager only.

guard.js and security.js: the manager PIN is asked for delete, correct, mark corrected and manual discount (refund is gone from the list). sheets.js: Status is Corrected, the column is Corrected at, and the option choices come first in the Add-ons column; the sheet's old Refunded rows are replaced when an order is sent again (Send past orders does all). menu-snapshot.js: the public menu marks out of stock items from the same list. checks.js, daily-inv.js, vault.js: renamed fields.

(7 December 2026) app-data.js: groupNames() gives the category list (menu.groups, then any category a section uses). shift-lib.js: groupOf() and groupLines() group by category, makeSale saves cg on each line. cloud.js: the menu's category list travels in the menu order record (gn). Nothing is written when the menu is read.
