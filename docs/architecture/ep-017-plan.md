# EP-017 plan: receipts with line items, and transaction groups

- Status: approved by the owner on 2026-12-14 (D1 to D12, with the agreed safeguards and clarifications; revision 2, section 10). PR A first; PR B needs its own authorization.
- Rules: ADR-052 (proposed with this plan), ADR-022 (accepted), ADR-042 (accepted), ADR-018 and ADR-051 (EP-114).
- Branch: `ep-017-plan`, rebased on `main` after EP-114 (PR #114, e48931d). Two PRs in turn, with a stop after each (D12).
- Order: after EP-114, so `groupId` and the new tables follow its rules. The two plans are written together; the builds do not overlap, as both touch sync and stored records.

## 0. What already exists

- **Bill photos** (EP-094): up to 5 per record, each with the SHA-256 of the stored JPEG; in backups, never in CSV.
- **Split payments** (EP-048): `allocations` on a transaction, up to 200, adding up exactly; category totals, budgets and filters read them through one function; a refund is spread over them.
- **Groups** (ADR-022): designed, not built.
- **Merchants and products**: EP-045, not built.

## 1. What the user sees

- **S18 Receipt** (web and Android), opened from S05 of an expense ("Add receipt", or "Receipt" when there is one) and from S04 after saving with "Add receipt".
  - Header: merchant, the payment's date, wallet and amount (or the purchase's payments), and the photos of the payment(s), with Add photo.
  - Lines: description, quantity, unit price, line total (worked out, editable), category (the tree picker, prefilled with the payment's category), note. Add line, remove line, move up and down. A discount is a line with a minus total.
  - A bar shows the lines' total against the payment: "Left to add" or "Over by"; per-category totals as they would be set.
  - **Save draft** at any time. **Confirm** when the lines add up and each has a category; it shows the categories the payment will take first (ADR-052).
  - Duplicate warning: "This may already be recorded" with a link to the other record; Save stays available.
- **S05** shows the receipt card: merchant, number of items, Confirmed or Draft, "No longer matches" when it does not; opens S18. Delete receipt (confirmed) leaves the payment's categories as they are.
- **S03** marks rows "Receipt" (and "Part of a purchase").
- **S04, Pay from several wallets** (expense only, new record): turns the wallet into a list of payments (wallet and amount each, 2 to 10, one currency), with the total shown; category or split applies to the purchase. Save records them in one command.
- **S05 of a grouped payment**: "Part of a purchase: x of y" with the other payments listed; Delete asks "This payment" or "Whole purchase".

## 2. Data

| Change | Where | Migration |
|---|---|---|
| `receipts` table: subject (`transactionId` or `groupId`), `merchantName`, `currency`, `status`, `lines[]` | packages/contracts/src/entities/receipt.ts | SQLite 21, IndexedDB 21, cloud `20261215000000_receipts_groups.sql` with RLS, `ep_sync_table` and `pull_changes` updated |
| `transaction_groups` table: `currency`, optional note | contracts | same migration |
| `groupId` on transactions, optional | transaction schema; additive, no `schemaVersion` change (ADR-018, ADR-051) | none (JSON data) |
| Command `group.record`, `group.void` | ledger commands, domain | none |
| Backup format 9 with the two tables; formats 1 to 8 restore with none | backup.ts | — |
| CSV and Excel: `group_id` column; receipts left out | dataExport, dataImport | — |

## 3. Core (PR A)

- **Domain:** line total rule (quantity × price, half away from zero; a typed total wins); the confirm checks; category totals from lines; the proportional spread for groups (largest remainder in payment order, as EP-048 D3); `group.record` (2 to 10 expense payments, one currency, all wallets active, one entry each, atomic, one key) and `group.void` (every live payment; refused while any has active refunds, as a single void is).
- **Application:** receipt use cases (save draft, confirm, delete) with ADR-047 binding; confirm writes the categories through `transaction.annotate` (posts nothing); "no longer matches" worked out on read; duplicate checks (photo hash on this device; merchant, date and total over receipts); S05, S03 and S18 loaders.
- **Sync:** both tables synced; `sync-push` refuses a receipt or group whose subject is missing, replays `group.record` and `group.void`; a receipt edited on two devices goes to review whole (its lines are one value).
- **Reports:** unchanged: categories come from allocations, already counted once.

## 4. Screens (PR B)

S18, the S05 receipt card and group section, S03 marks, S04 "Pay from several wallets", on web and Android, English and Arabic, ADR-047 record identity, 200% text and font scale 1.3, screenshots for the look gate (R14).

## 5. Decisions for the owner

- **D1. ADR-052** takes the receipt rules out of ADR-033, which stays proposed for other attachments, merchants and products. Recommended.
- **D2. A receipt is its own record**, draft or confirmed, posting nothing. Recommended.
- **D3. Lines**: description, quantity (exact, up to 3 decimals), unit price, line total (typed total wins), category, note; discounts as minus lines; at most 200. Recommended.
- **D4. Confirming sets the payment's categories** from the lines; every line needs a category (prefilled); each category's total above zero. Later changes to the payment never change the receipt or the categories by themselves; the receipt says it no longer matches. Recommended.
- **D5. Expenses only.** Recommended.
- **D6. Merchant as free text** until EP-045. Recommended.
- **D7. Duplicate warning** on an identical photo or the same merchant, date and total; it only warns. An identical photo is found on this device only, as photos do not sync. Recommended.
- **D8. Groups of 2 to 10 payments in one currency**, recorded by one command, the category or split spread in proportion. Alternative: payments in several currencies; no rate would be inferred, so the total could not be shown. Recommended: one currency.
- **D9. Payments of a group stay ordinary**: edited, refunded or deleted one by one; "Delete whole purchase" voids all. Recommended.
- **D10. A group's receipt** spreads each category over the payments in proportion. Alternative: line categories informational only for groups. Recommended: spread, so the receipt's categories count.
- **D11. Photos stay on payments**; S18 shows them all. ADR-042 unchanged. Recommended.
- **D12. Two PRs**, core then screens, with a stop after each; targeted tests while building, the fixed set before each merge, full suites at the end of PR B only if the owner asks.

## 6. Tests

- **Domain:** line totals and rounding, typed totals, discounts, quantities with 3 decimals; confirm checks (exact total, missing category, a category at zero or below); proportional spread with remainders; `group.record` atomic, retry replays, reused key refused, mixed currencies and archived wallets refused; `group.void` with and without refunds; balances, budgets and category totals equal to the same payments entered by hand.
- **Application:** draft, confirm, delete; "no longer matches" after an amount or category change; duplicate warnings; record identity binding; backup round trip with format 9; CSV and Excel `group_id`.
- **Adapters:** SQLite and IndexedDB conformance for both tables and the migration.
- **Cloud (local stack):** receipts and groups sync both ways; a receipt for a missing payment refused; a group recorded offline replays; a receipt clash goes to review; RLS: a second account cannot read either table.
- **Screens (PR B):** web specs in Chromium, Firefox and WebKit, Maestro on Android, English and Arabic; axe; 200% text; screenshots.

## 7. Commands

`pnpm format:check`; `pnpm turbo run typecheck lint test`; `supabase start`, `supabase db reset` and the sync and RLS tests on the local stack (restart the edge runtime); `pnpm --filter @expense-planner/web build` and the affected Playwright specs; `pnpm run android:release` and the affected Maestro flows; `node scripts/build-catalog.mjs` (counts only, no PDF, no review page).

## 8. Risks

- **Categories changed without the user seeing it.** Only Confirm writes them, after showing them; nothing changes them later by itself.
- **A group that no longer adds up.** Its total is always derived from its payments; a receipt says when it no longer matches.
- **Duplicate checks on large profiles.** Receipts are matched by date first; the benchmark gains a receipts case.
- **Older apps.** `groupId` is additive and the tables are new; with EP-114 an older app keeps both.

## 9. Also in this PR

BACKLOG.md records EP-017's plan; DECISIONS.md takes the approval; ADR-052 listed once accepted; catalog F-12.03, F-12.05, F-12.06 statuses with each merge, counts only otherwise.

## 10. Revision 2 (owner, 2026-12-14)
The receipt fields, line kinds, adjustment and VAT rules, states, single-category rule, purchase attribution and integrity rules are in ADR-052, revision 2; they replace section 1's line fields and D3 where they differ. PR A builds them in the domain (one pure function from a receipt to its category totals), the application (receipt and purchase use cases, attribution, original, refunded and net amounts, Needs review, duplicate warnings), storage, backup, CSV and sync. Tests add: item and receipt discounts, VAT inclusive and exclusive, non-taxable items, rounding, categorized adjustments, exact reconciliation of items, categories, receipt and payments; different cards per payment; attribution totals per person, tag and event; interrupted saves, repeated submissions and offline edits on two devices.
