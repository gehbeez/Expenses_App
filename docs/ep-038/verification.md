# EP-038 verification

## PR A: financed purchases, charges, rebates, corrections, early settlement (2026-12-03)

Plan: docs/architecture/ep-038-plan.md (revision 3, sections 3, 4, 9 and 15). Local machine, Node, local Supabase stack only (no cloud project). No screens in PR A.

### Commands and results

| Command | Result |
|---|---|
| `pnpm format:check` | Pass |
| `pnpm turbo run typecheck lint test` | Pass, 36 of 36 tasks |
| `pnpm --filter @expense-planner/domain test` (inside the run above) | 448 passed, 29 files (27 new in `test/financedPurchases.test.ts`) |
| `pnpm --filter @expense-planner/contracts test` | 54 passed (stored-schema guard: snapshot regenerated after the allowed change, versions raised) |
| `pnpm --filter @expense-planner/data-access test` | 26 passed (new `test/financedScoped.test.ts`: 1,500 random EP-038 commands, each checked against the full ledger) |
| `pnpm --filter @expense-planner/application test` | 430 passed, 1 skipped (7 new in `test/financedPurchases.test.ts`) |
| `pnpm --filter @expense-planner/ui test` | 206 passed |
| `pnpm --filter @expense-planner/sync test` | 9 passed |
| `pnpm --filter @expense-planner/mobile test` | 192 passed, 30 suites |
| `supabase stop` and `supabase start` (local stack, so `sync-push` serves the changed domain code) | Done |
| `pnpm --filter @expense-planner/sync test:supabase` | 41 passed, 1 skipped (the EP-100 integrity check, run only with `EP100_INTEGRITY=1`); 4 new cases (16 to 19) |
| `pnpm --filter @expense-planner/data-access test:supabase` (RLS and account) | 25 passed |
| `pnpm --filter web build` | Pass |
| `npx playwright test test/debts.spec.ts test/refunds.spec.ts test/backup.spec.ts --project=chromium` | First run: 15 passed, 1 failed (backup spec, "backs up, restores over later changes"); alone it passed; then `--repeat-each=3`: 48 passed. The single failure was not reproduced; its cause is not established. |

Not run in PR A: Firefox and WebKit, the full web E2E suite, Maestro on Android (no screen changed; PR C runs them in full).

### Financial reconciliation

- ADR-021's worked example (1,200 price, 200 down, ten payments of 100 + 10): after every step, expenses recognized = cash paid + amount owed + written off; final: cash 1,300, expenses 1,300, owed 0. With balance-excluded entries left out of reports the purchase still counts (ADR-021).
- Charges paid now and added to the debt, rebates (partial and full), price corrections up and down, voids, write-off and reopen, early settlement with rebate, discount and fee: the invariant holds after each (domain tests).
- Random sequences: 40 seeds × 30 commands of payments, corrections, charges, rebates, write-offs, reopenings and payment voids; the invariant, the breakdown identity (owed = original obligation + corrections − rebates − repayments − written off) and "owed never below zero" hold after every accepted or refused command.
- Through SQLite (application tests): November expenses 1,260 (price and added fee) with the balance-excluded setting off; the budget takes the price in the purchase month; the wallet moves by the down payment only; after correction, rebate and early settlement the figures match the worked values (expenses 1,105 = cash 200 + 895 + discount 10).
- Two devices on the local stack: the purchase arrives whole (transaction schema version 4, debt version 2); a correction and a payment, a payment and a correction, a rebate and a payment made on different devices each send the second to review, and after "keep synced" both devices and the server hold the same entries and balances.

### Found and fixed during PR A
- A retried early settlement recomputed what was owed after the first one went through, so the retry was refused (nothing was posted twice). The early settlement now reads its figures once, when the form opens (`earlySettlementEditor`), as payments do, so a retry replays.
- A payment could be dated before the purchase it pays for. Payments toward a financed purchase are now refused before the purchase date, and the debt keeps the purchase's date when the purchase date moves. Other debts are unchanged.

### Final review before merge (2026-12-03)
Checked against the accepted ADRs (002, 004, 007, 018, 019, 020, 021, 025, 030, 043) and EP-038 D1 to D26, Q1 to Q6: amounts and owed figures, charges and rebates, wallet and ledger integrity, no double recognition, stored versions and older apps, offline and sync, audit trail, existing behaviour.
- Fixed: conflict review offered "Use my version" for EP-038 changes, which it cannot re-apply (see DECISIONS.md, "EP-038 rebate timing and PR A review"). Cloud tests 18 and 19 now check it is not offered.
- `pnpm turbo run typecheck lint test`: 36 of 36 tasks pass. `pnpm --filter @expense-planner/sync test:supabase test/conflicts.supabase.test.ts`: 18 passed.
- Known limitation recorded: an app older than EP-038 can still record a payment toward a financed debt it receives by sync; the server refuses any wrong one and sends it to review.

## PR B: repayment schedules (2026-12-03)

Plan section 6; D3 to D5, D7, D13, D15 to D17, D19, D20, D22, Q3. Local machine, local Supabase stack only. No screens in PR B (PR C).

