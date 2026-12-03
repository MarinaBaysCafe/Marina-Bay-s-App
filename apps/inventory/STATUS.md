Status: Inventory

Checked on 2 December 2026, after Phase 2.

The daily stock sheet. Bar, Kitchen and Stockroom tabs with OI, IN, TOTAL, OUT and CI for each item, an opening count, cups and lids from the POS, and output as text or PDF. It is the biggest app folder, with 23 files in js/ folders.

It does not use the vault. It keeps its own data and its own ledger code.

Tested by tests-inventory.js (16 checks), inventory.test.mjs and tests-escape.js.

Moving its big day-by-day data out of localStorage is part of Phase 2b.

Roles (3 December 2026): this page stays open to cashiers. It loads roles.js so a cashier phone stays limited everywhere. The top link back to All apps is a button (it already was).
