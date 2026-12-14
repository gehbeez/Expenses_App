# EP-116 plan: return any income

- Status: approved by the owner on 2026-12-14, with P1 to P8 as recommended and safeguards 1 to 9; revision 2 (below) records what the safeguards changed. ADR-050 accepted the same day.
- Rules: ADR-050 (accepted 2026-12-14), which widens ADR-049 from a paid charge on money lent to any income transaction. ADR-049 and its scenarios R1 to R14 stand for charge returns.
- Branch: `ep-116-income-returns`, from `main` after EP-113 (PR #111, 8d74303). One PR, committed in steps, opened as a draft.

## 0. What EP-113 already gives

EP-113 built the hard part once: the `INCOME_RETURN` entry, gross income, returned and net income on every income figure (Home, S03 day totals, S10, operating savings, cash-flow classes), the S19 "Returned income" type, the income drill-down, negative net income, the return detail with Delete, CSV and Excel `income_return` rows, and the conflict-review rules. Every report reads income returns through one function, `incomeReturnLinesOf` (`packages/application/src/refunds.ts`), which gives each return's lines with their category. EP-116 adds a second kind of return to that function and a way to enter it; no report changes shape.

## 1. What the user sees

- **S05 of an income transaction** gains **Return** (beside Edit and Delete), as an expense has Refund. Not on the charge income of a payment on money lent: its S05 links to the debt, where S15's Return already is (ADR-049).
- **The Return form** (the refund form's income variant): amount, wallet (any active wallet, the income's by default), date (from the income's date to today), note, and what can still be returned. In a wallet of another currency it takes both amounts, as the refund form does. **Review** shows the effect first (cash leaves the wallet; income for the return's month goes down; the category it counts in, or the split lines and their shares), then **Confirm return** posts one command (P3).
- **S05 of the income** lists its returns (amount, date, wallet), each opening its detail; a voided one stays, marked voided. "Returned x of y" sits under the amount.
- **Return detail**: the EP-113 return detail, with a link to the income instead of the debt; Delete (void, confirmed), no Edit.
- **S03, S07, Home, S10, savings**: as EP-113. A return row reads "Income returned · category".

## 2. Data

| Change | Where | Migration |
|---|---|---|
| A return of income: refund with `returnsIncome: true`, `originalTransactionId` set, no `againstDebtId`, `chargeId` or `parts`, `categoryId` null | `RefundSchema` refine, refund schema version 4 | None: refunds keep their fields in the JSON data column (SQLite, IndexedDB, cloud) |
| Command `income.return` | `packages/contracts` ledger commands, `packages/domain` ledger | None |
| Entry `INCOME_RETURN` | already exists (entry schema version 4, EP-113) | None |

- **Why version 4 (P1):** an EP-113 app reads any refund at version 3 or below as one it knows; its refine requires a debt, charge and parts on a return, so a return of income at version 3 would fail its check on pull and stop that record's sync. At version 4 it is read as newer: kept, left out of reports, counted as incomplete (ADR-018, EP-049).
- **Backups:** no format change; the header's refund schema version (4) makes an older app refuse a file holding one.

## 3. Core

- **Domain:** `income.return` checks the original is a posted income transaction, not a charge income on money lent (P2); the amount applied to the income ≤ its amount less active returns, in the income's currency; the date (income's local date ≤ date ≤ today); the wallet (active; another currency needs both amounts, no rate inferred). It posts one `INCOME_RETURN` entry and nothing else. `refund.void` reverses it, as for every refund.
- **Guards on the income (ADR-050, Protecting the income):** `transaction.void`, `transaction.revise` (amount below returned, date after the earliest active return) and the currency rule refuse while active returns would be stranded, with a message naming them. Category, note, tags, event, person and split edits stay allowed.
- **Reports:** `incomeReturnLinesOf` also gives the lines of returns of income: the income's category, or its split lines spread by largest remainder in line order (EP-048 D3), in the return's month, in the income's currency (applied amount). Tag and event filters include a return when its income matches (P5). `refundLines` and `refundCountsInReports` already leave every income return out of expense figures.
- **Sync:** `sync-push` replays the command with the shared domain code; two devices' returns that together exceed the income: the later one to review. No server change of its own is expected; a cloud test proves it.
- **Conflict review:** "Use my version" not offered for a return, as for EP-113.
- **CSV and Excel:** `income_return` rows gain the income's id in `original_id` (the column linked refunds already use); import skips them by line with the reason (P6).

## 4. Decisions for the owner

