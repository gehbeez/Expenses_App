# EP-057 plan: Debt & Installment dashboard (S21)

Status: approved 2026-12-14 with D1 to D9 and safeguards 1 to 12 (DECISIONS.md, "EP-057 plan"). Built in one PR; implementation notes in DECISIONS.md.

Backlog: EP-057 (P1, R2). Feature F-15.07, with F-08.06. Dependencies EP-050, EP-016 and EP-038 are Done; later items it reads from (EP-104, EP-105, EP-113) are Done too.

## 1. What the requirements say

- **ADR-021, "Dashboards keep three figures apart":** Expenses (recognized operating costs: financed purchases at purchase, charges, and interest when paid), Cash payments (money leaving wallets: down payments and repayments), and Outstanding obligations (still owed). The three are never added together.
- **F-15.07:** the three figures are shown as separate figures and satisfy the ADR-021 invariants. The dashboard is read only. It is entered from the dashboard list and from S15.
- **Invariants:**
  - INV-D9: for a financed purchase, expenses recognized equal cash paid plus principal outstanding.
  - INV-D11: upcoming amounts never count as actual.
  - INV-D15: principal is never an expense, and interest is never principal.
- **Dashboard architecture:** the dashboard is built on the EP-050 framework (widget registry, KPI cards, drill-down), shows each currency on its own, and never shows a widget that has no data.

## 2. What already exists, and is reused

| Need | Existing code |
|---|---|
| Outstanding per currency and direction | `debtTotals` (domain), used by S15 and the Home Debts widget |
| Each debt's outstanding, status and counterparty | `debtSummariesOf` (application) |
| Financing breakdown (price, down payment, charges, rebates, forgiveness, write-offs) | `DebtDetail.financing` (S15) |
| Schedule as of today, and overdue installments | `schedulesByDebt` and the schedule derivation (EP-038 PR B) |
| Upcoming installments and debt due dates | `commitmentsOf` (Home "Coming up", EP-056) |
| Charges on money lent, paid and returned | `LentChargeState`, `chargeReturns` (ADR-048, ADR-049) |
| Cash-flow class `capitalDebt` | `cashFlowClassOf` (EP-049) |
| KPI cards, balance lines, segmented period control, donut and bars | the EP-050 framework and the Phase 2 components |

The dashboard adds one read model and changes no data. It adds no table, migration, backup format, sync table, ledger command or new dependency.

## 3. Proposed content of S21

The figures follow a period (this month by default) and a currency. The **Owed by me** and **Owed to me** sections are separate, so payables and receivables are never mixed.

1. **Outstanding now** (as of today, not in the period): what I owe and what I am owed. Each shows its open debt count and an "Overdue" line when any installment or due date has passed.
2. **In this period**, three cards that are never summed (ADR-021):
   - **Expenses from debts:**
     - financed purchases (`financedByDebtId`);
     - charges added or paid now (`debtCharge`);
     - interest paid (interest transactions with `settlementId`);
     - less refunds of them (ADR-048).
   - **Cash paid:**
     - down payments;
     - repayments of principal (`DEBT_REPAYMENT_OUT`);
     - interest and charges paid in cash.

     Each part is shown on its own line.
   - **Money lent and received** (only when money lent exists):
     - lent (`DEBT_LEND`);
     - received back (`DEBT_REPAYMENT_IN`);
     - charge income received, less returned (ADR-048, ADR-049).
   - Borrowed in cash (`DEBT_BORROW`) shows as its own line under Cash. It is never income.
3. **Coming up** (next 30 days):
   - installments and due dates;
   - overdue items first;
   - the principal due, with expected interest labelled as a forecast (INV-D11).
4. **Debts:** one row per open debt with:
   - counterparty;
   - a paid-versus-owed progress bar;
   - next due date;
   - status.

   Each row opens S15 detail. "Closed debts" opens S15 filtered to closed.
5. **Where the money went** (only when there are any): expenses from debts split by kind (purchase, charges, interest), in a small bar or donut chart with a text equivalent.

## 4. Decisions for the owner