| Command | Result |
|---|---|
| `pnpm format:check` | Pass |
| `pnpm turbo run typecheck lint test` | Pass, 36 of 36 tasks. domain 461 (13 new in `test/debtSchedules.test.ts`), contracts 54 (schema snapshot regenerated: two tables and one optional debt field added), data-access 27 (SQLite migration 19 test; a schedule conformance case), application 437 and 1 skipped (7 new in `test/debtSchedules.test.ts`), ui 207 (overdue wording), sync 9, mobile 192 |
| `pnpm --filter @expense-planner/data-access test:browsers` (IndexedDB conformance) | 3 passed: Chromium, Firefox, WebKit |
| `supabase migration up --local`, then `supabase stop` and `supabase start` | Migration 20261203000000 applied; stack restarted |
| `pnpm --filter @expense-planner/sync test:supabase` | 42 passed, 1 skipped (the EP-100 integrity check, by request); new conflicts case 20: a schedule syncs whole, two devices making version 2 differently go to review and end on one plan, nothing posted |
| `pnpm --filter @expense-planner/data-access test:supabase` (RLS and account) | 25 passed; both new tables are owner-only for reads and closed to client writes |
| `pnpm --filter web build`, then Playwright `backup`, `debts`, `home-batch8`, `home-layout`, `recurring`, `reminders` specs in Chromium, Firefox and WebKit | 98 passed, 1 skipped (the known WebKit storage skip) |
| `pnpm run android:release` (emulator `ep-spike`, host GPU), APK installed with `adb install -r` | Built and installed |
| Maestro: `debts-at08`, `home-b8`, `home-b8-ar`, `recurring`, `recurring-ar`, `reminders`, `reminders-ar`, `reminders-fire` | 8 of 8 passed |

Not run: the full web E2E and full Maestro suites (PR C runs them with the screens). The emulator crashed once on start-up (exit 139) before any flow ran; after a restart every flow passed.

### Checks of the rules
- A schedule never changes a balance, the amount owed or any entry (application test through SQLite; cloud case 20).
- Ten monthly installments of 100.00 for 1,000.00; quarterly 333.33 + 333.33 + 333.34; a 31st falls on a short month's last day.
- Payments fill installments oldest first; several payments go to one; a cancelled payment re-works them; a settled or written-off debt closes what is left.
- "Reduce later installments" after an early payment keeps the final date and counts the early payment once; earlier versions stay as they were.
- A version that does not add up to what is owed, starts in the past, or comes before the latest one is refused; a retried save writes one version.
- Reminders: one before each unpaid installment inside the 30-day window, and one the day after when turned on; none for a paid installment; never an amount.

## PR C: installment screens on web and Android (2026-12-03 and 2026-12-04)

Plan section 6; D4, D6, D7, D8, D10, D11, D15, Q1 to Q6. Local machine; Android emulator `ep-spike` (host GPU), release builds. No schema, ledger, sync or dependency change, so the cloud suites were not rerun.

| Command | Result |
|---|---|
| `pnpm format:check` | Pass |
| `pnpm turbo run typecheck lint test` | Pass, 36 of 36 tasks. domain 461, contracts 54, data-access 27, application 440 and 1 skipped (the installment form layer), ui 207, sync 9, config 19, mobile Jest 192 (30 suites) |
| `pnpm --filter web build`, then the full Playwright suite in Chromium, Firefox and WebKit | 746 passed, 16 failed, 159 skipped (44.7 min, with the emulator running beside it). The write-off test needed the new panel (fixed in 430e668, then passed in three browsers); 13 of the 16 passed when rerun alone. What still failed is the S02 keyboard test and AT-02 in Firefox, which fail on `main` too: EP-106 (owner, 2026-12-03) |
| Playwright `installments` and `debts` specs, three browsers, after the last fix | 45 of 45 passed |
| Playwright EP-038 design screenshots (`DESIGN_SCREENSHOTS=1`, Chromium) | 2 passed; 24 images in `docs/design/screenshots/ep-038/` |
| `pnpm run android:release` (three times during PR C) | Built and installed each time |
| Full Maestro suite, every flow except the three that need the local cloud stack (`cloud-signin`, `cloud-sync`, `conflict-review`) and `design-review-2a` (needs a gallery build) | 80 of 80 passed. The emulator crashed three times (exit 139, host GPU); the runner restarts it and runs the interrupted flow again (`export-excel-ar` was cut off once, then passed). Four flows failed on the way and were fixed in their steps, not the app: `categories-templates` (a hint below the fold), `installments` and `installments-ar` (the installment amount below its label), `installments-more` (a final date written for Dec 3) |
| Maestro `installments-text130` at `font_scale 1.3` | Passed; screenshots `android-debt-en-text130-*.png` |
| After the reopen-date fix, new release build: Maestro `installments-more`, `installments`, `installments-ar`, `debts-at08` | 3 passed; `debts-at08` failed once scrolling to the open-debts total, then passed on a rerun |

Not run: iOS, a real phone, TalkBack and screen-reader passes (EP-025 PR B), the cloud suites.

### Checks of the figures (web and Android, English and Arabic)
- A 1,200.00 phone with 200.00 down and a 60.00 fee added to the debt: total obligation 1,060.00, four installments of 265.00, Home expenses 1,260.00 in the purchase month (price and fee once); payments never count as expenses.
- One payment of 265.00: owed 795.00, installment 1 paid. A price correction to 1,100.00 brings it to 695.00, and the schedule says it no longer matches. A 25.00 late fee brings it to 720.00, and Home shows 1,185.00.
- An early payment of 465.00 and "Lower later installments": owed 595.00, the same final date, no installment left at 265.00.
- A write-off with a reason, then Reopen: the reason and the date stay in the history.

### Found and fixed during PR C
- Android buttons drew "Write off" as "Write" (on `main` since EP-016); labels up to 32 characters stay on one line at normal text size (bb7376d).
- Web: at 200% text on a 320 px page the schedule's progress bar pushed the debt screen sideways.
- The write-off history showed the reopening date as the UTC date, so a debt reopened just after midnight read as reopened the day before (seen at 02:59 on Android). Both apps use the profile's time zone now; a web test at 02:30 Riyadh time fails on the old code and passes now.
