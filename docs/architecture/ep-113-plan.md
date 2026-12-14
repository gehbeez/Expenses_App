# EP-113 plan: return a paid charge on money lent (Batch 11 PR C)

- Status: proposed for the owner's approval (2026-12-13). No code before approval.
- Rules: ADR-049 and scenarios R1 to R14 (docs/architecture/batch-11-plan.md, section 5.1), accepted 2026-12-13. This plan adds no rule of its own; P1 to P8 below settle points ADR-049 leaves to the implementation.
- Branch: `ep-113-charge-returns`. One PR (Batch 11 D13: core and screens together), committed in steps.

## 1. What the user sees

- **S15, a charge on money lent** that is paid or partly paid gains **Return**. The form takes the amount, the wallet (active, in the debt's currency), the date (not before the payment it returns, not in the future) and a note. When several payments paid the charge, it lists them with what each can still return, and the user enters each part (R5). **Review** shows the effect first (cash leaves the wallet; what is owed is unchanged; income for the return's month goes down by the amount; the charge's category per part), then **Confirm return** posts one command (as the Return of a purchase, Batch 10 D2).
- **The charge row** shows "Returned x" under "Paid"; its returns are listed under it, each opening its detail; a voided return stays, marked voided.
- **Return detail** (the refund detail screen, income-return variant): amount, wallet, date, note, the parts with their payments and categories, a link to the debt, Delete (void, confirmed). No Edit: a correction is a void and a new return (R9).
- **Income figures** show **Gross income, Returned and Net income** apart when a return falls in the period, and only then: Home's balance card, S03 day totals, S10 totals, the S10 income ranking and trend, and operating savings (which use net income). A category whose net income is below zero shows its amount with no chart share (as EP-063 does for expenses).
- **S03 and S07** list a return as its own row ("Charge returned", cash out of the wallet); never as an expense, an expense refund or a debt movement.

## 2. Data

| Change | Where | Migration |
|---|---|---|
| Refund `returnsIncome: true`, `againstDebtId`, `chargeId`, `parts: [{ paymentId, amountMinor }]`; `originalTransactionId` and `categoryId` both null | `RefundSchema`, refund schema version 3 | None: refunds keep their fields in the JSON data column (SQLite, IndexedDB, cloud) |
| Entry type `INCOME_RETURN`, source `refund` | `LedgerEntryTypeSchema` | None: entry types live in the JSON data column; the cloud has no constraint on them |
| Command `debt.returnCharge` | `packages/contracts` ledger commands, `packages/domain` ledger | None |

- The refund refine changes only for `returnsIncome`: an income return has no original and no category of its own (its parts carry it, ADR-049 Category). Every other refund keeps today's rule.
- **Backups:** no format change. The header's table schema versions (refunds 3) make an older app refuse a file holding a return, as Batch 10 and EP-038 did (ADR-018).
- **Older apps** read a version 3 refund as newer: left out of reports and counted as incomplete (EP-049); `INCOME_RETURN` still counts in balances (ADR-018).

## 3. Core

- **Domain:** `debt.returnCharge` checks each part against what its payment paid of the charge less that payment's active returns (R12), the whole against what was paid of the charge less active returns, the date (R13), the wallet's currency and state (R8), and posts one `INCOME_RETURN` entry (−amount) with no other record (R14). `refund.void` reverses it (R9). The server replays it with the shared domain code (`sync-push` needs no change of its own); the command carries, per part, what the payment paid of the charge and what had been returned, as the device saw them, so a different server state goes to review (ADR-007, EP-022).
- **Guards (R10, generalized, P2):** voiding a payment, correcting, waiving or voiding the charge, or voiding the debt is refused while it would leave an active return above what its payment paid of the charge.
- **Reports:** one function, `incomeReturnLines`, gives each part with its date, currency and the category of its payment's charge income. Every income figure subtracts these lines: `dashboard` (Home), `statistics` (S10 totals, ranking, trend, averages), history day totals (S03), `operatingSavings` (ADR-024) and the cash-flow classes (`INCOME_RETURN` is operating). `refundLines` and `refundCountsInReports` leave income returns out, so no expense refund, budget, member budget, event or family figure changes (ADR-049, Kept apart).
- **Conflict review:** "Use my version" is not offered for a return, as for the other debt commands (EP-038, Batch 10).
- **CSV and Excel:** one `income_return` row per return with `debt_id` and its parts (P8); import skips it by line with the reason (Batch 10 D7).

## 4. Decisions for the owner

- **P1. Which payment paid which charge.** Today charges are paid oldest first from the sum of the payments' charge parts (A1); no payment is tied to a charge. Recommended: payments fill the charges in payment-date order (then recording time, then id), derived on read and never stored, so each payment's share of each charge is exact. This is what "what its payment paid of the charge" in R5 and R12 means.
- **P2. Protecting returns (extends R10).** Recommended: besides voiding the payment itself, any change that would leave an active return above what its payment paid of the charge (voiding another payment that shifts P1's order, lowering, waiving or voiding the charge, voiding the debt) is refused until the return is voided, with a message naming it. Without it, a return could end up covering money no payment paid.
- **P3. Several payments (R5).** Recommended: with one payment the form shows no parts. With several, it lists them newest first with "Can return x", and Save waits until the parts add up to the amount; nothing is filled or rescaled by itself.
- **P4. Drill-down.** Recommended: the Income figure on Home and S10 opens S03 with income and returns, so the list reconciles with net income, as expense figures do with refunds (EP-063 PR B). S19 gains a "Returned income" type.
- **P5. Where Returned shows.** Recommended: only when a return falls in the period and currency shown; otherwise every screen looks as today.
- **P6. Negative net income.** As ADR-049: shown as it is, never clamped; the savings rate is not shown when net income is zero or below (as today with zero income).
- **P7. Reminders and recurring.** Returns are never scheduled, templated or made recurring; S05 offers no Make recurring or Duplicate on them.
- **P8. Export shape.** Recommended: one row per return, its parts in a `return_parts` column (`payment id:amount;…`), as a split keeps its lines in one row (EP-048 D7).

## 5. Tests

- **Domain:** R1 to R14 one by one, each checking the ledger entry, gross, returned and net income, the wallet balance, what is owed and the charge's paid amount; P1 order (dates, same date, a later-entered earlier payment); P2 guards; a property test that gross − returned = net income on every report for random payments, returns and voids; expense, refund, budget, member budget and event figures unchanged with returns present.
- **Reconciliation:** the same period's gross, returned and net income equal on Home, S03 day totals, S10 and operating savings, and in CSV and Excel.
- **Application:** the use case (happy path, validation, retry replays, a reused key refused, two concurrent submissions post once), the form layer and its review, S15 and detail loaders, CSV and Excel export and import skipping, backup round trip and refusal by an older app.
- **Adapters:** SQLite and IndexedDB conformance with an `INCOME_RETURN` entry.
- **Cloud (local stack):** a return syncs and replays; two offline returns on two devices that together exceed the payment: one accepted, the other to review, balances and reports counting the accepted one only; a retry posts nothing more.
- **Screens:** web specs in Chromium, Firefox and WebKit and Maestro flows on Android, English and Arabic: return a charge, review, confirm, the income lines, void, a refused excess, several payments with parts; record-identity cases (ADR-047); axe, 200% text and font scale 1.3; screenshots for the look gate.
- **Batch 11 close:** this is the last Batch 11 PR, so the full web E2E run in three browsers and the full Maestro suite run once here, with one hands-on test by the owner (risk-based testing, 2026-12-11).

## 6. Commands

`pnpm format:check`; `pnpm turbo run typecheck lint test`; `supabase start` and the sync tests on the local stack (restart the edge runtime); `pnpm --filter @expense-planner/web build` and the affected, then all, Playwright specs; `pnpm run android:release` and the affected, then all, Maestro flows; `node scripts/build-catalog.mjs` (counts only).

## 7. Risks

- **Every income figure changes shape.** One line function feeds all of them, and the reconciliation tests compare every screen for the same period.
- **Income returns counted as expense refunds.** They share the refunds table; `refundLines` and `refundCountsInReports` filter them out, and a test runs every expense, budget, event and family figure with returns present.
- **P1 order shifts after an edit.** P2's guards refuse any change that would strand a return.
- **Size.** Core, reports and screens in one PR, as decided (D13); committed in steps so each can be reviewed alone.

## 8. Also in this PR

BACKLOG.md ticks EP-040, EP-041 and EP-058 as Done (merged in PR #108 and PR #109) and records EP-113; DECISIONS.md takes the approval and the implementation notes; catalog counts only.