- **P1. Schema version 4** for a return of income, so apps with EP-113 only treat it as newer rather than failing on it (section 2). Recommended.
- **P2. Charge income stays with S15.** The charge income of a payment on money lent is returned only through ADR-049 (S15), so the charge shows what was returned and the parts per payment stay right. Its S05 shows no Return. Debt interest received is ordinary income here. Recommended.
- **P3. Review before posting**, as the Return of a purchase (Batch 10 D2) and the charge return (EP-113). Recommended.
- **P4. Wallet and currency.** Any active wallet; another currency takes both amounts, as an expense refund does (ADR-025). Alternative: the income's currency only, as ADR-049 does for charges. Recommended: as expense refunds, so the two forms behave alike.
- **P5. Tags and events.** A return follows its income's tags and event under a filter, as an expense refund follows its original (ADR-045). Charge returns, which have no income transaction of their own with tags, keep being left out under those filters (EP-113). Recommended.
- **P6. Import.** Returns of income are skipped on CSV and Excel import with their reason, as charge returns are. Alternative: import them linked to their income when the income is in the file. Recommended: skip for now; the backup is the full copy.
- **P7. Never scheduled.** Returns are never templated, duplicated or made recurring (as EP-113 P7).
- **P8. Balance-excluded income.** A return copies its income's "exclude from balance" and "in reports" flags (ADR-025's rule for refunds), so returning income that never reached a balance does not lower one. The review states it. Recommended.

## 5. Tests

- **Domain:** happy path, full and partial, several returns; the cap (equal allowed, one minor unit over refused); dates (income's day allowed, before refused, future refused); another currency with both amounts; split income spread by largest remainder; balance-excluded income (P8); every guard on the income (void, amount below returned, date after a return, currency) refused and allowed again after the return is voided; a charge income refused (P2); voiding a return restores gross, returned and net income; expense, refund, budget, member budget and event figures unchanged with returns present.
- **Reconciliation:** gross − returned = net income on Home, S03 day totals, S10, operating savings, CSV and Excel, with charge returns and income returns together in one period.
- **Application:** use case (retry replays, reused key refused, double submission posts once), form layer and review, S05 loader with returns, export rows and import skipping, backup round trip, an older app's view of a version 4 refund (left out, counted as incomplete, balance right).
- **Adapters:** SQLite and IndexedDB conformance with a return of income.
- **Cloud (local stack):** a return syncs and replays; two offline returns that together exceed the income: one accepted, the other to review; voiding the income on the second device while a return exists goes to review.
- **Screens:** web specs in Chromium, Firefox and WebKit, and Maestro on Android, English and Arabic: return part of an income, review, confirm, the income lines on Home, void; a refused excess; a split income; record-identity cases (ADR-047); axe; 200% text and font scale 1.3; screenshots for the look gate.
- **Scope of runs (risk-based testing, 2026-12-11):** targeted tests while building; before merge the fixed set (`turbo` typecheck, lint, test; format; cloud tests on the local stack) plus the new and affected web specs in three browsers and the affected Maestro flows. The full suites ran at the end of Batch 11 (EP-113); they run again here only if the owner asks.

## 6. Commands

`pnpm format:check`; `pnpm turbo run typecheck lint test`; `supabase start` and the sync tests on the local stack (restart the edge runtime); `pnpm --filter @expense-planner/web build` and the affected Playwright specs; `pnpm run android:release` and the affected Maestro flows; `node scripts/build-catalog.mjs` (counts only, no PDF, no review page).

## 7. Risks

- **An EP-113 app meeting a return of income.** Handled by P1; a test pulls one into an app reading only version 3.
- **Income edits stranding a return.** The guards refuse them; a property test voids and revises incomes at random with returns present and checks no return exceeds its income.
- **Charge income returned twice** (once through S15, once as plain income). P2 refuses it in the domain, and the server replays the same rule.
- **Figures drifting between screens.** One line function feeds them all, as in EP-113; the reconciliation tests compare every screen.

## 8. Also in this PR

BACKLOG.md marks EP-113 Done (PR #111 merged 2026-12-14, 8d74303) and records EP-116; DECISIONS.md takes the approval and the implementation notes; AGENTS.md and BACKLOG.md list ADR-050 once accepted; catalog counts only.

## 9. Revision 2: the owner's safeguards (2026-12-14)

The approval came with nine safeguards. What they changed in this plan:
- **Split income (safeguard 3).** Section 2 worked a split income's return out on read, in proportion. Now the return stores its lines (`returnLines`), typed by the user or spread in proportion by default, and the ledger checks after every command that each split income's returns still fit its lines: a line edit that would leave a return naming a missing category, or more returned of a category than it holds, is refused, as is making a single-category income with returns split.
- **Protection (safeguard 6).** The income's flags (exclude from balance, in reports) cannot change while returns are active, as for an expense with refunds; currency changes stay refused.
- **Older apps (safeguard 7).** An app that cannot store a pulled financial record now counts its date in EP-049's incomplete-report count while it is held, and drops the count when an update stores it. Before, only unknown entry types counted.
- **Tags and events (P5).** S10 keeps a return of income under a tag or event filter when its income carries it; charge returns stay out, as in EP-113.
- **Tests (safeguard 8).** Targeted runs only: domain, application and cloud sync tests; the new web spec and the affected specs in Chromium; the return, refund and history specs in Firefox and WebKit; the new Android flow with the EP-113 flow. No full suite.

