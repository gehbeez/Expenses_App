# Screen inventory and requirements traceability

Date: 2026-11-05. S01 to S20 come from the blueprint and do not change. S21 onward are reserved for dashboards and are added to [navigation.ts](../../packages/ui/src/navigation.ts) only when each screen ships. "iOS not tested" applies to every delivered screen.

The full specification of every screen is in [docs/design/SCREEN-INVENTORY.md](../design/SCREEN-INVENTORY.md). This file keeps the requirements traceability.

## Existing screens

| Screen | Title | Backlog | Status |
|---|---|---|---|
| S01 | Welcome | EP-008 | Delivered; Premium Fintech layout (Batch 2, PR #67) |
| S02 | Home (Main Financial dashboard) | EP-012; EP-050, EP-051; EP-089 | Delivered; on the widget framework with Balances, Savings and Budgets this month in Batch 3 (PR #43); Premium Fintech layout (Phase 2C, PR #64) |
| S03 | Transactions | EP-011, EP-091, EP-048 | Delivered; Premium Fintech layout (Phase 2E, Batch 1, PR #66); split rows and the matching part under a category filter (EP-048) |
| S04 | New transaction | EP-010, EP-015, EP-090, EP-094, EP-097, EP-048 | Delivered; Premium Fintech layout (Phase 2D, PR #65); bill photos (EP-094); opened by the Android app shortcuts and Quick add widget (EP-097); split across categories (EP-048) |
| S05 | Transaction details | EP-010, EP-094, EP-048 | Delivered; Premium Fintech layout (Batch 2, PR #67); photos and viewer (EP-094); split lines (EP-048) |
| S06 | Wallets | EP-009 | Delivered; Premium Fintech layout (Batch 1, PR #66) |
| S07 | Wallet | EP-009 | Delivered; Premium Fintech layout (Batch 1, PR #66) |
| S08 | Budgets (Budget dashboard) | EP-013; EP-055 | Delivered; moves to the framework in R2; Premium Fintech layout (Batch 1, PR #66) |
| S09 | Edit budget | EP-013 | Delivered; Premium Fintech layout (Batch 1, PR #66) |
| S10 | Statistics (Income & Expense dashboard) | EP-014; EP-054 | Delivered; moves to the framework in R2; Premium Fintech layout (Batch 1, PR #66) |
| S11 | Categories | EP-015 | Delivered; Premium Fintech layout (Batch 2, PR #67) |
| S12 | Templates | EP-015 | Delivered; Premium Fintech layout (Batch 2, PR #67) |
| S13 | Edit template | EP-015 | Delivered; Premium Fintech layout (Batch 2, PR #67) |
| S14 | People | EP-016 | Built; Premium Fintech layout (Batch 2, PR #67) |
| S15 | Debts | EP-016, EP-033 | Built; Premium Fintech layout (Batch 2, PR #67); due-date reminder (EP-033, PR #74) |
| S16 | Settings | EP-024, EP-030, EP-031, EP-029, EP-033, EP-066, EP-096 | Done (PR #44; app lock PR #58); Premium Fintech layout (Batch 2, PR #67); Reminders sub-page (EP-033, PR #74); Export Excel (EP-066, PR #75); Hijri dates (EP-096, draft PR #76) |
| S17 | Cloud and sync | EP-020, EP-021, EP-022 | Built (PR #48, PR #50); changes to review (PR #53); Premium Fintech layout (Batch 2, PR #67) |
| S18 | Receipts | EP-017, EP-045 | Built (EP-017, PR #116); merchant and product pickers (EP-045, Batch 12 PR A, open PR) |
| S19 | Search and filters | EP-011 | Delivered |
| S21 | Debt & Installment dashboard | EP-057 | Built (EP-057, PR #113): web and Android, under More, from S15 and Home |
| S20 | Recurring transactions | EP-018, EP-032, EP-033 | Done (PR #41); Premium Fintech layout (Batch 2, PR #67); reminders, Calendar tab and pause until a date (EP-033, PR #74) |
| S28 | Savings goals | EP-095 | Built (PR #69); S21 to S27 stay reserved for dashboards |
| S29 | Events | EP-039 | Built (EP-039, PR #88) |
| S30 | Tags | EP-039 | Built (EP-039, PR #88) |
| S31 | Merchants | EP-045 | Built (Batch 12 PR A, PR #118) |
| S32 | Products | EP-045 | Built (Batch 12 PR A, PR #118) |
| S33 | Assets | EP-042 | Built, part 1 (Batch 12 PR B, PR #120) |
| S34 | Investments | EP-043 | Built (Batch 13 PR D, PR #127); S24 stays the Investment dashboard (EP-060) |

## Admin portal screens (EP-023)

`apps/admin`, a separate web app for the people who run the service; outside the S-numbering, which is the consumer app's. None shows financial data (ADR-008).

| Screen | Name | Backlog | Status |
|---|---|---|---|
| A01 | Admin sign-in (email code, then authenticator) | EP-023 | Built (EP-023 PR B, open PR) |
| A02 | Account lookup, suspend and restore | EP-023 | Built (EP-023 PR B, open PR) |
| A03 | Sync health | EP-023 | Built (EP-023 PR B, open PR) |
| A04 | Configuration (minimum data format) | EP-023 | Built (EP-023 PR B, open PR) |
| A05 | Audit log | EP-023 | Built (EP-023 PR B, open PR) |

## Reserved dashboard screens

| Screen | Dashboard | Backlog | Needs |
|---|---|---|---|
| S22 | Family Spending | EP-058 | EP-040 |
| S23 | Assets | EP-059 | EP-042 |
| S24 | Investment | EP-060 | EP-043 |
| S25 | Events & Trips | EP-061 | EP-039 |
| S26 | Merchant and Product Price Analytics | EP-062 | EP-045 |
| S27 | Net Worth | EP-044 | EP-016, EP-042, EP-043 |

EP-053 adds its preferences screen under the next free id, if it is confirmed for R1.

## Navigation

The dashboard list and its place in the bottom bar and sidebar are decided in the EP-050 plan. Until a second dashboard ships, navigation does not change. When a screen ships, add its id to `SCREEN_IDS`, its English and Arabic titles to the message catalog, and its route to `APP_ROUTES` on web, and update this file.

## Traceability

| Requirement | Screens | Backlog | Tests |
|---|---|---|---|
| Income, expense and transfer ledger rules | S02, S03, S05, S07 | EP-049 | AT-01, AT-02, INV-D1 to INV-D4, INV-D13, INV-D14 |
| Operating savings and separate capital figures | S02, S10 | EP-049, EP-051 | INV-D3, INV-D5 |
| Available cash and total holdings | S02, S06 | EP-051 | INV-D18 |
| Budget utilization | S02, S08 | EP-051, EP-055 | AT-05, INV-D12 |
| Shared filters and drill-down | S02, S03, S10, S19 | EP-050, EP-052 | INV-D12 |
| Incomplete-report warning | S02, S08, S10 | EP-049 | INV-D17 |
| Conflicts in figures | All dashboards | EP-022 | AT-03 |
| Debt, interest and financed purchases | S15, S21 | EP-016, EP-038, EP-057 | AT-08, INV-D9, INV-D15 |
| Upcoming amounts never actual | S02, S20 | EP-032, EP-056 | INV-D11 |
| Attribution and allocations | S18, S22, S25 | EP-039, EP-040, EP-048 | INV-D6 to INV-D8 |
| Net worth, assets and holdings | S23, S24, S27 | EP-042 to EP-044 | INV-D10, INV-D16, AT-07 |
| Offline, Arabic and English, accessibility | All dashboards | EP-050, EP-025 | Playwright, Maestro, axe |
