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
