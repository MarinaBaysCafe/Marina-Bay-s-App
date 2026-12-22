The Stock page. It has four parts. Levels shows every stock item with its level and a low limit you set by tapping the item. Move records stock in (with supplier and cost), waste and adjustment (each with a reason), and a transfer from one item to another. Count takes a count and shows expected, counted and the difference. Reports lists items sold with no recipe, recipe ingredients with no stock item, count differences and all movements, and saves a CSV.

A manager or owner sees all four parts. A limited (cashier) phone sees only the waste form. Nothing recorded here can be edited or deleted. A mistake is fixed by adding an adjustment. Stock levels are worked out each time from the last count, the movements since, and what sales used, so there is nothing to get out of step.

Update on 11 December 2026: this page is new in hardening Phase 2. Tested with a fake browser only, not on a real phone.

Update on 13 December 2026 (hardening Phase 4, storage and sync strength): The page script now waits for the orders to load before it starts (instant in the old storage). No other change.

Update on 19 December 2026 (fixes after Phase 4): Items with no starting stock show a grey note instead of a red number.

Update on 22 December 2026 (hardening Phase 5, security and launch readiness): This page now loads shared/js/errlog.js, which keeps a small error log on this phone. Nothing else on this page changed.
