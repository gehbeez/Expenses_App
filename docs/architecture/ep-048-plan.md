# EP-048 plan: split a transaction across categories (allocations) and transaction groups

- Backlog: EP-048 (P1, R2). ADR-022 (accepted 2026-11-05) holds the model; this plan only applies it.
- Dependencies: EP-036, EP-013, EP-014 (all done). EP-049's "incomplete report" warning, which older apps need, is already on `main`.
- It unblocks EP-017 (receipt line items), and through it EP-042 and EP-045.
- Status: approved by the owner on 2026-11-30 with D1 to D10 as recommended.

## 1. Scope

### What the user can do
- **Split on S04.** Below the category, a "Split" action turns the one category into lines. Each line has a category, an amount and an optional note. Lines can be added and removed.
  - The form shows what is left to allocate. Save is blocked until the lines add up exactly to the amount.
  - Income and expenses can both be split; every line's category must be of the same kind.
  - Turning Split off with one line left goes back to a single category.
- **S05** shows the lines (category, amount, note) under the payment.
- **S03:**
  - A split row shows "Split · 3 categories" with the first category's icon.
  - With a category filter on, a split row that matches shows the matching amount beside the full payment (ADR-022).
- **Reports count the lines** on Home's donut, S08 budgets with their subcategory breakdown, S10 statistics and the S03 category filter. Each line counts once, including in the main-category roll-up.
- **Edits:**
  - Changing the lines without changing the amount is a category edit: no ledger entry, shows Edited (ADR-020).
  - Changing the amount is a ledger edit, and the same save carries the new lines (ADR-022).

### What never happens
- **The ledger doesn't change.** A split transaction is still one payment with one `POSTING` entry. Lines never post, and wallet balances never change because of a split.
- **Income and expense totals don't change.** They still use the transaction's amount.
- **Older apps.** An older app can't change a split record (ADR-018). It counts the record in balances, keeps it through sync, and its reports show the incomplete-report warning (EP-049).

### How it is built
- **Contracts:** `allocations` becomes an optional field of the transaction.
  - It is a list of 2 to 200 lines `{ categoryId, amountMinor, note }`.
  - A record has `categoryId` or `allocations`, never both.
  - A record with allocations is stored at `schemaVersion` 3. Plain records stay at 2, so an older app can still edit them.
  - `KNOWN_SCHEMA_VERSIONS.transactions` becomes 3. `DATA_FORMAT` stays 1 (ADR-022).
- **Domain:**
  - `categoryLines(transaction)` returns the allocations, or one line from `categoryId`. Budgets, statistics, the dashboard, history filters and refunds read categories only through it (ADR-022, "one read path").
  - `allocateByLargestRemainder(total, weights)` splits an amount exactly. It's used for refunds (D3).
  - The ledger checks the lines on record, revise and annotate. They must sum exactly, have positive amounts, a category of the right kind, and no duplicate category (D5).
  - `fieldClass` treats `allocations` as a category field, so it posts nothing.
- **Record revisions:** an edit that changes the lines keeps the earlier lines in `record_revisions.earlier`, as a new optional `allocations` key (OD-40).
- **Storage:**
  - No migration. Records are stored as JSON on SQLite, IndexedDB and in the cloud's `data` column, so the field needs no new column.
  - The `sync-push` function checks the lines with the same domain code, so it is rebuilt and served again on the local stack.
- **CSV and backups:** see D7. Backups need no format change; the header's table versions already make an older app refuse a file holding version 3 records.

## 2. Decisions for the owner