- **D1, placement.** S21 sits under More, right after Debts (S15). S15 gets an "Overview" link at the top, and the Home Debts widget links to S21. S21 has no tab of its own.
- **D2, period.** The period is a segmented control: this month, last month, this year, all time. Default this month. "Outstanding now" and "Coming up" always read as of today, and the screen labels them that way.
- **D3, currency.** S21 has a currency choice, like S22, and shows only when debts exist in more than one currency. Currencies are never combined, and there is no rate estimate here.
- **D4, figures and drill-down.**
  - The **Expenses from debts** figure opens S03 with a new S19 facet, "Debt-related", which lists financed purchases, debt charges and debt interest. The list then adds up to the figure exactly, as `walletCash` does for S07 (PR #109). The facet lives in the address only, like every filter.
  - **Cash paid** and **Money lent and received** include movements, which S03 does not list, so those figures have no drill-down. Each debt row opens S15 instead, where every payment is listed.

  This is the one filter change, and it changes no data.
- **D5, money lent.** Receivables are a section of their own, shown only when money lent exists. Charge income appears there, net of returns. It is never added to the expenses card.
- **D6, written-off and forgiven debts.** These lower "Outstanding now" from their date. They post no expense and no income, so they appear in no period figure. A "Written off or forgiven in this period" line, labelled as not cash, shows only when one exists.
- **D7, invariant checks.** The INV-D9 and INV-D15 checks run in domain and application tests over worked examples, after purchases, payments, corrections, rebates, refunds off the debt, write-offs and reopening. They are not shown on screen. A mismatch would be a defect, not a message to the user.
- **D8, no preferences.** S21 has no widget preferences (EP-053 covers Home only). Its widgets hide when they have no data.
- **D9, one PR.** The PR holds the read model in `packages/application`, a pure metrics function in `packages/domain`, the S19 facet, and S21 on web and Android, committed in steps.

## 5. Affected modules

- `packages/domain`: a pure `debtPeriodFigures` function, which classifies entries and transactions into the three figures per currency and direction, with tests.
- `packages/contracts`: the S19 facet `debtRelated: boolean`, with history filter schema and parsing.
- `packages/application`:
  - `debtDashboard` (new): loads debts, settlements, schedules, transactions, refunds and entries in one read;
  - history filter support for the facet;
  - tests.
- `packages/ui`:
  - S21 in the navigation model and More items;
  - an icon;
  - English and Arabic messages.
- `apps/web`: `/more/debts/overview/` route, screen, S19 chip and S15 link.
- `apps/mobile`: route, screen, S19 chip and S15 link.
- Docs:
  - screen inventories (S21 built);
  - the backlog;
  - catalog counts only (F-15.07 and F-08.06 status at merge);
  - DECISIONS implementation notes.

## 6. Risks

- **Double counting.** A payment with interest is one action with two parts: the principal movement and the interest expense. Interest counts as an expense and as cash paid, but its principal is never an expense. Tests check each part lands in exactly one line of each card.
- **Refunds and returns.** Financed-purchase refunds off the debt (ADR-048) lower expenses without any cash, and charge returns (ADR-049) lower charge income. The worked examples cover both.
- **Older data.** A record from a newer app version is treated like any other report: the EP-049 incomplete-report notice shows on S21 too.
- **Performance.** One read over debts and their records. The benchmark at 50,000 entries runs S21's load once, on Node, against the EP-037 dashboard target (2 s p95).

## 7. Tests (risk-based, as approved 2026-12-11)

- **Domain:**
  - worked examples for a financed purchase, a loan with interest and a lent debt with charges and a return;
  - INV-D9 after each step;
  - each period figure reconciles with the ledger.
- **Application:**
  - `debtDashboard` per currency and direction;
  - period boundaries and overdue items;
  - voided payments restore the figures;
  - the Debt-related facet matches the Expenses figure.
- **Web:**
  - new `debtDashboard.spec.ts` in English and Arabic, with axe;
  - drill-down reconciliation;
  - 200% text at 320 px;
  - Chromium, with targeted Firefox and WebKit runs;
  - affected specs (debts, installments, history, dashboard).
- **Android:**
  - new Maestro flow `ep057-debt-dashboard.yaml`;
  - affected debt flows;
  - large-text check.
- Screenshots: English and Arabic, light and dark, phone and desktop.
- **Not run:** the full suites. They are not batch end.

## 8. Commands

`pnpm turbo run typecheck lint test`, `pnpm format:check`, `node scripts/build-catalog.mjs --check`, `pnpm --filter web build` then `pnpm --filter web exec playwright test <affected specs> --project=<browser>`, `pnpm run android:release`, then `maestro test apps/mobile/e2e/ep057-debt-dashboard.yaml` and the affected flows.
