Status: Point of sale

Checked on 2 December 2026, after Phase 4.

This is the cashier screen. It takes the order, charges it, prints the receipt and saves the sale. It has dine in and take out, add-ons, PWD and Senior discounts, VAT, split payment with cash and e-wallet, the beeper and table pop-up, held orders you can resume, search and the day's orders. Folder files: index.html, charge.js (the Charge sheet) and barcodes.js.

POS update added on 2 December 2026 (from MBC-TESTING-2-main-pos-update.zip): one tidy toolbar for search, section and the Drawer, Held and Orders buttons, buttons instead of links in the top bar, tap an order line to edit it, and a big Change box on the Charge sheet and on the done screen (it turns red when the amount is short). The matching POS rules in shared/css/wide.css came with it. The vault script tag was put back in index.html after the copy. The edit-line and the Change box are now tested (Phase 4).

Money in the Charge screen is worked out in whole centavos through money.js, and the sale total is added up in centavos too. Every saved sale is also copied to the vault (the IndexedDB safety copy). If the browser storage is full, the sale is still refused as before, but the vault keeps it so it can be put back from the Data page.

Tested by tests-charge.js (75 checks), tests-perf.js, tests-datasafety.js, tests-escape.js, tests-legacy.js and tests-sw.js. The page also loads in tests-pages.js.

New in Phase 4: a small chip next to the title that says how many orders are waiting to sync (for example 4 orders waiting to sync, or Offline · 2 waiting, or Sync problem). It shows only when this device is signed in to the cloud and there is something to say. It checks at most every 20 seconds and only looks at sales and shifts, because checking every list reads and compares all orders. I could not measure its real cost here, because that needs a signed in Firebase session.

Speed: the speed test opens the POS with 6,000 saved orders and passes. About 6,000 orders is also roughly where the 5 MB storage limit is reached, so storage runs out before speed becomes the problem. The storage forecast in the Data page tells you how close you are.

Refund and delete in the POS now ask for the Manager PIN when one is set (Phase 3).

Tested by tests-pos-update.js (28 checks): editing an order line (quantity, note, size, remove), the Change box (Change, Still needed, marked red, the big change on the done screen), and the sync chip.

Not built: a daily close lock and branch support. See the root STATUS.md.

Roles and buttons (3 December 2026): on a cashier phone the Orders list shows only today's orders and no day total, and the earlier and later day arrows are hidden. The Menu link in the top bar is hidden for cashiers. The links in the top bar and the text buttons (Cancel, Rest, Split payment and so on) are now bordered buttons.

Google Sheets (3 December 2026): loads shared/js/sheets.js, so a phone set up for it sends its orders to the sheet in the background. Nothing on this screen changes. When an order is deleted here, the sheet row is marked Deleted.

Look (3 December 2026): same header and headings as every page (shared/css/ui.css). Header buttons are Home (hidden here, the logo goes Home) and Shift.