| # | Question | Recommended | Alternative |
|---|---|---|---|
| D1 | Scope | Allocations now. Transaction groups (one purchase paid from several wallets) move to EP-017, where receipts first need them | Both in EP-048: a new `transaction_groups` table on the device and in the cloud, with a migration, sync, backup format 5 and its own screens |
| D2 | PRs | Two in turn, with a stop after each: PR A is the core (contracts, domain, application, sync, CSV); PR B is the screens (S04, S05, S03 on web and Android) | One PR |
| D3 | A linked refund of a split expense (ADR-025 counts it under the original's category) | Spread across the lines in proportion to their amounts, exact to the minor unit (largest remainder, in line order), so every budget gets its share back | The user picks one line at refund time; or the largest line takes it all |
| D4 | How lines are entered | Amounts only, with what is left shown and "Put the rest here" on a line | Amounts or percentages (converted with the largest remainder, as ADR-022 allows) |
| D5 | The same category on two lines | Not allowed: one line per category, as a report shows one figure per category | Allowed; reports add the lines together |
| D6 | Templates, recurring rules, refunds and transfer fees | Stay one category. On a split form, "Save as template" and "Make recurring" are hidden, with a short note that splits can't be saved as templates yet | Add allocations to templates and rule versions too (schema change on both, more conflict cases) |
| D7 | CSV | One row per transaction as now, with an empty category and a new `split` column such as `Food › Groceries=30.00; Household=12.00`. Import reads it back, creating missing categories by path (as for `category` today). Excel (EP-066) gets the same column once PR #75 is merged | One row per line, with a shared transaction id and the line's amount (changes what a row means, and totals per row) |
| D8 | Changing the amount of a split transaction | The lines stay as typed and Save waits until they add up again; nothing is rescaled automatically | Rescale the lines in proportion to the new amount |
| D9 | The S03 category filter on a split row | Row shown once, with "Groceries 30.00 of 42.00". Day totals still use the full payment, as they show cash | Day totals use only the matching amounts |
| D10 | Debt interest (EP-016) | Not splittable: it changes only with its payment | Splittable like any expense |

## 3. Affected modules and files
- `packages/contracts`:
  - `entities/transaction.ts` (allocations, the refine and the version rule), `entities/recordRevision.ts`, `ledgerCommands.ts` (record, revise, annotate) and `compatibility.ts`.
  - The history item gets an optional matching amount.
- `packages/domain`:
  - a new `allocations.ts` (`categoryLines`, the check, largest remainder);
  - `budgets.ts`, `statistics.ts`, `dashboard.ts` (donut), `history.ts` (filter and label), `refunds.ts` (`refundLines` spreads per D3), `ledger/apply.ts` and `ledger/fieldClass.ts`, and `sync.ts` (comparing records for replays).
- `packages/application`: `transactions.ts` (form ↔ record), `history.ts`, `budgets.ts`, `statistics.ts`, `dashboard.ts`, `conflicts.ts` (the S17 review shows the lines), `dataExport.ts`, `dataImport.ts` and `templates.ts` / `recurring.ts` (the D6 guard).
- `packages/ui`: messages in English and Arabic; `historyChips.ts` is unchanged.
- PR B screens (web and Android):
  - `TransactionEditorScreen.tsx` with a new `SplitLines` component, S05, the S03 `HistoryScreen` rows;
  - plus the screens that read `t.categoryId` directly today (Home widgets, statistics, budgets), which move to the shared lines.
- `supabase/functions/sync-push`: nothing to write; it uses the updated domain code and is served again.
- No migration on any store, and no new dependency.
- Docs: `docs/ep-048/verification.md`, catalog (the F-entry for allocations), BACKLOG, CHANGELOG, DECISIONS, both screen inventories (S04, S05, S03).

## 4. Risks
1. **A report still reads `categoryId` directly** and misses the lines, or counts the full payment under no category.
   - A domain test feeds a split expense through every report function and checks each line once.
   - A lint-style test greps the report code for `.categoryId` reads outside `categoryLines`.
2. **Refund spreads (D3)** must sum exactly, and stay stable when the original's lines change later: the spread is computed on read from the current lines, never stored.
3. **Sync with an older device.**
   - An older app refuses to change a version 3 record and shows the incomplete-report warning.
   - A newer device editing a record that an older one also edited goes to review as today.
   - Tested in the sync suite on the local stack.
4. **S04 length on phones.** Many lines push Save off screen. Save already sits in the fixed bar (Phase 2D), and the refused-save message is shown there (EP-094).
5. **Overlap with open PRs #75 to #77** in BACKLOG, CHANGELOG, DECISIONS, the catalog and `dataExport.ts`. PR A should start after #75 merges, or rebase onto it.

## 5. Tests
- **Domain:**
  - lines sum exactly;
  - wrong kind, duplicate category, a zero line, more than 200 lines, or both `categoryId` and `allocations` set are each refused;
  - largest remainder (worked examples, including 3 lines and 1 minor unit);
  - every report counts a split once per line, with the main-category roll-up and nested budgets counted once (ADR-017, ADR-006);
  - a refund spread (D3), partial and several refunds, across months;
  - an annotate of lines posts no entry, and a revise with a new amount posts its reversal and replacement;
  - a retry replays.
- **Application:**
  - form round trip;
  - S03 filter matching amounts;
  - conflict review shows the lines;
  - CSV export then import into an empty profile gives the same lines (Batch 5 D1);
  - a backup round trip;
  - an app at version 2 treats the record as read-only (simulated with `KNOWN_SCHEMA_VERSIONS`).
- **Sync (local stack):** a split record syncs between two devices; a line edit on both devices goes to review; the server refuses lines that don't add up.
- **Web E2E** (PR B, three browsers, English and Arabic): split an expense into 3 lines, check S05, S03, S08 and Home; edit the lines; take a refund and check the budget.
- **Maestro** (PR B): the same on Android, with `s04-keyboard` and `transactions-at01` again.
- **Screenshots** (PR B): S04 with lines, S05 and S03 rows, in English and Arabic, light and dark, phone and desktop; 200% text.

## 6. Commands
- `pnpm -s turbo run lint typecheck test` and `pnpm -s format:check`
- `pnpm -C packages/sync test` against the local stack (`supabase start`, functions served)
- PR B: `pnpm -C apps/web exec playwright test` (affected specs, then the full run), `pnpm -C apps/mobile run android:release` and the Maestro flows
- `node scripts/build-catalog.mjs --pdf`, then `--check`
