# Batch 6 plan: EP-016 (people and debts) and EP-029 (app lock)

Date: 2026-11-15. Status: **approved by the product owner on 2026-11-15, with the recommended decisions D1 to D14.** PR A (EP-016) merged as PR #57. PR B (EP-029) merged as PR #58 (2026-11-16).

Two R2 items, one plan, two PRs in turn with a stop after each (DECISIONS.md, 2026-11-07, batching): PR A is EP-016, PR B is EP-029. EP-016 changes money and sync; EP-029 touches neither. The open items (hands-on tests, review page republish, the Expo upgrade finding S-2) run alongside and need the owner.

Follows ADR-001, ADR-002, ADR-004, ADR-007, ADR-008, ADR-018, ADR-019, ADR-020, ADR-021, ADR-022 (no change), ADR-024 and ADR-028 (proposed, D1).

## PR A: EP-016, S14 people and S15 debts

### Data (new records, all with the normal record fields)
- **`people`** (ADR-028): name (required, 1 to 80 characters), phone (optional, typed by the user), note, group (D4), status active or archived. One table for every role, so no contacts table ever exists.
- **`debts`**: direction (`receivable`, owed to me, or `payable`, I owe), person id or a free-text name (one of the two is required, as the blueprint's S15 says), principal and currency, the date opened (ADR-005 occurrence fields), optional due date, note, status, an optional write-off (date and amount), and the movement posted at opening, if cash moved.
- **`debt_settlements`**: debt id, wallet, principal amount, optional interest amount and its transaction id, the movement id, date, note, status.
- **Outstanding is never stored.** It is principal minus active settlements minus any write-off, worked out on read in `packages/domain`. Status (open, partial, settled, written off, overdue) is derived too; overdue means a due date has passed in the profile's time zone with an amount still outstanding.

### Ledger commands (`packages/domain`, replayed by `sync-push`)
Debts are ledger commands, not application writes, so the server replays them and enforces the same limits across devices (ADR-007, EP-021 D2).
- `debt.open`: creates the debt. With a wallet it posts one `DEBT_LEND` (money leaves) or `DEBT_BORROW` (money arrives) movement in the same command (ADR-019). Without a wallet it posts nothing (ADR-004).
- `debt.revise`: changes principal, wallet or date. A cash debt's movement is reversed and replaced (ADR-002). Principal can never fall below what is already settled or written off.
- `debt.annotate`: person or name, note and due date. Posts nothing (ADR-020).
- `debt.settle`: one settlement. It posts a `DEBT_REPAYMENT_IN` or `DEBT_REPAYMENT_OUT` movement and, when interest is entered, one interest transaction (D6), in one command with one idempotency key (ADR-021). The wallet must be in the debt's currency (D7).
- **Overpayment** is rejected. The screen offers to record the extra as a new debt in the other direction, done in the same command: the settlement for the outstanding amount, then a new opposite debt with its own movement for the extra (ADR-004).
- `settlement.void`: reverses the movement and the interest together and raises the outstanding amount again (ADR-021).
- `debt.void`: only when no active settlement exists. Reverses its opening movement, if any.
- `debt.writeOff` and `debt.reopen`: close the outstanding amount with no wallet effect, and undo it (D8).
- Financed purchases (`financedByDebtId`), schedules and the correction workflow stay in EP-038.

### Reporting
- Movements already stay out of income, expense, budgets and category totals, and count in balances and in the `capitalDebt` cash-flow class (EP-049). No change to that.
- Interest paid is an ordinary expense in "Fees & charges" by default, and interest received is ordinary income (D6). Both count in reports and budgets when paid.
- S02 gets one Debts widget: "Owed to me" and "I owe", per currency, shown only while an open debt exists, and linking to S15 (D9). Net worth stays in EP-044.

### Screens (web and Android, English and Arabic)
- **S14 People** under More: list with search and a group filter; add, edit, archive and restore; a person's detail shows their debts and the transactions linked to them (D5). No phone import (D3).
- **S15 Debts** under More: totals by direction and currency; a list filtered by status and direction; create a debt (direction, person or name, amount, currency, optional wallet, date, due date, note).
- **S15 detail:** outstanding amount, status, settlement history with each wallet, date and running outstanding amount, and actions Record payment, Write off, Reopen, Edit, Void.
- **Record payment:** before saving, the effect is stated as DECISIONS.md (2026-11-03) requires, for example "Pay 200 SAR to Khalid from Cash. Cash balance goes down by 200 SAR. This isn't counted as an expense. Remaining debt: 300 SAR."
- **S04 and S05:** an optional Person field on income and expense (D5); S19 gets a Person filter (FR-006).
- **S07 history:** debt movement rows link to their debt.
- **S17 review list (EP-022):** people, debts and settlements get readable labels and their fields in the comparison.

### Storage, sync, backup and CSV
- SQLite migration 14 and IndexedDB version 14 create three empty tables; existing rows are untouched.
- A Supabase migration adds `people`, `debts` and `debt_settlements` with RLS for their owner, client writes only through `sync-push`, and the existing version trigger and `server_seq`. `SYNC_TABLES` adds them: `people` before transactions, `debts` and `debt_settlements` after movements. Debts and settlements are financial tables.
- Two devices that both pay toward the same debt: the server replays the second payment against its own state; if it would overpay, it is refused and set aside for review (EP-022), and nothing is double counted.
- The encrypted backup includes the new tables, as it copies every table (EP-028); its format version goes up, and an older app refuses the newer file (ADR-018).
- CSV export adds `debt` and `person` columns to movement rows. CSV import still imports debt movements as plain movements, which keeps balances; the preview says they are not linked to a debt, and a backup restores debts in full (D10).

## PR B: EP-029 app lock

- **S16 Security:** turn on App lock, choose a PIN (D11), and on Android optionally unlock with biometrics (D12). Lock after: immediately, 1 minute (default), 5 minutes or 15 minutes away.
- **When locked, nothing shows:** the lock screen covers the app before its first render on start and on return, and on Android the app's preview in Recents is hidden while the lock is on (D13).
- **Wrong PIN:** after 5 wrong tries, a wait that doubles from 30 seconds. Nothing is erased.
- **Forgotten PIN** (D14): biometrics still unlock; otherwise the only ways back are Reset data (erases this device's data) or a restore from a backup. The screen that sets the PIN says so.
- The lock is a device setting, kept in the app registry like the theme, and never in backups, exports or sync. Its PIN is stored only as a salted PBKDF2 hash (WebCrypto on web, the native PBKDF2 on Android, EP-028).
- Sync keeps running while the app is locked; notices wait until it is unlocked.
- **On web the lock only hides the screen.** The data in IndexedDB is not encrypted by it, and S16 says so in plain words.

## Decisions for the owner
- **D1: Accept ADR-028 as written.** Its share rules apply only to EP-040; EP-016 uses only the `people` entity. Recommended: accept.
- **D2: Phone numbers sync** with everything else once the user has turned on sync (the blueprint: contacts stay local unless the user opts into sync), and are part of the ADR-008 legal review. The alternative is a device-only phone field. Recommended: sync.
- **D3: No phone address-book import in this batch.** It needs `expo-contacts` and a permission flow, and web has no address book. Recommended: a new R2 item, EP-087.
- **D4: Groups:** one per person: Family, Relatives, Friends, or a custom name typed by the user, offered back as a choice; no group table. Recommended.
- **D5: Person on a transaction** is a record link `withPerson` (no share) added to the link registry, edited as metadata that posts nothing (ADR-020). Kept apart from `attributedTo`, which carries EP-040's shares. Recommended: include in PR A.
- **D6: Interest** is optional on a payment and entered by the user; the app calculates none (ADR-021). Paid interest is an expense in "Fees & charges"; received interest is income in a category the user picks. Recommended: include.
- **D7: A payment must use a wallet in the debt's currency.** No conversion (EP-078, no inferred rates). Recommended.
- **D8: Write-off** closes the outstanding amount with no wallet effect, never counts as income or expense, and shows only on S15 (a "Written off" line and total). This settles the open "write-off reporting flag" item. It can be undone with Reopen. Recommended.
- **D9: The S02 Debts widget** as described, below today's widgets. Recommended: include.
- **D10: CSV** as described: debts round-trip only through a backup. Recommended.
- **D11: PIN** of 4 to 8 digits, entered twice. Recommended.
- **D12: New Android dependency** `expo-local-authentication` (Expo SDK 58 version, pinned) for biometrics. Without it, the lock is PIN only. Recommended: approve.
- **D13: New Android dependency** `expo-screen-capture`, to hide the Recents preview (Android FLAG_SECURE) while the lock is on. Its side effect is that screenshots of the app are blocked while the lock is on. Without it, the preview may show the last screen. Recommended: approve.
- **D14: Forgotten PIN** as described: no recovery that skips the PIN. Recommended.

## Risks
- **Money across devices:** concurrent payments, a void on one device against a payment on another. Covered by the server replay and EP-022 review; tested on the local stack.
- **ADR-021 invariant:** after every command, outstanding equals principal minus active settlements minus any write-off, never below zero, and interest never counts as principal. The tests check this after each step, including retries and voids.
- **Sync schema:** a third cloud migration on top of EP-021's. Tested with `db reset` from empty and against a stack holding EP-021 data.
- **App lock:** a lock screen that flashes data on start or return. Tested by screenshot on web and Android.

## Tests
- Domain: AT-08 (receivable 500 SAR, receive 200 into a wallet: outstanding 300, wallet +200, no income), every command's happy path, validation, overpayment and the opposite-debt offer, duplicate commands, voids, write-off and reopen, revise below the settled amount, interest as expense and as income, currency mismatch.
- Application and both storage adapters (`pnpm test:browsers` for IndexedDB), migration 14 on existing data.
- Sync (`test:supabase`): RLS for a second user, replay of a payment, two devices overpaying the same debt, a payment and a debt void on two devices.
- Web E2E (Chromium, Firefox, WebKit) for S14, S15, S04 person, S19 filter, S02 widget, the app lock; axe and the layout guards on the new screens in both languages.
- Maestro: a debts flow and an app-lock flow on a release build.
- `scripts/at-matrix-check.mjs` with AT-08 now passing on web and Android.

## Commands
`pnpm turbo run typecheck lint test`; `pnpm --filter @expense-planner/data-access test:browsers`; `pnpm supabase start`, `pnpm supabase db reset`, then `pnpm --filter @expense-planner/data-access test:supabase` and `pnpm --filter @expense-planner/sync test:supabase`; `pnpm build` then `pnpm test:e2e` in apps/web, once per PR; Maestro flows after a prebuild; `node scripts/at-matrix-check.mjs`; `node scripts/build-catalog.mjs --pdf` and `--check`.

## Docs at each merge
BACKLOG.md and backlog.csv, CHANGELOG.md, the catalog (F-06.01, F-06.03, F-08.01, F-08.03, F-08.05, F-08.07, F-08.09, F-16.19), the screen inventory (S14, S15), DECISIONS.md notes, and the acceptance matrix. One hands-on test by the owner at the end of the batch.
