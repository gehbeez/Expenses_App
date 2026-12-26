# Expense Planner — Master Feature Catalog & Product Requirements

<!-- meta: version=1.9; updated=2026-12-04; baseline=v1.0, approved by the product owner on 2026-11-05 -->

**Status: approved as the initial requirements baseline, version 1.0, on 2026-11-05.** Baseline approval does not mark anything as built and does not accept unresolved designs: each feature keeps its real implementation status, and open items stay listed below. See Baseline and Change Control.

<!-- generated:header -->

| Report | Value |
|---|---|
| Catalog version | 1.9 |
| Last updated | 2026-12-04 |
| Source Git commit | `88dad3b` on `main` |
| Requirements baseline | v1.0, approved by the product owner on 2026-11-05 |
| Documented features | 188 |
| Implemented | 171 |
| Partially implemented | 7 |
| Planned | 5 |
| Proposed | 2 |
| Open decisions | 28 |

<!-- /generated:header -->

This Markdown file is the source of truth. The HTML and PDF versions, and the header, summary, matrix, progress and traceability sections here, are generated from it by `node scripts/build-catalog.mjs --pdf`.

## Executive Summary

Updated 2026-12-24. The Android and web apps are built and merged for both releases' planned scope: the ledger, wallets, transactions, refunds, budgets, reports and dashboards, recurring entries, debts and installments, assets and investments, receipts, people and family, export, encrypted backups, cloud sync on the local stack, the redesign and both languages. Each batch ran its full web and Android suites, and the owner's hands-on tests are recorded through Batch 16. What remains before the first release is outside the code or on devices: the screen-reader passes and a real phone run (EP-025), the legal review, cloud project, Play account and hosting (EP-110), then the admin portal (EP-023) and release readiness (EP-026). iOS has never been run (EP-086). AI features wait for the legal review and a provider decision.

<!-- generated:summary -->

| Measure | Count |
|---|---:|
| Total features documented | 188 |
| Implemented, merged into `main` | 171 |
| Partially implemented | 7 |
| of which built only on a local branch | 0 |
| Approved but not implemented | 6 |
| Proposed (rules await ADR acceptance) | 2 |
| Pending decision, not implemented | 3 |
| of which missing requirements (no rule or backlog item) | 2 |
| R1 features | 100 |
| R2 features | 86 |
| Future features | 2 |

The rows Implemented, Partial, Approved but not implemented, Proposed and Pending decision add up to the total. A feature counts in one of these only.

| Module | Features | Implemented | Partial | Designed | Planned | Proposed | Missing |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1. Core Financial Management | 22 | 22 | 0 | 0 | 0 | 0 | 0 |
| 2. Categories and Budgets | 9 | 9 | 0 | 0 | 0 | 0 | 0 |
| 3. Transaction Templates | 6 | 6 | 0 | 0 | 0 | 0 | 0 |
| 4. Recurring Transactions | 11 | 11 | 0 | 0 | 0 | 0 | 0 |
| 5. Banking and Cards | 6 | 6 | 0 | 0 | 0 | 0 | 0 |
| 6. Family and People | 7 | 7 | 0 | 0 | 0 | 0 | 0 |
| 7. Assets | 10 | 10 | 0 | 0 | 0 | 0 | 0 |
| 8. Loans, Debts and Installments | 9 | 9 | 0 | 0 | 0 | 0 | 0 |
| 9. Investments | 7 | 7 | 0 | 0 | 0 | 0 | 0 |
| 10. Events and Trips | 5 | 5 | 0 | 0 | 0 | 0 | 0 |
| 11. Tags and Merchants | 5 | 5 | 0 | 0 | 0 | 0 | 0 |
| 12. Receipts and Attachments | 7 | 6 | 1 | 0 | 0 | 0 | 0 |
| 13. AI Features | 7 | 0 | 0 | 1 | 3 | 3 | 0 |
| 14. Product and Price Intelligence | 5 | 5 | 0 | 0 | 0 | 0 | 0 |
| 15. Dashboards and Analytics | 19 | 19 | 0 | 0 | 0 | 0 | 0 |
| 16. Offline, Synchronization and Security | 22 | 19 | 2 | 0 | 1 | 0 | 0 |
| 17. Settings and User Experience | 13 | 11 | 2 | 0 | 0 | 0 | 0 |
| 18. Other Proposals | 3 | 1 | 0 | 0 | 0 | 0 | 2 |
| 19. Design System and User Experience | 15 | 13 | 2 | 0 | 0 | 0 | 0 |

<!-- /generated:summary -->

**Where the code is, as of 2026-11-16:** `main` includes PR #38, EP-037 Done: indexed lookups, daily wallet totals and scoped saves. `main` also includes PR #39, EP-018 PR A: recurring rules, versions and occurrences, with no screens. `main` also includes PR #41 (Batch 1): S20 on web and Android, the Upcoming view and "Make recurring"; EP-018 and EP-032 Done. `main` also includes PR #42 (Batch 2): EP-070 to EP-072, R1 parts, Done. `main` also includes PR #43 (Batch 3, 2026-11-08): EP-049 to EP-052 Done, the dashboard foundation; EP-053 evaluated and not built. `main` also includes PR #44 (Batch 4, 2026-11-08): EP-030, EP-024 and EP-031 Done: exchange rates, S16 Settings and the web PWA. `main` also includes PR #45 (2026-11-08): EP-027 Done, CSV export and import. `main` also includes PR #46 (2026-11-08): EP-028 Done, encrypted backup and restore. `main` also includes PR #47 (2026-11-10): EP-019 Done, the first cloud schema with RLS, tested on the local Supabase stack only. `main` also includes PR #48 (2026-11-13): EP-020 Done, opt-in sign-in and linking on S17 and S01, local stack only. `main` also includes PR #49 and PR #50 (2026-11-14): EP-021 Done, cloud sync. `main` also includes PR #52 and PR #53 (2026-11-15): EP-022 Done, conflict review and resolution, and EP-084 Done, refund annotate (ADR-039 proposed); local stack only. `main` also includes PR #57 (2026-11-15): EP-016 Done, S14 People and S15 Debts on web and Android (Batch 6 PR A). `main` also includes PR #58 (2026-11-16): EP-029 Done, app lock on web and Android (Batch 6 PR B). `main` also includes PR #60 (2026-11-16): EP-088 Done, the Premium Fintech foundation (navy and gold, Readex Pro, Lucide, shared components).

## How to Read This Catalog

**Implementation status**

| Status | Meaning |
|---|---|
| Implemented | Code and tests are merged into `main`. It may not have been re-tested on every platform for this catalog. iOS has never been tested. |
| Partial | Part of it is merged into `main`. When the code is not on `main` yet, the status says where: "Partial (local branch)" or "Partial (open PR #23)". Those also count as in progress. |
| Designed | Rules are in an accepted ADR or an approved plan. No code on `main`. |
| Planned | A backlog item exists, without detailed rules. No code. |
| Proposed | Rules are drafted in a proposed ADR. No code. |
| Missing | Asked for, but with no rule and no backlog item. |

**Approval status**

| Status | Meaning |
|---|---|
| Accepted | The owner approved the feature's scope: an accepted ADR, the backlog, or an explicit decision. If its rules are in a proposed ADR, those rules stay proposed until that ADR is accepted. |
| Proposed | The owner approved the scope, but the rules are in a proposed ADR that still needs acceptance. |
| Pending Decision | The owner still has to decide whether or how it applies. |

**Priority and release.** P0 to P2 and R1 and R2 come from `BACKLOG.md`. P3 and Future are used only for requests with no backlog item. A feature with work left in another release is listed under the release of its remaining work. One feature ranks below its backlog item, because the owner deferred it: F-19.02, the optional manual theme choice.

**Header counts.** "Planned" counts features with the status Designed or Planned.

**Field added.** Each entry also has a **Covers** field that lists the requested items merged into it, so every item you listed can be found by search.

## Consolidated Feature Matrix

<!-- generated:matrix -->

### Matrix: 1. Core Financial Management

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-01.01 | 1 | Wallet management | Implemented | Accepted | P0 | R1 | ADR-001, ADR-002 | EP-007, EP-009, EP-077 | None |
| F-01.02 | 1 | Cash and bank wallets | Implemented | Accepted | P0 | R1 | ADR-002, ADR-024 | EP-009 | F-01.01 |
| F-01.03 | 1 | Credit wallets | Implemented | Accepted | P0 | R1 | ADR-021, ADR-024, ADR-026 | EP-009, EP-064 | F-01.01 |
| F-01.04 | 1 | Other wallets and wallet classification | Implemented | Accepted | P1 | R1 | ADR-018, ADR-024, ADR-026 | EP-009, EP-051, EP-043 | F-01.01 |
| F-01.05 | 1 | Opening balance and balance adjustment | Implemented | Accepted | P0 | R1 | ADR-002 | EP-009 | F-01.01, F-01.20 |
| F-01.06 | 1 | Multiple currencies | Implemented | Accepted | P0 | R1 | ADR-001 | EP-002, EP-006, EP-009 | None |
| F-01.07 | 1 | Income and expense transactions | Implemented | Accepted | P0 | R1 | ADR-001, ADR-002, ADR-005 | EP-010 | F-01.01, F-02.01, F-01.20 |
| F-01.08 | 1 | Priority and exclude from balance | Implemented | Accepted | P0 | R1 | ADR-002 | EP-010 | F-01.07 |
| F-01.09 | 1 | Transfers and transfer fees | Implemented | Accepted | P0 | R1 | ADR-003 | EP-010 | F-01.01, F-01.20 |
| F-01.10 | 1 | Cross-currency transfers | Implemented | Accepted | P0 | R1 | ADR-001 | EP-010, EP-030 | F-01.09, F-01.06 |
| F-01.11 | 1 | Manual exchange rates and combined estimates | Implemented | Accepted | P1 | R1 | ADR-001, ADR-038 | EP-030 | F-01.10 |
| F-01.12 | 1 | Transaction history | Implemented | Accepted | P0 | R1 | ADR-018 | EP-011 | F-01.07, F-01.09 |
| F-01.13 | 1 | Editing, corrections and voiding | Implemented | Accepted | P0 | R1 | ADR-002, ADR-007 | EP-010, EP-078 | F-01.07, F-01.20 |
| F-01.14 | 1 | Metadata edits and record links | Implemented | Accepted | P0 | R1 | ADR-020, ADR-028 | EP-036, EP-076 | F-01.13 |
| F-01.15 | 1 | Capital movements | Implemented | Accepted | P0 | R1 | ADR-019, ADR-004 | EP-035 | F-16.05 |
| F-01.16 | 1 | Refunds linked to an expense | Implemented | Accepted | P0 | R1 | ADR-025, ADR-006, ADR-001 | EP-063 | F-01.15, F-01.14 |
| F-01.17 | 1 | Unlinked refunds | Implemented | Accepted | P0 | R1 | ADR-025 | EP-063 | F-01.16 |
| F-01.18 | 1 | Transfer-fee refunds | Implemented | Accepted | P0 | R1 | ADR-025, ADR-003 | EP-063 | F-01.16, F-01.09 |
| F-01.19 | 1 | Gross, refund and net expense reporting | Implemented | Accepted | P0 | R1 | ADR-025, ADR-006, ADR-024 | EP-063, EP-049 | F-01.16, F-15.11 |
| F-01.20 | 1 | Financial ledger | Implemented | Accepted | P0 | R1 | ADR-002, ADR-007, ADR-018 | EP-003, EP-006, EP-034 | None |
| F-01.21 | 1 | Balance reconciliation | Implemented | Accepted | P0 | R1 | ADR-002, ADR-024 | EP-012, EP-049 | F-01.20 |
| F-01.22 | 1 | Cash-flow classification | Implemented | Accepted | P1 | R1 | ADR-024, ADR-025 | EP-049 | F-01.15, F-01.16, F-15.11 |

### Matrix: 2. Categories and Budgets

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-02.01 | 2 | Main categories and subcategories | Implemented | Accepted | P0 | R1 | ADR-017 | EP-007, EP-015 | None |
| F-02.02 | 2 | Income and expense categories with defaults | Implemented | Accepted | P0 | R1 | ADR-017 | EP-007 | F-02.01 |
| F-02.03 | 2 | Category management | Implemented | Accepted | P0 | R1 | ADR-017 | EP-015 | F-02.01 |
| F-02.04 | 2 | Category archiving and historical preservation | Implemented | Accepted | P0 | R1 | ADR-017 | EP-015 | F-02.03 |
| F-02.05 | 2 | Monthly budgets | Implemented | Accepted | P0 | R1 | ADR-006, ADR-017 | EP-013 | F-02.01, F-01.07 |
| F-02.06 | 2 | Budget utilization and budget versus actual | Implemented | Accepted | P0 | R1 | ADR-006, ADR-025 | EP-013, EP-063 | F-02.05 |
| F-02.07 | 2 | Category aggregation and reports | Implemented | Accepted | P0 | R1 | ADR-017 | EP-012, EP-014, EP-015 | F-02.01 |
| F-02.08 | 2 | Nested and overlapping budgets | Implemented | Accepted | P0 | R1 | ADR-006, ADR-017 | EP-013 | F-02.05 |
| F-02.09 | 2 | Savings goals | Implemented | Accepted | P1 | R2 | ADR-041 | EP-095 | F-01.01 |

### Matrix: 3. Transaction Templates

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-03.01 | 3 | Create templates | Implemented | Accepted | P0 | R1 | ADR-017 | EP-015 | F-02.01, F-01.01 |
| F-03.02 | 3 | Save a transaction as a template | Implemented | Accepted | P0 | R1 | None | EP-015 | F-03.01, F-01.07 |
| F-03.03 | 3 | Add a transaction from a template | Implemented | Accepted | P0 | R1 | ADR-017 | EP-015 | F-03.01 |
| F-03.04 | 3 | Edit, duplicate and delete templates | Implemented | Accepted | P0 | R1 | None | EP-015 | F-03.01 |
| F-03.05 | 3 | Template search, sort and type filter | Implemented | Accepted | P0 | R1 | None | EP-015 | F-03.01 |
| F-03.06 | 3 | Template archive and favourites | Implemented | Accepted | P2 | R2 | None | EP-065 | F-03.05 |

### Matrix: 4. Recurring Transactions

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-04.01 | 4 | Recurrence schedules | Implemented | Accepted | P1 | R1 | ADR-016 | EP-018 | F-01.14, F-01.07 |
| F-04.02 | 4 | Start date, end date and occurrence limits | Implemented | Accepted | P1 | R1 | ADR-016 | EP-018 | F-04.01 |
| F-04.03 | 4 | Recurring income, expenses and transfers | Implemented | Accepted | P1 | R1 | ADR-016, ADR-021 | EP-018 | F-04.01, F-01.09 |
| F-04.04 | 4 | Automatic and confirm-first posting with catch-up | Implemented | Accepted | P1 | R1 | ADR-016 | EP-018 | F-04.01 |
| F-04.05 | 4 | Pause, resume, skip and stop | Implemented | Accepted | P1 | R1 | ADR-016 | EP-018 | F-04.01 |
| F-04.06 | 4 | Edit future occurrences | Implemented | Accepted | P1 | R1 | ADR-016 | EP-018 | F-04.01 |
| F-04.07 | 4 | Recurring transactions screen | Implemented | Accepted | P1 | R1 | ADR-016 | EP-018 | F-04.01 |
| F-04.08 | 4 | Upcoming recurring transactions | Implemented | Accepted | P1 | R1 | ADR-016 | EP-032 | F-04.04 |
| F-04.09 | 4 | Template integration | Implemented | Accepted | P1 | R1 | ADR-016, ADR-027 | EP-032, EP-018 | F-04.01, F-03.01 |
| F-04.10 | 4 | Duplicate prevention across devices | Implemented | Accepted | P0 | R1 | ADR-016, ADR-027, ADR-007 | EP-018, EP-019, EP-021 | F-04.04, F-16.08, F-16.10 |
| F-04.11 | 4 | Reminders, calendar and pause until a date | Implemented | Accepted | P2 | R2 | ADR-027, ADR-043 | EP-033 | F-04.08, F-16.07 |

### Matrix: 5. Banking and Cards

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-05.01 | 5 | Bank account information | Implemented | Accepted | P1 | R2 | ADR-032 | EP-041 | F-01.02 |
| F-05.02 | 5 | Debit card relationships | Implemented | Accepted | P1 | R2 | ADR-032, ADR-020 | EP-041 | F-05.01, F-01.14 |
| F-05.03 | 5 | Credit card management and limits | Implemented | Accepted | P1 | R2 | ADR-032, ADR-024, ADR-026 | EP-041 | F-01.03 |
| F-05.04 | 5 | Billing cycles, statement dates and due dates | Implemented | Accepted | P1 | R2 | ADR-032 | EP-041 | F-05.03 |
| F-05.05 | 5 | Outstanding liabilities | Implemented | Accepted | P1 | R1 | ADR-024, ADR-026 | EP-051, EP-064 | F-01.03, F-15.18 |
| F-05.06 | 5 | Credit card repayments | Implemented | Accepted | P1 | R1 | ADR-024, ADR-032 | EP-010, EP-041, EP-049 | F-01.09, F-01.03 |

### Matrix: 6. Family and People

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-06.01 | 6 | People profiles and contextual roles | Implemented | Accepted | P1 | R2 | ADR-028 | EP-016 | F-01.14 |
| F-06.02 | 6 | Family members | Implemented | Accepted | P1 | R2 | ADR-028, ADR-020 | EP-040 | F-06.01 |
| F-06.03 | 6 | Contacts and groups | Implemented | Accepted | P1 | R2 | ADR-028 | EP-016, EP-087 | F-06.01 |
| F-06.04 | 6 | Percentage allocations | Implemented | Accepted | P1 | R2 | ADR-028, ADR-020 | EP-036, EP-040 | F-06.01, F-01.14 |
| F-06.05 | 6 | Amount allocations | Implemented | Accepted | P1 | R2 | ADR-028 | EP-036, EP-040 | F-06.04 |
| F-06.06 | 6 | Family member budgets | Implemented | Accepted | P1 | R2 | ADR-028, ADR-006 | EP-040 | F-06.02, F-02.05 |
| F-06.07 | 6 | Spending by person and household analytics | Implemented | Accepted | P2 | R2 | ADR-024, ADR-028 | EP-040, EP-058 | F-06.04, F-15.06 |

### Matrix: 7. Assets

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-07.01 | 7 | Asset register | Implemented | Accepted | P2 | R2 | ADR-019, ADR-023, ADR-029 | EP-042 | F-01.15, F-01.14 |
| F-07.02 | 7 | Purchase, acquisition and financing | Implemented | Accepted | P2 | R2 | ADR-019, ADR-021, ADR-023, ADR-054 | EP-042, EP-038, EP-117 | F-07.01, F-01.15 |
| F-07.03 | 7 | Ownership percentages and named co-owners | Implemented | Accepted | P2 | R2 | ADR-023, ADR-029 | EP-042 | F-07.01, F-06.01 |
| F-07.04 | 7 | Asset expenses and maintenance | Implemented | Accepted | P2 | R2 | ADR-019, ADR-020 | EP-042 | F-07.01, F-01.14 |
| F-07.05 | 7 | Rental and other asset income | Implemented | Accepted | P2 | R2 | ADR-029 | EP-042 | F-07.01, F-01.14 |
| F-07.06 | 7 | Asset profitability and performance | Implemented | Accepted | P2 | R2 | ADR-029 | EP-042, EP-059 | F-07.04, F-07.05 |
| F-07.07 | 7 | Depreciation and revaluation | Implemented | Accepted | P2 | R2 | ADR-023 | EP-042 | F-07.01 |
| F-07.08 | 7 | Disposal and sale | Implemented | Accepted | P2 | R2 | ADR-023, ADR-019 | EP-042 | F-07.02 |
| F-07.09 | 7 | Damage and loss | Implemented | Accepted | P2 | R2 | ADR-029 | EP-042 | F-07.07 |
| F-07.10 | 7 | Asset attachments and history | Implemented | Accepted | P2 | R2 | ADR-029, ADR-033 | EP-042, EP-017 | F-07.01, F-12.07 |

### Matrix: 8. Loans, Debts and Installments

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-08.01 | 8 | Borrowing and lending | Implemented | Accepted | P1 | R2 | ADR-004, ADR-019 | EP-016 | F-01.15, F-06.01 |
| F-08.02 | 8 | Installment purchases | Implemented | Accepted | P1 | R2 | ADR-021 | EP-038 | F-08.01 |
| F-08.03 | 8 | Principal, interest and financing charges | Implemented | Accepted | P1 | R2 | ADR-021 | EP-038, EP-016 | F-08.01 |
| F-08.04 | 8 | Repayment schedules and adjustments | Implemented | Accepted | P1 | R2 | ADR-021, ADR-030 | EP-038 | F-08.01 |
| F-08.05 | 8 | Partial and early repayments | Implemented | Accepted | P1 | R2 | ADR-004, ADR-021, ADR-030 | EP-016, EP-038 | F-08.01 |
| F-08.06 | 8 | Overdue installments and debt reminders | Implemented | Accepted | P1 | R2 | ADR-030 | EP-038, EP-057 | F-08.04, F-04.11 |
| F-08.07 | 8 | Settlement history | Implemented | Accepted | P1 | R2 | ADR-004, ADR-021 | EP-016 | F-08.05 |
| F-08.08 | 8 | Linked purchases, assets and corrections | Implemented | Accepted | P1 | R2 | ADR-021 | EP-038 | F-08.02 |
| F-08.09 | 8 | Debt write-offs | Implemented | Accepted | P1 | R2 | ADR-004 | EP-016 | F-08.01 |

### Matrix: 9. Investments

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-09.01 | 9 | Gold purchases and sales | Implemented | Accepted | P2 | R2 | ADR-019, ADR-023 | EP-043 | F-01.15, F-01.11 |
| F-09.02 | 9 | Gold purity and weight | Implemented | Accepted | P2 | R2 | ADR-031 | EP-043 | F-09.01 |
| F-09.03 | 9 | Weighted-average cost across currencies | Implemented | Accepted | P2 | R2 | ADR-023, ADR-001 | EP-043 | F-09.01 |
| F-09.04 | 9 | Manual market valuation | Implemented | Accepted | P2 | R2 | ADR-023 | EP-043 | F-09.01 |
| F-09.05 | 9 | Partial sales and gains | Implemented | Accepted | P2 | R2 | ADR-023 | EP-043 | F-09.03 |
| F-09.06 | 9 | Foreign-currency holdings | Implemented | Accepted | P2 | R2 | ADR-023, ADR-026, ADR-001 | EP-043 | F-01.10, F-01.04 |
| F-09.07 | 9 | Investment performance history | Implemented | Accepted | P2 | R2 | ADR-031 | EP-060 | F-09.04, F-09.05 |

### Matrix: 10. Events and Trips

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-10.01 | 10 | Events, vacations and trips | Implemented | Accepted | P1 | R2 | ADR-020, ADR-045 | EP-039 | F-01.14 |
| F-10.02 | 10 | Event budgets and budget versus actual | Implemented | Accepted | P1 | R2 | ADR-045, ADR-006 | EP-039, EP-061 | F-10.01 |
| F-10.03 | 10 | Linked transactions | Implemented | Accepted | P1 | R2 | ADR-020, ADR-024, ADR-045 | EP-039 | F-10.01, F-01.14 |
| F-10.04 | 10 | Spending by participant | Implemented | Accepted | P2 | R2 | ADR-045, ADR-028 | EP-039, EP-061 | F-10.03, F-06.04 |
| F-10.05 | 10 | Event categories and history | Implemented | Accepted | P2 | R2 | ADR-045 | EP-039, EP-061 | F-10.03 |

### Matrix: 11. Tags and Merchants

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-11.01 | 11 | Custom tags | Implemented | Accepted | P1 | R2 | ADR-020, ADR-045 | EP-039 | F-01.14 |
| F-11.02 | 11 | Tag filtering and reports | Implemented | Accepted | P1 | R2 | ADR-024, ADR-045 | EP-039, EP-052 | F-11.01, F-15.15 |
| F-11.03 | 11 | Merchant records and notes | Implemented | Accepted | P2 | R2 | ADR-020, ADR-033, ADR-053 | EP-045 | F-01.14 |
| F-11.04 | 11 | Restaurant ratings | Implemented | Accepted | P2 | R2 | ADR-033, ADR-053 | EP-045 | F-11.03 |
| F-11.05 | 11 | Merchant history and analytics | Implemented | Accepted | P2 | R2 | ADR-024, ADR-033, ADR-053 | EP-045, EP-062 | F-11.03 |

### Matrix: 12. Receipts and Attachments

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-12.01 | 12 | Transaction photos, receipt capture and camera | Implemented | Accepted | P1 | R2 | ADR-033, ADR-042 | EP-094, EP-017 | F-01.14 |
| F-12.02 | 12 | Receipt attachments and viewer | Implemented | Accepted | P1 | R2 | ADR-033, ADR-042 | EP-094, EP-017 | F-12.01 |
| F-12.03 | 12 | Receipt line items, quantities and unit prices | Implemented | Accepted | P1 | R2 | ADR-033, ADR-052 | EP-017 | F-12.02, F-12.04 |
| F-12.04 | 12 | Multiple category allocations | Implemented | Accepted | P1 | R2 | ADR-022 | EP-048 | F-01.14, F-02.05 |
| F-12.05 | 12 | Transaction groups | Implemented | Accepted | P1 | R2 | ADR-022, ADR-052 | EP-017 (moved from EP-048, owner 2026-11-30, D1) | F-12.04 |
| F-12.06 | 12 | Duplicate receipt detection | Implemented | Accepted | P1 | R2 | ADR-033, ADR-052 | EP-017 | F-12.01 |
| F-12.07 | 12 | Attachment storage, privacy and asset attachments | Partial | Proposed | P1 | R2 | ADR-033, ADR-042, ADR-008 | EP-017, EP-019 | F-16.08 |

### Matrix: 13. AI Features

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-13.01 | 13 | AI receipt scanning | Planned | Accepted | P2 | R2 | ADR-034 | EP-046 | F-12.03, F-13.07 |
| F-13.02 | 13 | Merchant and product extraction | Planned | Accepted | P2 | R2 | ADR-034 | EP-046 | F-13.01, F-14.01 |
| F-13.03 | 13 | Suggested categories | Proposed | Proposed | P2 | R2 | ADR-034 | EP-068 | F-13.07 |
| F-13.04 | 13 | Voice and chat transaction entry | Planned | Accepted | P2 | R2 | ADR-034, ADR-020 | EP-047 | F-13.05, F-13.07 |
| F-13.05 | 13 | AI drafts and user confirmation | Designed | Accepted | P2 | R2 | ADR-034 | EP-046, EP-047 | F-01.07 |
| F-13.06 | 13 | Factual spending insights | Proposed | Accepted | P2 | R2 | ADR-034 | EP-068 | F-15.11, F-13.07 |
| F-13.07 | 13 | AI privacy and provider controls | Proposed | Pending Decision | P2 | R2 | ADR-034, ADR-008 | EP-046, EP-047, EP-068 | None |

### Matrix: 14. Product and Price Intelligence

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-14.01 | 14 | Product catalog | Implemented | Accepted | P2 | R2 | ADR-033, ADR-053 | EP-045 | F-12.03 |
| F-14.02 | 14 | Product purchase and price history | Implemented | Accepted | P2 | R2 | ADR-033, ADR-053 | EP-045 | F-14.01 |
| F-14.03 | 14 | Merchant price comparison | Implemented | Accepted | P2 | R2 | ADR-033, ADR-053 | EP-045, EP-062 | F-14.02, F-11.03 |
| F-14.04 | 14 | Lowest price and price trends | Implemented | Accepted | P2 | R2 | ADR-033, ADR-053 | EP-045, EP-062 | F-14.02 |
| F-14.05 | 14 | Quantity and unit normalization | Implemented | Accepted | P2 | R2 | ADR-033, ADR-001, ADR-053 | EP-045 | F-14.02 |

### Matrix: 15. Dashboards and Analytics

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-15.01 | 15 | Main Financial Dashboard | Implemented | Accepted | P0 | R1 | ADR-024 | EP-012, EP-050, EP-051 | F-01.21 |
| F-15.02 | 15 | Income & Expense Dashboard | Implemented | Accepted | P2 | R2 | ADR-024 | EP-014, EP-054 | F-15.12 |
| F-15.03 | 15 | Assets Dashboard | Implemented | Accepted | P2 | R2 | ADR-024, ADR-023 | EP-059 | F-07.01, F-15.12 |
| F-15.04 | 15 | Net Worth Dashboard | Implemented | Accepted | P2 | R2 | ADR-023, ADR-024 | EP-044 | F-08.01, F-07.01, F-09.01, F-15.12 |
| F-15.05 | 15 | Budget Dashboard | Implemented | Accepted | P2 | R2 | ADR-024 | EP-013, EP-055 | F-02.05, F-15.12 |
| F-15.06 | 15 | Family Spending Dashboard | Implemented | Accepted | P2 | R2 | ADR-024 | EP-058 | F-06.07, F-15.12 |
| F-15.07 | 15 | Debt & Installment Dashboard | Implemented | Accepted | P1 | R2 | ADR-021, ADR-024 | EP-057 | F-08.02, F-15.12 |
| F-15.08 | 15 | Investment Dashboard | Implemented | Accepted | P2 | R2 | ADR-023, ADR-024 | EP-060 | F-09.05, F-15.12 |
| F-15.09 | 15 | Events & Trips Dashboard | Implemented | Accepted | P2 | R2 | ADR-024 | EP-061 | F-10.03, F-15.12 |
| F-15.10 | 15 | Merchant & Product Price Analytics Dashboard | Implemented | Accepted | P2 | R2 | ADR-024 | EP-062 | F-11.05, F-14.02, F-15.12 |
| F-15.11 | 15 | Shared analytics service | Implemented | Accepted | P1 | R1 | ADR-024 | EP-049 | F-01.15, F-01.14, F-16.06 |
| F-15.12 | 15 | Dashboard and widget registries | Implemented | Accepted | P1 | R1 | ADR-024 | EP-050 | F-15.11 |
| F-15.13 | 15 | Reusable KPI cards and charts | Implemented | Accepted | P1 | R1 | ADR-024, ADR-012 | EP-050 | F-15.12 |
| F-15.14 | 15 | Drill-down navigation | Implemented | Accepted | P1 | R1 | ADR-024 | EP-012, EP-050 | F-15.12 |
| F-15.15 | 15 | Unified filters | Implemented | Accepted | P1 | R1 | ADR-024 | EP-052 | F-15.11, F-16.06 |
| F-15.16 | 15 | Widget preferences and ordering | Implemented | Accepted | P2 | R2 | ADR-024 | EP-053 | F-15.12 |
| F-15.17 | 15 | Offline analytics | Implemented | Accepted | P0 | R1 | ADR-024, ADR-015 | EP-012, EP-013, EP-014, EP-031 | F-16.03 |
| F-15.18 | 15 | Main dashboard indicators | Implemented | Accepted | P1 | R1 | ADR-024, ADR-026 | EP-051, EP-056 | F-15.13, F-01.04, F-01.22 |
| F-15.19 | 15 | Incomplete-report warning | Implemented | Accepted | P1 | R1 | ADR-022, ADR-024, ADR-025 | EP-049 | F-15.11, F-16.05 |

### Matrix: 16. Offline, Synchronization and Security

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-16.01 | 16 | SQLite storage on mobile | Implemented | Accepted | P0 | R1 | ADR-008 | EP-003a, EP-005 | None |
| F-16.02 | 16 | IndexedDB (Dexie) storage on web | Implemented | Accepted | P0 | R1 | ADR-008, ADR-010 | EP-003a, EP-005 | None |
| F-16.03 | 16 | Offline-first operation | Implemented | Accepted | P0 | R1 | ADR-007, ADR-015 | EP-005, EP-008, EP-010 | F-16.01, F-16.02 |
| F-16.04 | 16 | Schema migrations | Implemented | Accepted | P0 | R1 | ADR-018 | EP-005, EP-007, EP-034 | F-16.01, F-16.02 |
| F-16.05 | 16 | Forward compatibility | Implemented | Accepted | P0 | R1 | ADR-018 | EP-034 | F-01.20 |
| F-16.06 | 16 | Indexed lookups and performance baseline | Implemented | Accepted | P0 | R1 | ADR-024 | EP-037 | F-01.15, F-01.14, F-01.16 |
| F-16.07 | 16 | Web PWA | Implemented | Accepted | P0 | R1 | ADR-010 | EP-031 | None |
| F-16.08 | 16 | Supabase schema, data ownership and access controls | Implemented | Accepted | P0 | R1 | ADR-007, ADR-008, ADR-018, ADR-027 | EP-019 | F-01.15, F-01.14, F-16.06, F-04.10, F-01.16 |
| F-16.09 | 16 | Opt-in sign-in and local-to-cloud linking | Implemented | Accepted | P0 | R1 | ADR-007, ADR-008 | EP-020 | F-16.08 |
| F-16.10 | 16 | Sync queue, cursors and idempotent push and pull | Implemented | Accepted | P0 | R1 | ADR-007, ADR-018, ADR-020 | EP-021 | F-16.08, F-16.09, F-15.19 |
| F-16.11 | 16 | Device conflict resolution | Implemented | Accepted | P0 | R1 | ADR-007, ADR-020, ADR-025, ADR-039 | EP-022, EP-084 | F-16.10 |
| F-16.12 | 16 | Admin portal and audit logging | Implemented | Accepted | P2 | R1 | ADR-008 | EP-023 | F-16.08 |
| F-16.13 | 16 | CSV export and import | Implemented | Accepted | P0 | R1 | ADR-018 | EP-027, EP-024 | F-01.15, F-01.14, F-01.16 |
| F-16.14 | 16 | Excel export | Implemented | Accepted | P2 | R2 | None | EP-066 | F-16.13 |
| F-16.15 | 16 | Encrypted backup and restore | Implemented | Accepted | P0 | R1 | ADR-008, ADR-018 | EP-028, EP-026 | F-01.15, F-01.14, F-01.16, F-16.05 |
| F-16.16 | 16 | Backup to the user's own cloud drive | Planned | Accepted | P2 | R2 | ADR-044 | EP-067 | F-16.15 |
| F-16.17 | 16 | Web storage health and export reminders | Implemented | Accepted | P0 | R1 | ADR-010 | EP-005, EP-008, EP-024, EP-027 | F-16.02 |
| F-16.18 | 16 | Privacy controls | Partial | Accepted | P0 | R1 | ADR-008 | EP-008, EP-024 | None |
| F-16.19 | 16 | App lock | Implemented | Accepted | P2 | R2 | None | EP-029 | None |
| F-16.20 | 16 | Arabic and English | Implemented | Accepted | P0 | R1 | ADR-011, ADR-013 | EP-004 | None |
| F-16.21 | 16 | Android, iOS and Web readiness | Partial | Accepted | P0 | R1 | ADR-010 | EP-025, EP-026, EP-086 | F-16.10, F-16.13, F-16.15, F-16.07, F-15.18 |
| F-16.22 | 16 | Modular architecture and package boundaries | Implemented | Accepted | P0 | R1 | ADR-009, ADR-014, ADR-015 | EP-001, EP-002, EP-019 | None |

### Matrix: 17. Settings and User Experience

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-17.01 | 17 | Onboarding | Implemented | Accepted | P0 | R1 | ADR-008, ADR-011 | EP-008 | F-16.03 |
| F-17.02 | 17 | Getting started checklist | Implemented | Accepted | P0 | R1 | None | EP-012 | F-15.01 |
| F-17.03 | 17 | User preferences and language selection | Implemented | Accepted | P0 | R1 | ADR-013 | EP-004, EP-024 | F-16.20 |
| F-17.04 | 17 | Currency preferences | Implemented | Accepted | P0 | R1 | ADR-001 | EP-008, EP-024 | F-17.01 |
| F-17.05 | 17 | Financial settings | Implemented | Accepted | P0 | R1 | ADR-002, ADR-006 | EP-024 | F-01.08, F-02.06 |
| F-17.06 | 17 | Themes and design system | Implemented | Accepted | P0 | R1 | ADR-012 | EP-004, EP-024, EP-088 | None |
| F-17.07 | 17 | Notifications | Implemented | Accepted | P2 | R2 | ADR-030 | EP-033 | F-16.07 |
| F-17.08 | 17 | Navigation | Implemented | Accepted | P0 | R1 | ADR-024 | EP-004 | None |
| F-17.09 | 17 | Search and filters | Implemented | Accepted | P0 | R1 | ADR-017 | EP-011 | F-01.12 |
| F-17.10 | 17 | Accessibility | Partial | Accepted | P0 | R1 | ADR-012 | EP-004, EP-025 | None |
| F-17.11 | 17 | Responsive layouts | Partial | Accepted | P0 | R1 | ADR-013, ADR-024 | EP-004, EP-069, EP-072 | F-17.08 |
| F-17.12 | 17 | Reset data | Implemented | Accepted | P0 | R1 | None | EP-024 | F-16.15 |
| F-17.13 | 17 | Android quick add | Implemented | Accepted | P2 | R2 | None | EP-097 | F-16.19 |

### Matrix: 18. Other Proposals

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-18.01 | 18 | Small-business or project workspaces | Missing | Pending Decision | P3 | Future | None | None | None |
| F-18.02 | 18 | Hijri date display | Implemented | Accepted | P2 | R2 | ADR-005 | EP-096 | None |
| F-18.03 | 18 | Fast-entry refinements | Missing | Pending Decision | P3 | Future | None | None | F-01.07 |

### Matrix: 19. Design System and User Experience

| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |
|---|---|---|---|---|---|---|---|---|---|
| F-19.01 | 19 | Design foundations | Implemented | Accepted | P1 | R1 | ADR-012, ADR-035 | EP-004, EP-070, EP-088 | None |
| F-19.02 | 19 | Themes | Implemented | Accepted | P2 | R1 | ADR-012 | EP-004, EP-024 | F-19.01 |
| F-19.03 | 19 | Core components | Implemented | Accepted | P1 | R1 | ADR-035 | EP-070, EP-074 | F-19.01 |
| F-19.04 | 19 | Financial components | Implemented | Accepted | P1 | R1 | ADR-035, ADR-024 | EP-070, EP-050, EP-052, EP-018 | F-19.03 |
| F-19.05 | 19 | Responsive layouts for mobile, tablet and desktop | Partial | Accepted | P1 | R1 | ADR-035, ADR-024 | EP-072, EP-074, EP-075 | F-19.01 |
| F-19.06 | 19 | Accessibility target | Partial | Accepted | P0 | R1 | ADR-012, ADR-035 | EP-004, EP-025 | None |
| F-19.07 | 19 | Localization of the interface | Implemented | Accepted | P0 | R1 | ADR-011, ADR-013 | EP-004, EP-069 | F-16.20 |
| F-19.08 | 19 | UX states | Implemented | Accepted | P1 | R1 | ADR-035, ADR-007 | EP-071, EP-021, EP-022, EP-074 | F-19.03 |
| F-19.09 | 19 | Web UI defect fixes and layout guards | Implemented | Accepted | P0 | R1 | ADR-035 | EP-069 | None |
| F-19.10 | 19 | Iconography | Implemented | Accepted | P1 | R1 | ADR-035, ADR-012 | EP-073, EP-088 | F-19.01 |
| F-19.11 | 19 | Navigation architecture | Implemented | Accepted | P1 | R1 | ADR-024, ADR-035 | EP-004, EP-050 | F-17.08 |
| F-19.12 | 19 | Customization | Implemented | Accepted | P2 | R2 | ADR-024 | EP-053, EP-024 | F-15.16, F-19.02 |
| F-19.13 | 19 | Design documentation and screen inventory | Implemented | Accepted | P1 | R1 | ADR-035 | EP-070 | None |
| F-19.14 | 19 | Visual redesign | Implemented | Accepted | P1 | R1 | ADR-012, ADR-035, ADR-040 | EP-088, EP-089, EP-090, EP-091, EP-092, EP-093, EP-098 | F-19.01, F-19.03 |
| F-19.15 | 19 | Motion and feedback | Implemented | Accepted | P1 | R1 | None | EP-099 | F-19.14 |

<!-- /generated:matrix -->

## Roadmap

Releases follow the repository's approved releases. The status bars count the features in this catalog.

### R1 — Financial and Application Foundation

- **Done:** core finance, categories, budgets, statistics, templates, local storage, Arabic and English, forward compatibility
- **Done recently:** rate table, settings and web PWA (EP-030, EP-024, EP-031, Batch 4); CSV export and import (EP-027); encrypted backup and restore (EP-028); cloud schema and RLS (EP-019); opt-in sign-in and linking (EP-020); cloud sync (EP-021); conflict review (EP-022) and refund annotate (EP-084); people and debts (EP-016); app lock (EP-029); Premium Fintech foundation (EP-088)
- **Next:** the cross-platform quality suite (EP-025): PR A merged (PR #55); its manual passes and the real phone run are postponed by the owner, with no date set, and must happen before release. The admin portal (EP-023) is deferred until just before the first cloud project (owner, 2026-11-15)
- **Recurring:** EP-018, EP-032
- **Dashboard foundation:** EP-049, EP-050, EP-052, EP-051
- **Design system, R1 parts only:** EP-070, EP-071, EP-072
- **Local features:** rate table, settings, web PWA, CSV export and encrypted backup done
- **Cloud:** EP-019 to EP-022, admin (EP-023)
- **Redesign (approved 2026-11-15):** style guide and mockups first, then EP-088 to EP-093, EP-098 and EP-099, with icons (EP-073 inside EP-088); before the EP-025 manual passes
- **Release:** cross-platform suite (EP-025), readiness (EP-026)

### R2 — Advanced Personal Finance

- **People and debts:** EP-016, EP-038, EP-040
- **Banking:** EP-041
- **Assets and investments:** EP-042, EP-043, EP-044
- **Events and tags:** EP-039
- **Receipts:** bill photos first (EP-094), then EP-017, EP-048
- **Savings goals:** EP-095
- **Hijri dates:** EP-096
- **Android quick add:** EP-097
- **Merchants and products:** EP-045
- **AI:** EP-046, EP-047, EP-068
- **Reminders:** EP-033
- **Dashboards:** EP-053 (preferences, after EP-021), EP-054 to EP-062
- **Convenience:** EP-029, EP-065, EP-066, EP-067
- **Design system completion:** EP-074 (icons moved to R1 with the redesign)

### Future — Intelligent Financial Management

- **Small-business workspaces:** pending decision
- **Fast-entry refinements:** pending decision
- **Further analytics:** only where justified, with their own proposal

### Differences from the suggested grouping

| Item | Suggested | Repository | What this catalog does |
|---|---|---|---|
| AI capabilities (EP-046, EP-047, EP-068) | Future | R2, P2; question 5 also said R2 | Keeps R2. Move them if you prefer: they are P2 and blocked on provider and legal review anyway. |
| Product price intelligence (EP-045, EP-062) | Future | R2, P2; question 5 also said R2 | Keeps R2. |
| Dashboards S08 and S10 moving to the framework | Not stated | R2 (EP-055, EP-054) | Keeps R2. The working screens stay in R1. |
| Admin portal (EP-023) | Not stated | R1, P2 | Keeps R1. |
| Dashboard preferences (EP-053) | Advanced | R2, after EP-021 (owner, 2026-11-08) | Keeps R2. |

### Approved development sequence

Approved by the owner on 2026-11-05. Each step needs its own approved plan, and steps keep their stated dependencies. The order is reassessed when dependencies or critical defects require it.

1. EP-035, capital movements.
2. EP-069, existing UI defects ([plan](../architecture/ep-069-plan.md)).
3. EP-036, metadata editing and record links ([plan](../architecture/ep-036-plan.md)).
4. EP-075 to EP-078, small S04 and wallet fixes, added by the owner on 2026-11-06.
5. EP-063, refunds, after its plan.
6. EP-064, credit wallet display.
7. EP-037, performance and benchmarks.
8. EP-018 and EP-032, recurring transactions.
9. EP-049 to EP-052, the dashboard foundation, with the R1 part of EP-070 before EP-050. The R1 parts of EP-071 and EP-072 run alongside.
10. Remaining R1: EP-030, EP-024, EP-027, EP-028, EP-031, then cloud sync (EP-019 to EP-022), EP-023, EP-025 and EP-026. Testing on iOS needs a Mac before EP-025 can finish.
10. R2 modules and design enhancements.

No sync item depends on a design item: EP-019 to EP-022 can proceed if design work runs late.

## Project Progress Dashboard

For managing development; it is not a financial dashboard. Every figure comes from repository evidence: feature statuses, `BACKLOG.md` and the tables below. There are no estimated percentages. Completion means features with the status Implemented, or backlog items marked Done.

<!-- generated:progress -->

| Measure | Evidence |
|---|---|
| Total documented features | 188 |
| Implemented and tested (on `main`, on web and Android; iOS has never been tested) | 171 |
| Partially implemented | 7 |
| In progress (local branch or open PR) | 0 |
| Approved but not started | 6 |
| Proposed | 2 |
| Pending decision | 3 |
| Blocked | 7 |
| R1 completion | 94 of 100 features; 70 of 74 backlog items Done |
| R2 completion | 77 of 86 features; 39 of 45 backlog items Done |
| Features completed in the latest release | None; no release has shipped |
| Open PRs | 1 |
| Outstanding decisions | 28 |
| Critical defects | 0 |

<!-- /generated:progress -->

<!-- include:progress-widget -->

### Open PRs

| PR | Title | State |
|---|---|---|
| [#84](https://github.com/gehbeez/Expenses_App/pull/84) | EP-025: refresh the manual checklist (docs only) | Draft |

### Critical defects

Open defects that make a figure unreadable, or a choice invisible, on a delivered screen. D1 and D2 were fixed by EP-069; D7 and D8 (cloud sync) by EP-100.

| Defect | Summary | Screens | Backlog |
|---|---|---|---|
| None | | | |

### Latest release

No release has shipped. The most recent merges to `main` are in the Change History.

## Feature Catalog

Every entry has the same fields. Scenarios use invented names and amounts, never sample data from the reference screenshots.

### Module 1: Core Financial Management

#### F-01.01 Wallet management

- **Feature ID:** F-01.01
- **Feature Name:** Wallet management
- **Module:** 1. Core Financial Management
- **Description:** Create, rename, reorder, archive, delete and restore wallets, each with one fixed currency.
- **Covers:** Wallet management
- **Business Value:** People keep money in several places and need a true balance for each.
- **User Scenario:** Sara creates "Salary account" in SAR, reorders it to the top of the list, and later archives an old cash wallet she no longer uses.
- **Functional Requirements:** S06 lists wallets with balances and per-currency totals. S07 creates and edits a wallet. Reordering uses Move up and Move down buttons. Archive stops new postings. Delete hides the wallet and restore brings it back at the end of the list.
- **Business Rules:** Currency cannot change after creation. Name is 1-80 characters. A wallet with transactions or transfers, voided ones included, can only be archived (movements count too, from EP-035). In open PR #27 (EP-077), so can a wallet with any other ledger history, such as a record since moved away; its own OPENING and ADJUSTMENT entries do not count. Deleting is never physical: the wallet is tombstoned and its ledger entries stay.
- **Financial Impact:** A deleted wallet leaves all totals; an archived wallet stays in totals. No balance is stored; balances come from the ledger.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-001, ADR-002. Backlog: EP-007, EP-009, EP-077. Other: S06, S07; `packages/contracts/src/entities/wallet.ts`; `packages/application/test/wallets.test.ts`; `packages/application/test/walletHistoryAndCurrency.test.ts`; `apps/web/test/wallets.spec.ts`; `apps/mobile/e2e/wallets.yaml`; `apps/mobile/test/wallets.test.tsx`
- **Acceptance Criteria:** Create, rename, reorder, archive, delete and restore work offline on web and Android. A wallet in use cannot be deleted. Balances equal posted ledger entries.
- **Open Questions:** None

#### F-01.02 Cash and bank wallets

- **Feature ID:** F-01.02
- **Feature Name:** Cash and bank wallets
- **Module:** 1. Core Financial Management
- **Description:** Wallet types for physical cash and bank accounts.
- **Covers:** Cash and bank accounts
- **Business Value:** Cash and bank money are kept apart, and later count as available cash.
- **User Scenario:** Omar keeps "Pocket cash" and "Bank account" as separate wallets and moves money between them with a transfer.
- **Functional Requirements:** The type is chosen in S07 and shown on the wallet. Bank details beyond the name are in F-05.01.
- **Business Rules:** Both types behave the same in the ledger. Negative balances are allowed with a visible warning.
- **Financial Impact:** Balance follows ledger entries. Both types will count in available cash once F-15.18 ships.
- **Dependencies:** F-01.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-002, ADR-024. Backlog: EP-009. Other: S06, S07; `packages/contracts/src/entities/wallet.ts`
- **Acceptance Criteria:** A cash or bank wallet can be created and used in all transaction types, in English and Arabic.
- **Open Questions:** None

#### F-01.03 Credit wallets

- **Feature ID:** F-01.03
- **Feature Name:** Credit wallets
- **Module:** 1. Core Financial Management
- **Description:** A wallet type for credit cards whose balance is money owed.
- **Covers:** Credit wallets
- **Business Value:** A credit card purchase is an expense when bought, with the debt visible in the card's balance.
- **User Scenario:** Layla buys a 500 SAR item on her card. The card wallet falls to -500. She should see "Amount owed: 500 SAR", not a warning.
- **Functional Requirements:** Today the type exists and works in the ledger, but it shows the general negative-balance warning. EP-064 shows "Amount owed" or "Credit balance" with no warning and labels the S06 total.
- **Business Rules:** ADR-026 removes the warning for credit wallets only. A credit limit is never a balance. A credit card is a wallet, and a loan is a debt; one liability is never both (ADR-021).
- **Financial Impact:** Purchases are expenses on the purchase date. The balance is the outstanding liability. No stored value changes for the display fix.
- **Dependencies:** F-01.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-021, ADR-024, ADR-026. Backlog: EP-009, EP-064. Other: S06, S07; `apps/web/src/wallets/WalletsScreen.tsx`; `apps/mobile/src/wallets/WalletsScreen.tsx`
- **Acceptance Criteria:** A credit wallet below zero shows the amount owed with no warning on web and mobile. Other wallets still warn. No stored value changes.
- **Open Questions:** None Built in EP-064 (PR #35, 2026-11-06): "Amount owed" with no warning, and the labelled S06 total.

#### F-01.04 Other wallets and wallet classification

- **Feature ID:** F-01.04
- **Feature Name:** Other wallets and wallet classification
- **Module:** 1. Core Financial Management
- **Description:** A general wallet type, plus optional fields that say whether funds are available, restricted or an investment.
- **Covers:** Other wallets
- **Business Value:** Available cash must not include money the user cannot spend.
- **User Scenario:** Huda has a savings certificate she cannot touch for a year. She marks that wallet as restricted, so it stays out of available cash.
- **Functional Requirements:** The `other` type exists. The fields `includeInAvailableCash`, `isRestricted` and `isInvestment` are designed and not yet in the schema.
- **Business Rules:** Optional fields; absence means false; no migration. Availability is never inferred. Credit wallets ignore them. They change no balance.
- **Financial Impact:** Affects which figures a balance appears in, never the balance.
- **Dependencies:** F-01.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-018, ADR-024, ADR-026. Backlog: EP-009, EP-051, EP-043. Other: S07; `packages/contracts/src/entities/wallet.ts`
- **Acceptance Criteria:** A flagged wallet moves between the available cash and holdings figures, and each figure reconciles with S06.
- **Open Questions:** None Built: `includeInAvailableCash` and `isRestricted` in Batch 3 (PR #43, D1); investment tracking in EP-043 as `investmentPeriods` on the wallet (PR #125), with no separate `isInvestment` flag.

#### F-01.05 Opening balance and balance adjustment

- **Feature ID:** F-01.05
- **Feature Name:** Opening balance and balance adjustment
- **Module:** 1. Core Financial Management
- **Description:** Set a wallet's starting balance, correct it later, or enter the real balance to reconcile.
- **Covers:** Balance reconciliation (user action)
- **Business Value:** Users start from their real balance and can correct drift without touching history.
- **User Scenario:** Fahad's cash wallet says 320 but he counts 300. He enters 300 and the app posts a -20 adjustment.
- **Functional Requirements:** S07 offers Adjust balance and Change opening balance. Each posts an auditable entry and appears in wallet history.
- **Business Rules:** Opening is an immutable OPENING entry. Later changes post ADJUSTMENT entries, kind `reconcile` or `openingCorrection`, the latter dated at the opening date.
- **Financial Impact:** Changes the balance. Never counts as income or expense.
- **Dependencies:** F-01.01, F-01.20
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-002. Backlog: EP-009. Other: S07; `packages/contracts/src/entities/ledgerEntry.ts`; `packages/application/test/wallets.test.ts`
- **Acceptance Criteria:** Balance always equals the sum of ledger entries. Income and expense totals do not change after an adjustment.
- **Open Questions:** None

#### F-01.06 Multiple currencies

- **Feature ID:** F-01.06
- **Feature Name:** Multiple currencies
- **Module:** 1. Core Financial Management
- **Description:** Wallets in any ISO 4217 currency, with exact integer amounts and totals kept per currency.
- **Covers:** Multiple currencies
- **Business Value:** Users with SAR and USD money see honest figures, with no invented conversion.
- **User Scenario:** A user holds SAR and USD wallets. S06 shows one total per currency, never a silent sum.
- **Functional Requirements:** Currency is chosen when creating a wallet. Reports select or separate currencies. Amounts use the shared formatter.
- **Business Rules:** Integer minor units with checked arithmetic. Rounding is half away from zero. Transactions are in the wallet's currency. Combined totals need a manual rate and are labelled estimates.
- **Financial Impact:** Every figure is per currency unless an explicit rate is available.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-001. Backlog: EP-002, EP-006, EP-009. Other: `packages/contracts/src/currencies.ts`; `packages/domain/test/money.test.ts`; `apps/mobile/test/amountText.test.tsx`; `packages/ui/test/amount.test.ts`; `packages/ui/test/currencies.test.ts`
- **Acceptance Criteria:** No binary floating point in any amount. Currencies with 0, 2 and 3 decimals format and round correctly.
- **Open Questions:** None

#### F-01.07 Income and expense transactions

- **Feature ID:** F-01.07
- **Feature Name:** Income and expense transactions
- **Module:** 1. Core Financial Management
- **Description:** Record income and expenses with amount, wallet, category, date and time, and an optional note.
- **Covers:** Income and expense transactions; Transaction notes and descriptions
- **Business Value:** This is the everyday action the whole product exists for.
- **User Scenario:** Adding a 50 SAR grocery expense to a 200 SAR wallet leaves 150 SAR, even with no connection.
- **Functional Requirements:** S04 validates before saving and shows the new balance afterwards. Duplicate taps create one entry. It works offline.
- **Business Rules:** Amount above 0. Category required and must match the type. Notes up to 2,000 characters. Every command carries an idempotency key.
- **Financial Impact:** Income adds to the wallet and to income totals. Expense subtracts from the wallet and adds to expense totals, category totals and budgets.
- **Dependencies:** F-01.01, F-02.01, F-01.20
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-001, ADR-002, ADR-005. Backlog: EP-010. Other: S04, S05; AT-01; `packages/contracts/src/entities/transaction.ts`; `packages/application/test/transactions.test.ts`; `apps/mobile/e2e/transactions-at01.yaml`; `apps/mobile/test/transactions.test.tsx`; `packages/domain/test/time.test.ts`
- **Acceptance Criteria:** AT-01 passes offline. A retry after failure posts nothing new.
- **Open Questions:** None

#### F-01.08 Priority and exclude from balance

- **Feature ID:** F-01.08
- **Feature Name:** Priority and exclude from balance
- **Module:** 1. Core Financial Management
- **Description:** Mark an expense Essential, Normal or Discretionary, and optionally exclude a transaction from the wallet balance.
- **Covers:** Priority (blueprint FR-003); Balance exclusion (blueprint FR-009)
- **Business Value:** Users see how much spending is essential, and can record items that did not move money in that wallet.
- **User Scenario:** A colleague paid for a work lunch. The user records it as excluded: it appears in reports but the wallet stays the same.
- **Functional Requirements:** S04 shows the priority for expenses only, and the toggle with a hint that the entry still counts in budgets and reports.
- **Business Rules:** `affectsBalance` and `inReports` are independent flags. An entry counts in reports when `inReports` is true and it affects the balance or the global setting includes balance-excluded entries (default include).
- **Financial Impact:** Excluded entries do not move the balance. They do count in income, expenses and budgets by default.
- **Dependencies:** F-01.07
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-002. Backlog: EP-010. Other: S04; AT-06; `packages/domain/test/ledger.test.ts`; `packages/application/test/transactions.test.ts`; `apps/mobile/e2e/transactions-at06.yaml`
- **Acceptance Criteria:** AT-06: an excluded expense appears in history, leaves the balance unchanged and stays reportable.
- **Open Questions:** The global setting has no screen until S16 (EP-024).

#### F-01.09 Transfers and transfer fees

- **Feature ID:** F-01.09
- **Feature Name:** Transfers and transfer fees
- **Module:** 1. Core Financial Management
- **Description:** Move money between wallets as one atomic operation, with an optional fee.
- **Covers:** Transfers
- **Business Value:** A move between accounts must not look like spending.
- **User Scenario:** Moving 250 SAR from bank to cash with a 5 SAR fee: the bank falls 255, cash rises 250, and only the 5 SAR fee is an expense.
- **Functional Requirements:** S04 has a Transfer type with source and destination wallets. The fee becomes a linked expense in "Fees & charges".
- **Business Rules:** Source and destination must differ. Same-currency legs must be equal. The fee is in the source currency.
- **Financial Impact:** Neither leg counts as income or expense. The fee is an expense. Net worth is unchanged apart from the fee.
- **Dependencies:** F-01.01, F-01.20
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-003. Backlog: EP-010. Other: S04, S05; AT-02; `packages/contracts/src/entities/transfer.ts`; `packages/domain/test/history.test.ts`; `apps/mobile/e2e/transactions-at02.yaml`
- **Acceptance Criteria:** AT-02 passes offline. Transfers never appear in income or expense totals.
- **Open Questions:** None

#### F-01.10 Cross-currency transfers

- **Feature ID:** F-01.10
- **Feature Name:** Cross-currency transfers
- **Module:** 1. Core Financial Management
- **Description:** Transfer between wallets in different currencies, keeping both amounts and the rate.
- **Covers:** Cross-currency transfers
- **Business Value:** Exchanging money records what actually happened, and history never changes later.
- **User Scenario:** Sending 375 SAR to a USD wallet that receives 100 USD: the rate of 3.75 is stored and shown with its date.
- **Functional Requirements:** The user enters the amount leaving and either the amount arriving, from which the rate is derived, or a rate (EP-030, PR #44), from which the arriving amount is worked out and the rate saved as typed.
- **Business Rules:** Both entered amounts are authoritative. The rate is destination divided by source in major units, rounded half away from zero to 6 places, and display only.
- **Financial Impact:** Each wallet moves in its own currency. No income or expense, except an optional fee.
- **Dependencies:** F-01.09, F-01.06
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-001. Backlog: EP-010, EP-030. Other: S04, S05; AT-07; `packages/domain/test/ledger.test.ts`; `packages/domain/test/rate.test.ts`; `apps/web/test/transactions.spec.ts`
- **Acceptance Criteria:** Both amounts and the rate are stored and do not change later. AT-07 passes through the screens once EP-030 ships.
- **Open Questions:** Rate entry merged in PR #44; AT-07 passes in the application, Playwright and Maestro. iOS not tested.

#### F-01.11 Manual exchange rates and combined estimates

- **Feature ID:** F-01.11
- **Feature Name:** Manual exchange rates and combined estimates
- **Module:** 1. Core Financial Management
- **Description:** A table of user-entered rates, used to enter a rate on a transfer and to show labelled combined totals.
- **Covers:** Explicit rates; Currency preferences (rates)
- **Business Value:** Users can see a rough overall total without the app guessing a rate.
- **User Scenario:** A user sets 1 USD = 3.75 SAR. S06 adds "Estimate at your rate of 3.75 (set 3 Nov 2026)".
- **Functional Requirements:** Enter, change and delete one rate per currency against the base currency, with the date it was set (ADR-038). Use a rate on a transfer form. Show combined totals only as labelled estimates, on S06 for now (D3).
- **Business Rules:** No automatic rate fetching (non-goal). A stored transfer rate never changes when the table changes. With no rate, no combined figure appears.
- **Financial Impact:** Display only, apart from rates recorded on transfers.
- **Dependencies:** F-01.10
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-001, ADR-038. Backlog: EP-030. Other: S16, S06; AT-07; `packages/contracts/src/entities/exchangeRate.ts`; `packages/domain/test/fx.test.ts`; `packages/application/test/rates.test.ts`
- **Acceptance Criteria:** AT-07 passes. Changing the table changes no recorded rate. No figure appears without a rate.
- **Open Questions:** Merged in PR #44. Estimates elsewhere than S06 are not built (D3). ADR-038 accepted on 2026-11-08. iOS not tested.

#### F-01.12 Transaction history

- **Feature ID:** F-01.12
- **Feature Name:** Transaction history
- **Module:** 1. Core Financial Management
- **Description:** Browse all transactions and transfers by day, with daily totals.
- **Covers:** Transaction history
- **Business Value:** Users can find and check what they recorded.
- **User Scenario:** A user scrolls to last Tuesday, sees that day's income and expenses, and opens one entry.
- **Functional Requirements:** S03 groups by date, newest first, with stable pagination and empty states. New entries appear at once. S07 shows one wallet's history with running effect, including reversals and neutral rows for newer records.
- **Business Rules:** Transfers are never summed as income or expense. Amounts are in the transaction's currency. Filtering never changes records.
- **Financial Impact:** Read only.
- **Dependencies:** F-01.07, F-01.09
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-018. Backlog: EP-011. Other: S03, S07; `packages/domain/test/history.test.ts`; `packages/application/test/history.test.ts`; `apps/web/test/history.spec.ts`; `apps/mobile/e2e/history.yaml`; `apps/mobile/test/history.test.tsx`
- **Acceptance Criteria:** Pagination, date filters and empty states verified. History reflects offline entries immediately.
- **Open Questions:** None

#### F-01.13 Editing, corrections and voiding

- **Feature ID:** F-01.13
- **Feature Name:** Editing, corrections and voiding
- **Module:** 1. Core Financial Management
- **Description:** Change or remove a recorded transaction or transfer without destroying history.
- **Covers:** Transaction editing and voiding; Corrections
- **Business Value:** People make mistakes and must fix them while the audit trail survives.
- **User Scenario:** A 100 SAR expense should be 80. Saving the edit posts a reversal and a replacement; the balance rises by 20.
- **Functional Requirements:** S05 offers Edit, Duplicate (dated today) and Delete. Delete voids after a confirmation. No undo in R1.
- **Business Rules:** An edit of a ledger field posts REVERSAL and replacement entries atomically; a category or metadata edit posts nothing (ADR-020, F-01.14). Version checks stop stale edits, showing a message and a reload. A voided record stays visible as voided. In open PR #27 (EP-078), an edit cannot move a record to a wallet in another currency, whichever wallets are active or archived; nothing is written, and no amount is converted.
- **Financial Impact:** Balance and reports reflect the new values. Ledger entries are never changed.
- **Dependencies:** F-01.07, F-01.20
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-002, ADR-007. Backlog: EP-010, EP-078. Other: S04, S05; OFFLINE-CHAOS-1; `packages/application/test/walletHistoryAndCurrency.test.ts`; `apps/mobile/e2e/transactions-chaos.yaml`; `apps/web/test/transactions.spec.ts`
- **Acceptance Criteria:** OFFLINE-CHAOS-1 offline part passes: exact entry counts, and balance equals the ledger.
- **Open Questions:** None

#### F-01.14 Metadata edits and record links

- **Feature ID:** F-01.14
- **Feature Name:** Metadata edits and record links
- **Module:** 1. Core Financial Management
- **Description:** Change a category, note or priority with no ledger posting, and link any record to any other.
- **Covers:** Metadata and record links; Category changes without reversal
- **Business Value:** Reversal rows for a note change confuse users, and every later module needs links.
- **User Scenario:** Correcting a category from Food to Household adds no rows to wallet history.
- **Functional Requirements:** Commands `transaction.annotate` and `transfer.annotate`. `record_links` with deterministic ids, a validated and extensible registry of relationship types, and optional percentage or fixed-amount shares. `origin` on new transactions. A save with no changes does nothing: no ledger entry, reversal, version or timestamp change, and no audit event. Genuine metadata edits show "Edited". Earlier metadata values are kept in an append-only `record_revisions` table.
- **Business Rules:** A ledger field change is still a revise. A mixed edit is one revise, and its earlier category and metadata values are kept too. An unchanged date keeps the stored time to the second. Reversal rows from before EP-036 stay. A stored link of a type this app does not know is kept and read-only. On S04, a metadata edit on a record in an archived wallet is still rejected on `main`. The owner decided on 2026-11-06 to allow it, with ledger field changes there still rejected, and to keep moving such a record to an active wallet in the same currency as a reversal and replacement: EP-076 builds it, in an open PR.
- **Financial Impact:** None on balances. Reports move a category's amount at once, with the same totals.
- **Dependencies:** F-01.13
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-020, ADR-028. Backlog: EP-036, EP-076. Other: S04, S05, S07; `docs/architecture/ep-036-plan.md`; `docs/ep-036/verification.md`; `packages/contracts/src/entities/recordLink.ts`; `packages/contracts/src/entities/recordRevision.ts`; `packages/domain/src/ledger/fieldClass.ts`; `packages/domain/test/annotate.test.ts`; `packages/domain/test/recordLinks.test.ts`; `packages/domain/test/uuidV5.test.ts`; `packages/application/test/metadataEdits.test.ts`; `apps/mobile/e2e/transactions-metadata.yaml`; `packages/application/test/archivedWallets.test.ts`; `docs/ep-076/verification.md`
- **Acceptance Criteria:** Changing a category, note or priority adds no ledger entries. OFFLINE-CHAOS-1 still passes. Links are idempotent across retries.
- **Open Questions:** None

#### F-01.15 Capital movements

- **Feature ID:** F-01.15
- **Feature Name:** Capital movements
- **Module:** 1. Core Financial Management
- **Description:** Cash moving without being income or expense: debt principal, and asset and investment trades.
- **Covers:** Capital movements
- **Business Value:** One car purchase must not swamp a month's spending.
- **User Scenario:** Buying a car for 80,000 SAR lowers the wallet by 80,000 with a labelled row. Expenses and budgets do not move.
- **Functional Requirements:** `movements` table, entry types, record, revise and void commands, wallet history labels and "in use" support. No module screens.
- **Business Rules:** One entry per movement with `affectsBalance` true and `inReports` false. Direction comes from the purpose. Running costs stay expenses.
- **Financial Impact:** Moves balances and net cash flow. Never touches income, expense, budgets or category totals.
- **Dependencies:** F-16.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-019, ADR-004. Backlog: EP-035. Other: S07; `docs/architecture/ep-035-plan.md`; `docs/ep-035/verification.md`; `packages/contracts/src/entities/movement.ts`; `packages/domain/test/movements.test.ts`; `packages/application/test/movements.test.ts`; `apps/mobile/e2e/upgrade/verify-after-chaos.yaml`
- **Acceptance Criteria:** A movement changes the balance by its amount and never changes reports, including after revise, void and retry. Existing ledger rows are unchanged by the migration.
- **Open Questions:** No screen creates a movement yet; modules add them. Writing a movement to the encrypted database on a device stays unverified until a module exists. iOS not tested.

#### F-01.16 Refunds linked to an expense

- **Feature ID:** F-01.16
- **Feature Name:** Refunds linked to an expense
- **Module:** 1. Core Financial Management
- **Description:** Full, partial and multiple partial refunds against one expense, including across currencies.
- **Covers:** Refunds; Multiple partial refunds; Cross-currency refunds; Refund history; Refund editing and reversal
- **Business Value:** Returned money must lower spending, not count as income.
- **User Scenario:** A 300 SAR jacket gets a 100 SAR partial refund, then 50 more. S05 shows 150 refunded and 150 refundable. The wallet rises by 150.
- **Functional Requirements:** Refund action on S05. `refunds` table, `REFUND` entry, record, revise and void commands. S05 lists refunds and the refundable amount. S03 and S07 show labelled rows.
- **Business Rules:** Applied amounts cannot exceed the original. Not dated before the original. Copies the original's flags. Across currencies, both amounts or an explicit rate are required, never inferred. While refunds are active the original cannot be voided, change kind or flags, or fall below the refunded total. Financed purchases use ADR-021 instead.
- **Financial Impact:** Wallet up by the wallet amount. Net expenses down by the applied amount in the refund's month. Income unchanged.
- **Dependencies:** F-01.15, F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-025, ADR-006, ADR-001. Backlog: EP-063. Other: S03, S05, S07; INV-D19 to INV-D22
- **Acceptance Criteria:** Balances equal the ledger through full, partial and multiple refunds. An excessive or duplicate refund is rejected and changes nothing. Voiding restores every figure.
- **Open Questions:** None. Built in EP-063 (PR #34, 2026-11-06; plan approved 2026-11-06), on web and Android.

#### F-01.17 Unlinked refunds

- **Feature ID:** F-01.17
- **Feature Name:** Unlinked refunds
- **Module:** 1. Core Financial Management
- **Description:** A refund when the original expense is not in the app.
- **Covers:** Refund without an original transaction
- **Business Value:** Purchases made before using the app can still be refunded correctly.
- **User Scenario:** A 200 SAR refund arrives for a laptop bought last year. The user records it under Electronics, marked unlinked.
- **Functional Requirements:** Requires wallet, category, amount and date; description or reference optional. Clearly marked unlinked. Can be linked later.
- **Business Rules:** Never income. No cap until linked. Linking posts nothing and applies the cap then; it fails if flags differ, or currencies differ without an applied amount or rate. The refund keeps its month, and reports regroup to the original's category.
- **Financial Impact:** Wallet up. The category's net expenses and any matching budget go down in the refund's month. Income unchanged.
- **Dependencies:** F-01.16
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-025. Backlog: EP-063. Other: S03, S05, S07; INV-D21
- **Acceptance Criteria:** An unlinked refund reduces net expenses and the budget in its month. Linking adds no ledger entry and leaves balances unchanged.
- **Open Questions:** None Built in EP-063 (PR #34).

#### F-01.18 Transfer-fee refunds

- **Feature ID:** F-01.18
- **Feature Name:** Transfer-fee refunds
- **Module:** 1. Core Financial Management
- **Description:** Full or partial refund of a transfer's fee.
- **Covers:** Transfer-fee refunds
- **Business Value:** Banks sometimes return a fee, and the audit trail must stay complete.
- **User Scenario:** A 5 SAR fee is refunded. "Fees & charges" falls by 5 in that month, and the transfer itself is untouched.
- **Functional Requirements:** Refund action on the fee. A transfer with active fee refunds offers only a confirmed controlled reversal.
- **Business Rules:** Capped at the fee. `transfer.voidWithFeeRefunds` voids the fee refunds and the transfer atomically, with one idempotency key, after showing the effect. The fee cannot fall below the refunded total.
- **Financial Impact:** As F-01.16. Transfer legs are unaffected.
- **Dependencies:** F-01.16, F-01.09
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-025, ADR-003. Backlog: EP-063. Other: S05
- **Acceptance Criteria:** A fee refund above the fee is rejected. A plain void is blocked while refunds are active. The controlled reversal restores all figures.
- **Open Questions:** None Built in EP-063 (PR #34).

#### F-01.19 Gross, refund and net expense reporting

- **Feature ID:** F-01.19
- **Feature Name:** Gross, refund and net expense reporting
- **Module:** 1. Core Financial Management
- **Description:** Reports show gross expenses, refunds and net expenses separately, and allow negative net.
- **Covers:** Accurate income and expense reporting; Negative net expenses
- **Business Value:** A month with a big refund must read honestly and keep annual totals right.
- **User Scenario:** November: 400 expenses, 1,000 refunded. Net expenses are -600. The budget shows 0% used, with spent -600 still visible.
- **Functional Requirements:** S02, S08, S10 and drill-downs use one domain function for gross, refunds and net.
- **Business Rules:** Net = gross minus refunds, per currency, by the refund's month. No clamping or carry-over. Displayed utilization stops at 0%, with amounts unchanged. Remaining may exceed the limit. Today budgets have no refund logic, although ADR-006 requires it.
- **Financial Impact:** Operating savings = operating income minus net operating expenses. Annual totals keep actual figures.
- **Dependencies:** F-01.16, F-15.11
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-025, ADR-006, ADR-024. Backlog: EP-063, EP-049. Other: S02, S08, S10; INV-D19
- **Acceptance Criteria:** Worked examples match across months and currencies, including a negative month. S02, S08 and S10 agree.
- **Open Questions:** None Built in EP-063 (PR #34) and EP-049 (PR #43).

#### F-01.20 Financial ledger

- **Feature ID:** F-01.20
- **Feature Name:** Financial ledger
- **Module:** 1. Core Financial Management
- **Description:** An immutable record of every balance change, from which all balances are derived.
- **Covers:** Financial ledger; Immutable financial ledger
- **Business Value:** Users and the app can always explain a balance.
- **User Scenario:** Any balance can be rebuilt from its entries, and an edit shows as a reversal plus a replacement.
- **Functional Requirements:** Entries are written atomically with their record. Every command has an idempotency key. The balance is the sum of balance-affecting entries.
- **Business Rules:** Updates and deletes are blocked by SQLite triggers and the store API. Unknown entry types still count in balances (ADR-018). A posting function runs in the pure domain layer.
- **Financial Impact:** The source of truth for every wallet balance.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-002, ADR-007, ADR-018. Backlog: EP-003, EP-006, EP-034. Other: `packages/contracts/src/entities/ledgerEntry.ts`; `packages/domain/test/ledgerInvariants.test.ts`; `packages/data-access/test/sqlite.test.ts`; `packages/contracts/test/contracts.test.ts`
- **Acceptance Criteria:** Invariants hold across 500 generated command sequences. Updating or deleting an entry fails at the database level.
- **Open Questions:** None

#### F-01.21 Balance reconciliation

- **Feature ID:** F-01.21
- **Feature Name:** Balance reconciliation
- **Module:** 1. Core Financial Management
- **Description:** Every displayed balance and period total agrees with the ledger.
- **Covers:** Accurate wallet balances; Financial reporting and reconciliation; Balance reconciliation
- **Business Value:** Trust: the number on screen is always explainable.
- **User Scenario:** S02's closing balance minus its opening balance equals the sum of that period's ledger entries.
- **Functional Requirements:** S02 opening, closing, income and expense reconcile for a chosen range. Cash-flow reconciliation by class arrives with F-01.22.
- **Business Rules:** Income and expense come from transactions passing `countsInReports`, and balances from ledger entries.
- **Financial Impact:** Checks only; nothing posts.
- **Dependencies:** F-01.20
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-002, ADR-024. Backlog: EP-012, EP-049. Other: S02, S06; INV-D2, INV-D13; `packages/domain/test/dashboard.test.ts`; `packages/application/test/dashboard.test.ts`
- **Acceptance Criteria:** Aggregates reconcile with the ledger for any chosen range. INV-D2 and INV-D13 pass once EP-049 ships.
- **Open Questions:** None Cash-flow reconciliation by class built in EP-049 (PR #43).

#### F-01.22 Cash-flow classification

- **Feature ID:** F-01.22
- **Feature Name:** Cash-flow classification
- **Module:** 1. Core Financial Management
- **Description:** Every ledger entry falls in exactly one class: operating, transfer, capital, opening, adjustment or other.
- **Covers:** Cash-flow classification
- **Business Value:** Users can see where money went without capital items distorting spending.
- **User Scenario:** A month shows operating savings of 2,000 and net cash flow of -48,000, because a 50,000 car purchase is shown on its own line.
- **Functional Requirements:** `cashFlowClassOf(entry)` and `cashFlow(...)` in the domain, with totals per class. Refund entries are operating.
- **Business Rules:** Classes for a period sum to closing minus opening. A reversal takes its source's class. Unknown types go to other.
- **Financial Impact:** Reporting only.
- **Dependencies:** F-01.15, F-01.16, F-15.11
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024, ADR-025. Backlog: EP-049. Other: `docs/architecture/dashboard-architecture.md`; INV-D1, INV-D2, INV-D3; `packages/domain/test/analytics.test.ts`
- **Acceptance Criteria:** Every entry has exactly one class and the classes sum to closing minus opening, over generated sequences.
- **Open Questions:** None. Batch 3 (PR #43, on `main`) adds `cashFlowClassOf` and `cashFlow` in `packages/domain/src/analytics.ts`.

### Module 2: Categories and Budgets

#### F-02.01 Main categories and subcategories

- **Feature ID:** F-02.01
- **Feature Name:** Main categories and subcategories
- **Module:** 2. Categories and Budgets
- **Description:** A two-level hierarchy. A transaction uses one category, either main or sub.
- **Covers:** Main categories; Subcategories
- **Business Value:** Users can be as detailed as they like and still get clean totals.
- **User Scenario:** "Food" holds "Restaurants" and "Groceries". An expense under Restaurants also counts in Food's total.
- **Functional Requirements:** S04 picks a main category, then an optional subcategory. History shows "Main › Sub".
- **Business Rules:** Exactly two levels. Subcategories inherit the parent's type. Names are unique, ignoring case, within a kind and parent. The main category is derived, never stored twice.
- **Financial Impact:** Decides which category and budget totals an expense counts in.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-017. Backlog: EP-007, EP-015. Other: S04, S11; `packages/contracts/src/entities/category.ts`; `packages/domain/test/categories.test.ts`; `apps/web/test/categories.spec.ts`
- **Acceptance Criteria:** A third level and duplicates are rejected. Roll-ups count each transaction once.
- **Open Questions:** None

#### F-02.02 Income and expense categories with defaults

- **Feature ID:** F-02.02
- **Feature Name:** Income and expense categories with defaults
- **Module:** 2. Categories and Budgets
- **Description:** Separate income and expense category lists, seeded with defaults in English and Arabic.
- **Covers:** Income and expense categories
- **Business Value:** A new user can start at once, in their language.
- **User Scenario:** On first use there are 16 expense and 5 income categories, and the labels follow the app language until renamed.
- **Functional Requirements:** Seeded at profile creation. Built-in categories store a seed key.
- **Business Rules:** "Fees & charges" is the transfer-fee category. No refunds category: refunds follow their expense (ADR-025). A category must match the transaction type.
- **Financial Impact:** None directly.
- **Dependencies:** F-02.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-017. Backlog: EP-007. Other: `packages/contracts/src/entities/defaultCategories.ts`; `packages/application/test/categories.test.ts`
- **Acceptance Criteria:** Defaults appear on first use in both languages, and a renamed one keeps its name.
- **Open Questions:** None

#### F-02.03 Category management

- **Feature ID:** F-02.03
- **Feature Name:** Category management
- **Module:** 2. Categories and Budgets
- **Description:** Create, rename, reorder, move and style categories.
- **Covers:** Category management; User-defined main categories; User-defined subcategories
- **Business Value:** Categories should fit each person's life.
- **User Scenario:** A user adds "Pets" with a subcategory "Vet", then moves "Vet" under "Health" with a warning that past reports regroup.
- **Functional Requirements:** S11 lists both levels with search, icon, color, reorder and move.
- **Business Rules:** A main category with subcategories cannot become a subcategory. Moving regroups past reports and never changes ledger entries. Custom categories have one name, in the language typed.
- **Financial Impact:** Reports regroup; totals stay the same.
- **Dependencies:** F-02.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-017. Backlog: EP-015. Other: S11; `apps/web/test/categories.spec.ts`; `apps/mobile/test/categories.test.tsx`; `apps/mobile/e2e/categories-templates.yaml`
- **Acceptance Criteria:** All actions work offline and pass axe checks in English and Arabic.
- **Open Questions:** None

#### F-02.04 Category archiving and historical preservation

- **Feature ID:** F-02.04
- **Feature Name:** Category archiving and historical preservation
- **Module:** 2. Categories and Budgets
- **Description:** Retire a category without losing its history.
- **Covers:** Category archiving; Safe category archival and historical preservation
- **Business Value:** Old transactions stay readable after a category is no longer needed.
- **User Scenario:** A user archives "Gym". Old gym expenses still show "Gym", but it is not offered for new ones.
- **Functional Requirements:** Archive and restore in S11. Archiving a main category hides its subcategories from pickers. Delete works only for unused categories.
- **Business Rules:** A category in use can only be archived in R1. Moving its transactions to another category is a later item. A subcategory waits for an archived parent to be restored.
- **Financial Impact:** None; history and reports keep the original category.
- **Dependencies:** F-02.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-017. Backlog: EP-015. Other: S11; `packages/application/test/categories.test.ts`; `packages/domain/test/categories.test.ts`
- **Acceptance Criteria:** Archived categories remain readable and absent from pickers. A used category cannot be deleted.
- **Open Questions:** None

#### F-02.05 Monthly budgets

- **Feature ID:** F-02.05
- **Feature Name:** Monthly budgets
- **Module:** 2. Categories and Budgets
- **Description:** Spending limits per calendar month over one or more expense categories.
- **Covers:** Monthly budgets; Category-based budgets
- **Business Value:** Users plan spending and see when they are close to the limit.
- **User Scenario:** A 1,000 SAR "Food" budget with 850 SAR spent shows 85%, "Approaching".
- **Functional Requirements:** S08 overview by month, S09 create and edit, with a warning for overlaps.
- **Business Rules:** Calendar month, no rollover, no wallet scope. Only expenses in the budget's currency count. A category is listed directly in only one active budget. Editing a limit applies to past months too.
- **Financial Impact:** Reads transactions only and never changes them.
- **Dependencies:** F-02.01, F-01.07
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-006, ADR-017. Backlog: EP-013. Other: S08, S09; AT-05; `packages/contracts/src/entities/budget.ts`; `packages/domain/test/budgets.test.ts`; `apps/web/test/budgets.spec.ts`; `apps/mobile/e2e/budgets-at05.yaml`; `apps/mobile/test/budgets.test.tsx`; `packages/application/test/budgets.test.ts`
- **Acceptance Criteria:** AT-05 passes: a 1,000 SAR budget with 850 SAR eligible spend shows 85%.
- **Open Questions:** None

#### F-02.06 Budget utilization and budget versus actual

- **Feature ID:** F-02.06
- **Feature Name:** Budget utilization and budget versus actual
- **Module:** 2. Categories and Budgets
- **Description:** Shows spent, remaining, utilization and status for each budget.
- **Covers:** Budget utilization; Budget versus actual reporting
- **Business Value:** A clear signal of where the user stands.
- **User Scenario:** A user compares October and November on S08, and taps a budget to see its transactions.
- **Functional Requirements:** Status is on track, approaching from 80%, exceeded from 100%. Tap through to filtered S03. Thresholds become a setting in EP-024.
- **Business Rules:** Spent uses `countsInReports`. Refund netting is required by ADR-006 and not yet built (F-01.19). Once built, displayed utilization stops at 0%.
- **Financial Impact:** Display only.
- **Dependencies:** F-02.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-006, ADR-025. Backlog: EP-013, EP-063. Other: S08; `packages/domain/test/budgets.test.ts`
- **Acceptance Criteria:** Figures match S03 for the same filters.
- **Open Questions:** None

#### F-02.07 Category aggregation and reports

- **Feature ID:** F-02.07
- **Feature Name:** Category aggregation and reports
- **Module:** 2. Categories and Budgets
- **Description:** Main-category totals include their subcategories, with no double counting.
- **Covers:** Category aggregation; Parent-category aggregation; No double-counting between parent and child; Category-based reports
- **Business Value:** Totals can be trusted at any level of detail.
- **User Scenario:** Direct 500 + sub 300 + sub 100 + sub 200 = 1,100 in the main category's total.
- **Functional Requirements:** `rollUpByCategory` serves S02 and S10. A filter on a main category includes its subcategories.
- **Business Rules:** A main total is direct plus subcategories, each transaction once. A subcategory's total is its own only. Currencies stay apart, and voided and not-in-reports entries are skipped.
- **Financial Impact:** Reporting only.
- **Dependencies:** F-02.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-017. Backlog: EP-012, EP-014, EP-015. Other: S02, S10; `packages/domain/test/categories.test.ts`; `packages/domain/test/statistics.test.ts`
- **Acceptance Criteria:** Roll-ups reconcile with transaction queries for the same period.
- **Open Questions:** None

#### F-02.08 Nested and overlapping budgets

- **Feature ID:** F-02.08
- **Feature Name:** Nested and overlapping budgets
- **Module:** 2. Categories and Budgets
- **Description:** A main-category budget and a subcategory budget can coexist, with no double counting.
- **Covers:** Budget overlap handling
- **Business Value:** Users can limit "Food" overall and "Restaurants" inside it.
- **User Scenario:** Food 2,000 and Restaurants 500: total budgeted is 2,000, not 2,500.
- **Functional Requirements:** S09 warns about overlaps. S08 marks nested budgets.
- **Business Rules:** "Total budgeted" counts main-category budgets, plus a subcategory budget only if its main has none.
- **Financial Impact:** Display only.
- **Dependencies:** F-02.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-006, ADR-017. Backlog: EP-013. Other: S08, S09; `packages/domain/test/budgets.test.ts`
- **Acceptance Criteria:** Nested budgets never add to totals.
- **Open Questions:** None

#### F-02.09 Savings goals

- **Feature ID:** F-02.09
- **Feature Name:** Savings goals
- **Module:** 2. Categories and Budgets
- **Description:** A goal with a target amount, a currency and an optional date, and its progress.
- **Covers:** Savings goals
- **Business Value:** Saving for something specific is easier to keep up when progress is visible.
- **User Scenario:** A user saving 5,000 for a trip sees 60% reached, from the wallet set aside for it.
- **Functional Requirements:** Progress from the balances of chosen wallets, or from amounts the user sets aside by hand. Built (EP-095, PR #69): S28 under More and a Home Goals card; one source per goal, fixed once saved; wallets in the goal's currency only, each backing one active goal; set-aside entries add or take back, never below zero; the monthly need with a target date; complete, reopen and delete. Synced as settings records, in backups (format 4), never in CSV.
- **Business Rules:** A goal only tracks: it never posts, and never counts as income or expense. Deleting a goal changes no balance.
- **Financial Impact:** None. Display only.
- **Dependencies:** F-01.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-041. Backlog: EP-095. Other: S28, docs/architecture/ep-095-plan.md, docs/architecture/roadmap-draft-2026-11-15.md
- **Acceptance Criteria:** Progress equals the chosen wallets' balances or the set-aside total; deleting a goal changes no balance; goals sync like other settings records.
- **Open Questions:** None. How progress is counted is settled in ADR-041 (accepted 2026-11-19).

### Module 3: Transaction Templates

#### F-03.01 Create templates

- **Feature ID:** F-03.01
- **Feature Name:** Create templates
- **Module:** 3. Transaction Templates
- **Description:** Save reusable transaction defaults on a dedicated screen.
- **Covers:** Create templates
- **Business Value:** Regular purchases take seconds to record.
- **User Scenario:** A user creates "Morning coffee", 15 SAR, Cash, Food.
- **Functional Requirements:** S13 holds title, type, amount, wallets, category, priority, note, balance exclusion and fee. Only the title and type are required.
- **Business Rules:** Title 1-80 characters. A template is never a posting. Transfer-only fields apply to transfers. Merchant and tags join when those modules exist.
- **Financial Impact:** None.
- **Dependencies:** F-02.01, F-01.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-017. Backlog: EP-015. Other: S13; `packages/contracts/src/entities/template.ts`; `packages/application/test/templates.test.ts`
- **Acceptance Criteria:** Templates save offline and validate their fields.
- **Open Questions:** None

#### F-03.02 Save a transaction as a template

- **Feature ID:** F-03.02
- **Feature Name:** Save a transaction as a template
- **Module:** 3. Transaction Templates
- **Description:** Turn the S04 form into a template.
- **Covers:** Save transactions as templates
- **Business Value:** No retyping when a purchase becomes routine.
- **User Scenario:** After entering a phone bill, a user taps "Save as template".
- **Functional Requirements:** The action stores the form's defaults, including a subcategory, and never posts.
- **Business Rules:** The date is not stored (FR-005).
- **Financial Impact:** None.
- **Dependencies:** F-03.01, F-01.07
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: None. Backlog: EP-015. Other: S04; `packages/application/test/templates.test.ts`; `apps/web/test/templates.spec.ts`
- **Acceptance Criteria:** Saving a template creates no transaction and copies no date.
- **Open Questions:** None

#### F-03.03 Add a transaction from a template

- **Feature ID:** F-03.03
- **Feature Name:** Add a transaction from a template
- **Module:** 3. Transaction Templates
- **Description:** Fill S04 from a template, then change anything before saving.
- **Covers:** Add transactions from templates; Template selection never posts until confirmed
- **Business Value:** Speed, without losing control.
- **User Scenario:** Choosing "Morning coffee" fills the form dated now. The user changes 15 to 18 and saves.
- **Functional Requirements:** "Add from template" on S04, and "Use" on S12. An archived wallet or category asks for a replacement.
- **Business Rules:** Nothing posts until the user saves. The date defaults to now. One save makes one transaction.
- **Financial Impact:** None until saved; then as F-01.07.
- **Dependencies:** F-03.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-017. Backlog: EP-015. Other: S04, S12; `packages/application/test/templates.test.ts`; `apps/web/test/templates.spec.ts`
- **Acceptance Criteria:** Template prefill never posts without confirmation. A used template creates one transaction, dated now unless changed.
- **Open Questions:** None

#### F-03.04 Edit, duplicate and delete templates

- **Feature ID:** F-03.04
- **Feature Name:** Edit, duplicate and delete templates
- **Module:** 3. Transaction Templates
- **Description:** Maintain templates without touching past transactions.
- **Covers:** Edit and duplicate templates; Delete templates
- **Business Value:** Templates stay current and history stays true.
- **User Scenario:** Coffee goes up to 18 SAR. Editing the template leaves earlier coffee expenses unchanged.
- **Functional Requirements:** Edit and duplicate on S12 and S13. Delete with confirmation; it leaves a tombstone.
- **Business Rules:** Editing or deleting never changes transactions made from a template.
- **Financial Impact:** None.
- **Dependencies:** F-03.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: None. Backlog: EP-015. Other: S12, S13; `packages/application/test/templates.test.ts`; `apps/mobile/test/templates.test.tsx`
- **Acceptance Criteria:** Past transactions are unchanged after a template is edited or deleted.
- **Open Questions:** None

#### F-03.05 Template search, sort and type filter

- **Feature ID:** F-03.05
- **Feature Name:** Template search, sort and type filter
- **Module:** 3. Transaction Templates
- **Description:** Find templates quickly.
- **Covers:** Organize templates for quick access
- **Business Value:** Quick access once there are many templates.
- **User Scenario:** Typing "rent" finds the right one; sorting by recent use puts favourites near the top.
- **Functional Requirements:** S12 searches title and note, filters by type and sorts by name or recent use.
- **Business Rules:** Filtering never changes records.
- **Financial Impact:** None.
- **Dependencies:** F-03.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: None. Backlog: EP-015. Other: S12; `packages/application/test/templates.test.ts`
- **Acceptance Criteria:** Search, sort and filter work offline and pass axe checks.
- **Open Questions:** None

#### F-03.06 Template archive and favourites

- **Feature ID:** F-03.06
- **Feature Name:** Template archive and favourites
- **Module:** 3. Transaction Templates
- **Description:** Retire a template without deleting it, and pin favourites.
- **Covers:** Delete or archive templates; Quick access and favourites
- **Business Value:** A tidy list as templates pile up.
- **User Scenario:** A user archives a seasonal template and pins "Rent".
- **Functional Requirements:** Archive, restore and a favourite flag. Favourites sort first.
- **Business Rules:** Archived templates are hidden from S04. No transaction changes.
- **Financial Impact:** None.
- **Dependencies:** F-03.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: None. Backlog: EP-065. Other: S12
- **Acceptance Criteria:** An archived template is hidden from S04 and can be restored. Favourites sort first.
- **Open Questions:** None

### Module 4: Recurring Transactions

#### F-04.01 Recurrence schedules

- **Feature ID:** F-04.01
- **Feature Name:** Recurrence schedules
- **Module:** 4. Recurring Transactions
- **Description:** Rules that repeat daily, weekly on chosen days, monthly on a day, yearly, or every N units.
- **Covers:** Daily recurrence; Weekly recurrence; Monthly recurrence; Custom recurrence intervals; Yearly recurrence
- **Business Value:** Rent, salary and subscriptions happen by themselves in the record.
- **User Scenario:** "Every month on the 31st" falls on 28 February and 31 March.
- **Functional Requirements:** The S20 editor chooses frequency and interval. The engine computes occurrences.
- **Business Rules:** A day missing from a month falls on the last day of that month. Occurrences are dated on the scheduled local date at 09:00 in the rule's zone.
- **Financial Impact:** None until an occurrence posts.
- **Dependencies:** F-01.14, F-01.07
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-016. Backlog: EP-018. Other: S20
- **Acceptance Criteria:** Generated dates match worked examples, including month ends and leap years.
- **Open Questions:** None. On `main` since PR #41 (screens) and PR #39 (engine, storage and use cases); iOS not tested.

#### F-04.02 Start date, end date and occurrence limits

- **Feature ID:** F-04.02
- **Feature Name:** Start date, end date and occurrence limits
- **Module:** 4. Recurring Transactions
- **Description:** Set when a rule starts and whether it ends.
- **Covers:** Start and end dates; Occurrence limits; Unlimited recurrence
- **Business Value:** Fixed-term plans stop by themselves.
- **User Scenario:** A gym plan runs 12 times from January, then shows as Completed.
- **Functional Requirements:** Start date plus no end, an end date, or an occurrence count.
- **Business Rules:** A rule's time zone is the profile's at creation (ADR-005).
- **Financial Impact:** None directly.
- **Dependencies:** F-04.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-016. Backlog: EP-018. Other: S20
- **Acceptance Criteria:** A rule generates exactly the expected occurrences and then stops.
- **Open Questions:** None. On `main` since PR #41 (screens) and PR #39 (engine, storage and use cases); iOS not tested.

#### F-04.03 Recurring income, expenses and transfers

- **Feature ID:** F-04.03
- **Feature Name:** Recurring income, expenses and transfers
- **Module:** 4. Recurring Transactions
- **Description:** Rules hold full transaction defaults, for any transaction type.
- **Covers:** Recurring income; Recurring expenses; Recurring transfers
- **Business Value:** Salary and standing orders are recorded too.
- **User Scenario:** Salary on the 25th, and a standing order to savings on the 26th.
- **Functional Requirements:** The same fields as a template. Archived categories ask for a replacement when used.
- **Business Rules:** A same-currency transfer may be automatic. A cross-currency one is confirm-first, with the arriving amount entered at confirmation. A rule cannot post to a debt (ADR-021).
- **Financial Impact:** Each posted occurrence behaves as an ordinary transaction or transfer.
- **Dependencies:** F-04.01, F-01.09
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-016, ADR-021. Backlog: EP-018. Other: S20
- **Acceptance Criteria:** Posted occurrences affect balances and reports exactly once.
- **Open Questions:** None. On `main` since PR #41 (screens) and PR #39 (engine, storage and use cases); iOS not tested.

#### F-04.04 Automatic and confirm-first posting with catch-up

- **Feature ID:** F-04.04
- **Feature Name:** Automatic and confirm-first posting with catch-up
- **Module:** 4. Recurring Transactions
- **Description:** Each rule either posts by itself or waits for the user, and catches up on app open.
- **Covers:** Automatic and confirm-first posting; Automatic or user-confirmed posting; Correct offline behavior
- **Business Value:** The user controls how much happens without them, with no background task needed.
- **User Scenario:** After two weeks away, a daily rule shows a summary of 14 posted entries, each on its own date.
- **Functional Requirements:** Confirm-first is the default. Confirm, edit or skip each pending occurrence. Due occurrences reconcile when the app becomes active and on a timer while open. All of this works offline.
- **Business Rules:** A pending occurrence is not a transaction. Automatic catch-up posts at most 50 per rule, then switches that rule to confirm-first.
- **Financial Impact:** Pending occurrences affect no balance, budget or report. Posted ones count exactly once.
- **Dependencies:** F-04.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-016. Backlog: EP-018. Other: S20; INV-D11
- **Acceptance Criteria:** Generation is idempotent across retries. Pending occurrences never affect balances or reports until confirmed.
- **Open Questions:** None. On `main` since PR #41 (screens) and PR #39 (engine, storage and use cases); iOS not tested.

#### F-04.05 Pause, resume, skip and stop

- **Feature ID:** F-04.05
- **Feature Name:** Pause, resume, skip and stop
- **Module:** 4. Recurring Transactions
- **Description:** Control a rule without losing its history.
- **Covers:** Pausing recurring rules; Resuming recurring rules; Permanently stopping; Skip; Duplicate rule
- **Business Value:** Life changes, and history must survive.
- **User Scenario:** Pausing a gym plan for the summer, then resuming: skipped dates are not generated.
- **Functional Requirements:** S20 actions: pause, resume, skip next, stop, duplicate, delete the definition with confirmation.
- **Business Rules:** Pausing keeps configuration and history. Resuming continues from the next scheduled date. Stopping or deleting never touches posted transactions.
- **Financial Impact:** None on posted entries.
- **Dependencies:** F-04.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-016. Backlog: EP-018. Other: S20
- **Acceptance Criteria:** Dates during a pause never generate. Posted transactions survive stop and delete.
- **Open Questions:** None. On `main` since PR #41 (screens) and PR #39 (engine, storage and use cases); iOS not tested.

#### F-04.06 Edit future occurrences

- **Feature ID:** F-04.06
- **Feature Name:** Edit future occurrences
- **Module:** 4. Recurring Transactions
- **Description:** Change a rule from a chosen date onward.
- **Covers:** Edit future occurrences
- **Business Value:** A rent increase should not rewrite last year.
- **User Scenario:** Rent rises from 3,000 to 3,200 from January. Earlier entries stay 3,000.
- **Functional Requirements:** Rule versions with an effective date.
- **Business Rules:** Already posted occurrences stay ordinary transactions and change only if the user edits them. A rule edited on two devices is a conflict.
- **Financial Impact:** Only future occurrences change.
- **Dependencies:** F-04.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-016. Backlog: EP-018. Other: S20
- **Acceptance Criteria:** Editing from a date leaves earlier posted transactions identical.
- **Open Questions:** None. On `main` since PR #41 (screens) and PR #39 (engine, storage and use cases); iOS not tested.

#### F-04.07 Recurring transactions screen

- **Feature ID:** F-04.07
- **Feature Name:** Recurring transactions screen
- **Module:** 4. Recurring Transactions
- **Description:** A dedicated screen listing rules with their status and history.
- **Covers:** Dedicated recurring transaction screen; Viewing recurring transactions
- **Business Value:** One place to see every commitment.
- **User Scenario:** A user filters to Paused and opens a rule to see what it has posted.
- **Functional Requirements:** S20 shows name, amount, category, wallet, frequency, next and last date, remaining count, status (Active, Paused, Completed, Cancelled) and mode. Filters, search and sort. No route exists yet.
- **Business Rules:** Rules are kept distinct from posted transactions. `navigation.ts` still labels S20 "Later", to be fixed in EP-018.
- **Financial Impact:** Read only.
- **Dependencies:** F-04.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-016. Backlog: EP-018. Other: S20; `packages/ui/src/navigation.ts`
- **Acceptance Criteria:** S20 lists and filters rules in both languages, offline, passing axe checks.
- **Open Questions:** None. On `main` since PR #41 (screens) and PR #39 (engine, storage and use cases); iOS not tested.

#### F-04.08 Upcoming recurring transactions

- **Feature ID:** F-04.08
- **Feature Name:** Upcoming recurring transactions
- **Module:** 4. Recurring Transactions
- **Description:** A view of scheduled occurrences, with expected income and expenses.
- **Covers:** Upcoming recurring transactions; Upcoming recurrence schedules
- **Business Value:** Users see what is coming before it hits.
- **User Scenario:** The next 7 days show 3,000 rent and one overdue pending bill.
- **Functional Requirements:** 7 and 30 days, custom range, overdue pending, expected totals.
- **Business Rules:** Upcoming amounts never count as actual transactions.
- **Financial Impact:** None; expected amounts stay separate.
- **Dependencies:** F-04.04
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-016. Backlog: EP-032. Other: S20; INV-D11
- **Acceptance Criteria:** Upcoming totals match the rules' scheduled occurrences and never count as actual.
- **Open Questions:** None. On `main` since PR #41 (screens) and PR #39 (engine, storage and use cases); iOS not tested.

#### F-04.09 Template integration

- **Feature ID:** F-04.09
- **Feature Name:** Template integration
- **Module:** 4. Recurring Transactions
- **Description:** Make a rule from S04, S05 or a template.
- **Covers:** Template integration; Recurring transaction templates; Templates linked to recurring rules; Make Recurring
- **Business Value:** A habit becomes a rule in one step.
- **User Scenario:** "Make recurring" on the "Internet bill" template creates a monthly rule.
- **Functional Requirements:** "Make recurring" on S04, S05 and S12. An optional `sourceTemplateId` records the origin.
- **Business Rules:** The rule copies defaults once. Editing or deleting the template never changes the rule or what it posted.
- **Financial Impact:** None directly.
- **Dependencies:** F-04.01, F-03.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-016, ADR-027. Backlog: EP-032, EP-018. Other: S04, S05, S12, S20
- **Acceptance Criteria:** A rule keeps working after its template is edited or deleted.
- **Open Questions:** None. On `main` since PR #41 (screens) and PR #39 (engine, storage and use cases); iOS not tested.

#### F-04.10 Duplicate prevention across devices

- **Feature ID:** F-04.10
- **Feature Name:** Duplicate prevention across devices
- **Module:** 4. Recurring Transactions
- **Description:** The same occurrence can never post twice, on any device or retry.
- **Covers:** Duplicate prevention across devices; Prevention of duplicate postings; Synchronization
- **Business Value:** Doubled rent would destroy trust.
- **User Scenario:** Two offline phones both post May's rent. After sync there is one transaction, one ledger entry and the right balance.
- **Functional Requirements:** Occurrence id, transaction id, idempotency key and ledger entry ids are derived from (rule id, scheduled date). Rules, versions and occurrences are in the first cloud schema.
- **Business Rules:** The server answers a second copy with IDEMPOTENCY_REPLAY. Different confirmed values are a conflict for review. Timestamps and device id are not compared.
- **Financial Impact:** Guarantees exactly one posting.
- **Dependencies:** F-04.04, F-16.08, F-16.10
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-016, ADR-027, ADR-007. Backlog: EP-018, EP-019, EP-021. Other: AT-03
- **Acceptance Criteria:** Two devices converge with identical entries after repeated reconnects.
- **Open Questions:** None. On `main` since PR #39 and PR #41 on one device, and across devices since EP-021 (PR #49 and PR #50): a second device's identical occurrence is a replay (DECISIONS, 2026-11-14).

#### F-04.11 Reminders, calendar and pause until a date

- **Feature ID:** F-04.11
- **Feature Name:** Reminders, calendar and pause until a date
- **Module:** 4. Recurring Transactions
- **Description:** Optional local reminders before occurrences, a calendar view, and a pause that ends by itself.
- **Covers:** Reminders; Calendar view; Pause until a date
- **Business Value:** A nudge before a bill is due.
- **User Scenario:** A reminder arrives two days before rent. A user pauses a subscription until 1 March.
- **Functional Requirements:** Local notifications on Android; on web, shown while a tab of the app is open (ADR-043, D1, 2026-11-29). A reminder per rule, off by default: on the day, or 1, 2, 3 or 7 days before, at the rule's time. A calendar tab on S20, 12 months back to 366 days ahead, following the start-of-week setting. A pause with a date resumes from the next scheduled date on or after it.
- **Business Rules:** A reminder only reminds: it never posts and never shows an amount. No reminder for skipped, cancelled or posted occurrences, or a stopped rule; a paused rule reminds only from its date to resume. No overdue notices (D4). `expo-notifications` 58.1.10 approved (D9). The device switch is a device setting.
- **Financial Impact:** None.
- **Dependencies:** F-04.08, F-16.07
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-027, ADR-043. Backlog: EP-033. Other: S20, S15, S16
- **Acceptance Criteria:** Reminders fire offline on Android, and on web while a tab is open. A dated pause resumes correctly with no missed dates generated.
- **Open Questions:** None. Default timing settled by D3 (off, "1 day before" preselected) and overdue notices by D4 (none), 2026-11-29.

### Module 5: Banking and Cards

#### F-05.01 Bank account information

- **Feature ID:** F-05.01
- **Feature Name:** Bank account information
- **Module:** 5. Banking and Cards
- **Description:** Optional non-sensitive details on a bank wallet.
- **Covers:** Bank account information; Bank account details; Multiple bank accounts
- **Business Value:** Users can tell accounts apart without storing anything dangerous.
- **User Scenario:** "Main bank, current, ending 0000".
- **Functional Requirements:** Bank name, account nickname, type and last four digits, on S07.
- **Business Rules:** A full account number or IBAN is never stored, and forms reject one. Multiple bank accounts already work as wallets.
- **Financial Impact:** None.
- **Dependencies:** F-01.02
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-032. Backlog: EP-041. Other: S07
- **Acceptance Criteria:** A value that looks like a full account number is rejected. No field reaches any report.
- **Open Questions:** None. ADR-032 accepted (Batch 11). Built in EP-041 (PR #108 and PR #109) as a `wallet_details` record (option A, 2026-12-12).

#### F-05.02 Debit card relationships

- **Feature ID:** F-05.02
- **Feature Name:** Debit card relationships
- **Module:** 5. Banking and Cards
- **Description:** A debit card is a label linked to its bank wallet.
- **Covers:** Debit card relationships; Debit cards linked to bank accounts; Card-linked transactions
- **Business Value:** Users see which card paid, with no second balance.
- **User Scenario:** A purchase on "Blue debit card" reduces the bank wallet and shows the card label.
- **Functional Requirements:** Card record linked to a wallet, and an optional label on a transaction through `record_links`.
- **Business Rules:** A debit card adds no balance of its own. At most the last four digits are stored.
- **Financial Impact:** None. The wallet holds the balance.
- **Dependencies:** F-05.01, F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-032, ADR-020. Backlog: EP-041. Other: S04, S07
- **Acceptance Criteria:** A card adds no balance, and total balances are unchanged by adding a card.
- **Open Questions:** None. ADR-032 accepted. Built in EP-041 (PR #108 and PR #109). An expired card shows "Expired" with a warning, and can still be chosen.

#### F-05.03 Credit card management and limits

- **Feature ID:** F-05.03
- **Feature Name:** Credit card management and limits
- **Module:** 5. Banking and Cards
- **Description:** Terms attached to a credit wallet, including a limit.
- **Covers:** Credit card management; Credit limits; Safe storage of payment instrument metadata
- **Business Value:** Users track what they can still charge.
- **User Scenario:** A 10,000 limit with 2,500 owed shows 7,500 remaining, on the card only.
- **Functional Requirements:** Network, nickname, expiry month and year, limit, last four digits.
- **Business Rules:** The limit is never a balance and never available cash. Full number, CVV, PIN and credentials are never stored.
- **Financial Impact:** None. Remaining limit is display only.
- **Dependencies:** F-01.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-032, ADR-024, ADR-026. Backlog: EP-041. Other: S07; INV-D18
- **Acceptance Criteria:** Available cash never includes a limit. Forbidden fields cannot be entered.
- **Open Questions:** None. ADR-032 accepted. Built in EP-041 (PR #108 and PR #109); limit and cycle belong to the credit wallet (ADR-032), at most the last four digits are stored.

#### F-05.04 Billing cycles, statement dates and due dates

- **Feature ID:** F-05.04
- **Feature Name:** Billing cycles, statement dates and due dates
- **Module:** 5. Banking and Cards
- **Description:** Work out a card's cycle and dates from stored days.
- **Covers:** Billing cycles; Statement dates; Payment due dates
- **Business Value:** Users can see what falls in the current cycle and when payment is due.
- **User Scenario:** Statement on the 20th, due on the 10th: the app lists transactions from 21 Oct to 20 Nov.
- **Functional Requirements:** Statement day and due day on the card, and a statement view of that cycle's transactions.
- **Business Rules:** Dates use the last-day-of-month rule. Nothing comes from a bank, so a statement view is not a bank fact. No posting.
- **Financial Impact:** None.
- **Dependencies:** F-05.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-032. Backlog: EP-041. Other: S07
- **Acceptance Criteria:** Statement totals match S03 for the same dates and wallet.
- **Open Questions:** None. ADR-032 accepted. Built in EP-041 (PR #109): statement and due day on the credit wallet, the cycle figures on S07 opening S03 (DECISIONS, 2026-12-13), and an optional due-date reminder.

#### F-05.05 Outstanding liabilities

- **Feature ID:** F-05.05
- **Feature Name:** Outstanding liabilities
- **Module:** 5. Banking and Cards
- **Description:** Show credit wallet balances as liabilities, apart from cash.
- **Covers:** Outstanding liabilities; Outstanding credit balances
- **Business Value:** Users see what they owe at a glance.
- **User Scenario:** The dashboard shows Available cash 5,000 and Credit liabilities 2,500.
- **Functional Requirements:** An indicator in EP-051, with the S06 label in EP-064.
- **Business Rules:** Shown separately and never as a limit. Total wallet holdings plus credit liabilities equal the S06 total.
- **Financial Impact:** Reporting only.
- **Dependencies:** F-01.03, F-15.18
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024, ADR-026. Backlog: EP-051, EP-064. Other: S02, S06; INV-D18; `apps/web/test/indicators.spec.ts`
- **Acceptance Criteria:** INV-D18 passes on web and mobile, in both languages.
- **Open Questions:** None. Batch 3 (PR #43, on `main`) shows "Owed on credit" in the S02 Balances widget, only when a credit wallet exists.

#### F-05.06 Credit card repayments

- **Feature ID:** F-05.06
- **Feature Name:** Credit card repayments
- **Module:** 5. Banking and Cards
- **Description:** Paying the card is a transfer, not a new expense.
- **Covers:** Credit card repayments; Card payments
- **Business Value:** The expense was the purchase; paying it must not count twice.
- **User Scenario:** Paying 2,500 from bank to card: expenses are unchanged, the bank falls and the amount owed falls.
- **Functional Requirements:** A transfer to the credit wallet. "Pay card" on S07 of an active credit wallet opens S04 as that transfer, from another wallet, with what is left to pay on the last statement filled in when the source is in the card's currency; nothing posts until Save (owner, 2026-12-24).
- **Business Rules:** Bank interest and fees are expenses the user records.
- **Financial Impact:** Bank and card balances move. No income or expense.
- **Dependencies:** F-01.09, F-01.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024, ADR-032. Backlog: EP-010, EP-041, EP-049. Other: S04; INV-D14
- **Acceptance Criteria:** INV-D14 test passes in EP-049: a repayment adds no expense.
- **Open Questions:** None.

### Module 6: Family and People

#### F-06.01 People profiles and contextual roles

- **Feature ID:** F-06.01
- **Feature Name:** People profiles and contextual roles
- **Module:** 6. Family and People
- **Description:** One reusable person record across all modules.
- **Covers:** People profiles; Borrowers and lenders; Asset co-owners; Event participants
- **Business Value:** One person never appears as four separate records with reports that disagree.
- **User Scenario:** Ahmed is a family member, the lender of a car loan and a co-owner of land, all under one record.
- **Functional Requirements:** Name, optional phone and notes. A person may have several roles, from what they are linked to or from a role list.
- **Business Rules:** Decided by the owner: no module keeps its own person records. `people` ships with EP-016, so no separate contacts table ever exists.
- **Financial Impact:** None.
- **Dependencies:** F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-028. Backlog: EP-016. Other: S14; `packages/contracts/src/entities/person.ts`; `packages/application/src/people.ts`
- **Acceptance Criteria:** A person appears once across modules, and removing a role keeps their records.
- **Open Questions:** None. The phone number syncs with the rest once sync is on (owner, 2026-11-15, Batch 6 D2). Roles built: family groups (EP-016), "This is me" and family (EP-040, PR #108 and PR #109).

#### F-06.02 Family members

- **Feature ID:** F-06.02
- **Feature Name:** Family members
- **Module:** 6. Family and People
- **Description:** Mark people as family and use them in attribution.
- **Covers:** Family members; Family member profiles
- **Business Value:** A household can see spending per person.
- **User Scenario:** A parent adds two children and links a school-fee expense to one of them.
- **Functional Requirements:** A family role on a person.
- **Business Rules:** Shared accounts and collaborative family ledgers are a non-goal and need separate approval.
- **Financial Impact:** None.
- **Dependencies:** F-06.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-028, ADR-020. Backlog: EP-040. Other: S14, S22
- **Acceptance Criteria:** Family members can be added, edited and archived offline.
- **Open Questions:** None Built in EP-040 (PR #108 and PR #109): the Family group and "Family only" on S14.

#### F-06.03 Contacts and groups

- **Feature ID:** F-06.03
- **Feature Name:** Contacts and groups
- **Module:** 6. Family and People
- **Description:** A contact directory with groups, with optional phone import.
- **Covers:** Contacts
- **Business Value:** Debts and spending can be tied to the right person.
- **User Scenario:** A user adds "Uncle Khalid" to the Family group without granting contacts permission.
- **Functional Requirements:** S14: add, edit and archive, with groups (family, relatives, friends, custom). Optional import after permission. Contact on S04 (FR-004) and as a search facet (FR-006).
- **Business Rules:** A refusal never blocks manual entry. The address book is never uploaded automatically. Contacts stay local unless the user opts into sync.
- **Financial Impact:** None.
- **Dependencies:** F-06.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-028. Backlog: EP-016, EP-087. Other: S14, S04, S19
- **Acceptance Criteria:** Denying permission does not block adding a contact.
- **Open Questions:** Address-book import moves to EP-087 (owner, 2026-11-15, Batch 6 D3). Built in EP-016 (PR #57, on `main`): S14 with groups, search and archive; a person on S04 (`withPerson`) and a People filter on S19. Address-book import built in EP-087 (Batch 15, PR #137, 128d1a6): Android only; the permission is asked when an import starts, and only the chosen contacts are imported (D9).

#### F-06.04 Percentage allocations

- **Feature ID:** F-06.04
- **Feature Name:** Percentage allocations
- **Module:** 6. Family and People
- **Description:** Split a transaction across people by percentage.
- **Covers:** Percentage-based allocations; Assigning shared transactions to multiple people
- **Business Value:** Shared costs can be attributed fairly.
- **User Scenario:** A 300 SAR dinner split 50/25/25 across three people, with one expense in the ledger.
- **Functional Requirements:** EP-036 stores `shareBp` on links and ships the set check `shareSetStatus`. EP-040 ships the screens.
- **Business Rules:** Must total exactly 100% (10000 basis points). Amounts are recalculated when read, by the largest-remainder method.
- **Financial Impact:** None on balances. Attribution reports only; total spending counts the transaction once.
- **Dependencies:** F-06.01, F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-028, ADR-020. Backlog: EP-036, EP-040. Other: `docs/architecture/ep-036-plan.md`; INV-D6, INV-D7
- **Acceptance Criteria:** Shares total exactly 100% and share amounts sum exactly to the transaction.
- **Open Questions:** None Screens built in EP-040 (PR #109): "For" on S04, split between people in percent.

#### F-06.05 Amount allocations

- **Feature ID:** F-06.05
- **Feature Name:** Amount allocations
- **Module:** 6. Family and People
- **Description:** Split a transaction across people by fixed amounts.
- **Covers:** Amount-based allocations; Percentage-based or amount-based allocation
- **Business Value:** Real splits are often exact amounts.
- **User Scenario:** A 300 SAR dinner: 120 and 180. If the expense is later edited to 320, the set shows "needs review" with 20 unallocated.
- **Functional Requirements:** EP-036 stores `shareMinor` and ships the set check `shareSetStatus`. EP-040 ships the review screen.
- **Business Rules:** Must reconcile exactly to the attributed amount. One set uses one type. Proposed for approval: when the amount changes the edit still succeeds, the set is marked for review, reports show "Unallocated", and nothing rescales silently.
- **Financial Impact:** None on balances.
- **Dependencies:** F-06.04
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-028. Backlog: EP-036, EP-040. Other: `docs/architecture/ep-036-plan.md`
- **Acceptance Criteria:** A mixed or unbalanced set is reported, and no ledger entries are created.
- **Open Questions:** None. ADR-028 accepted on 2026-11-15, with its amount-change behaviour. Screens built in EP-040 (PR #109): "For" on S04, split between people in amounts.

#### F-06.06 Family member budgets

- **Feature ID:** F-06.06
- **Feature Name:** Family member budgets
- **Module:** 6. Family and People
- **Description:** A budget view for a person.
- **Covers:** Family budgets; Family member budgets
- **Business Value:** Parents can give each child a spending plan.
- **User Scenario:** A 500 SAR monthly budget for one child, shown apart from household budgets.
- **Functional Requirements:** Scope a budget to a person.
- **Business Rules:** Proposed: member budgets never join "total budgeted". This would supersede ADR-006's category-only scope in part.
- **Financial Impact:** None on money.
- **Dependencies:** F-06.02, F-02.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-028, ADR-006. Backlog: EP-040. Other: S09, S22
- **Acceptance Criteria:** A member budget matches that person's attributed spending, and total budgeted does not change.
- **Open Questions:** None. ADR-028 accepted on 2026-11-15. Built in EP-040 (PR #109): member budgets on S08 and the person's detail.

#### F-06.07 Spending by person and household analytics

- **Feature ID:** F-06.07
- **Feature Name:** Spending by person and household analytics
- **Module:** 6. Family and People
- **Description:** Reports of spending per person, with history and links to assets and events.
- **Covers:** Spending by person; Household spending reports; Spending by family member; Historical spending comparisons; Linking people to events, assets and transactions; Attribution to assets and events
- **Business Value:** Households can see who spends what.
- **User Scenario:** A parent compares each child's spending across three months.
- **Functional Requirements:** S22 by person, with a person filter (`personIds`).
- **Business Rules:** Rows may overlap unless shares total exactly 100%, and the screen says so. Refunds net by the original's shares (proposed).
- **Financial Impact:** Reporting only.
- **Dependencies:** F-06.04, F-15.06
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024, ADR-028. Backlog: EP-040, EP-058. Other: S22; INV-D6, INV-D7
- **Acceptance Criteria:** Person totals reconcile with transaction totals, with shares counted once.
- **Open Questions:** None Built in EP-058 (PR #109): S22.

### Module 7: Assets

#### F-07.01 Asset register

- **Feature ID:** F-07.01
- **Feature Name:** Asset register
- **Module:** 7. Assets
- **Description:** Record vehicles, property, land and other valuable assets.
- **Covers:** Vehicles; Property; Houses and apartments; Land; Other valuable assets
- **Business Value:** Users can see what they own, not only what they spend.
- **User Scenario:** A user records a car and a plot of land.
- **Functional Requirements:** Name, type, currency, acquisition date and cost, current estimate, in a new module.
- **Business Rules:** Proposed: the type is a label only, and financial treatment does not depend on it.
- **Financial Impact:** None by itself.
- **Dependencies:** F-01.15, F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-019, ADR-023, ADR-029. Backlog: EP-042. Built in Batch 12 PR B (PR #120, f12a8fb) on web and Android, screen S33. Other: S23
- **Acceptance Criteria:** Assets can be added offline and appear in the Assets dashboard.
- **Open Questions:** None. Built in EP-042 (PR #120 and PR #123): S33, with the S23 dashboard (EP-059, PR #124).

#### F-07.02 Purchase, acquisition and financing

- **Feature ID:** F-07.02
- **Feature Name:** Purchase, acquisition and financing
- **Module:** 7. Assets
- **Description:** Buying an asset, for cash or financed.
- **Covers:** Purchase and acquisition; Acquisition date; Acquisition cost; Asset financing
- **Business Value:** A large purchase is visible without distorting spending.
- **User Scenario:** A 100,000 car with 20,000 down, seller-financed: the wallet falls 20,000, the asset is +100,000 at cost, the debt is +80,000.
- **Functional Requirements:** Acquisition posts an `ASSET_BUY` movement atomically with the asset. Financing creates a debt (F-08.02).
- **Business Rules:** The user chooses "Everyday purchase" or "Asset"; the app does not infer it. Purchase-related fees follow ADR-023.
- **Financial Impact:** Wallet falls by cash paid. No expense or budget effect. Net worth changes only by the amounts involved.
- **Dependencies:** F-07.01, F-01.15
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-019, ADR-021, ADR-023, ADR-054. Backlog: EP-042, EP-038, EP-117. Other: S23; INV-D5
- **Acceptance Criteria:** Cash paid toward the price plus principal outstanding equals acquisition cost, and no part of the price is an expense.
- **Open Questions:** None. Built: bought with cash from a wallet (`ASSET_BUY`) or already owned, and fixing how it was acquired. Financed purchases built in EP-117 (ADR-054; Batch 14, PR #131, 2f7b042, and PR #133, cffc8a3): the down payment leaves the wallet, the full price is the cost, the rest is a debt.

#### F-07.03 Ownership percentages and named co-owners

- **Feature ID:** F-07.03
- **Feature Name:** Ownership percentages and named co-owners
- **Module:** 7. Assets
- **Description:** Store full value and ownership share, optionally naming co-owners.
- **Covers:** Ownership percentages; Named co-owners; Shared ownership with partners
- **Business Value:** A part-owned asset counts only at the user's share.
- **User Scenario:** Land worth 900,000 at 33.33% gives 299,970, and a brother is named as co-owner.
- **Functional Requirements:** `ownershipBp` from 1 to 10000, with dated changes. Each share may name a person.
- **Business Rules:** The share is calculated, rounded half away from zero, and never stored. Proposed: named shares cannot exceed 100%. A co-owner's portion is not recorded unless it is a real debt.
- **Financial Impact:** Net worth uses the attributable value. Cash stays actual.
- **Dependencies:** F-07.01, F-06.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-023, ADR-029. Backlog: EP-042. Built in Batch 12 PR B (PR #120, f12a8fb) on web and Android, screen S33. Other: S23, S27; INV-D10
- **Acceptance Criteria:** Earlier net worth figures do not change after an ownership change.
- **Open Questions:** None. Built: the share (0.01% to 100%) with dated changes, added or deleted, never edited (PR #120), and named co-owners (Batch 13 PR A, PR #123, 72598a6).

#### F-07.04 Asset expenses and maintenance

- **Feature ID:** F-07.04
- **Feature Name:** Asset expenses and maintenance
- **Module:** 7. Assets
- **Description:** Running costs are ordinary expenses linked to the asset.
- **Covers:** Asset expenses; Maintenance; Maintenance and operating costs; Asset-related expenses
- **Business Value:** Users can see what an asset really costs.
- **User Scenario:** An oil change is a normal expense, in Car, linked to the car.
- **Functional Requirements:** An asset link on S04.
- **Business Rules:** Running costs are never capital movements.
- **Financial Impact:** Normal expense: wallet, expense totals and budgets.
- **Dependencies:** F-07.01, F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-019, ADR-020. Backlog: EP-042. Built in Batch 12 PR B (PR #120, f12a8fb) on web and Android, screen S33. Other: S04, S23
- **Acceptance Criteria:** Linked costs reconcile with S03 and count once in expenses.
- **Open Questions:** None. Built: the Asset field on S04 (a `forAsset` link that posts nothing), shown on S05 and on the asset's S33 detail. Income and costs on S33 built in EP-042 part 2 (PR #123).

#### F-07.05 Rental and other asset income

- **Feature ID:** F-07.05
- **Feature Name:** Rental and other asset income
- **Module:** 7. Assets
- **Description:** Income earned by an asset, linked to it.
- **Covers:** Rental income; Asset-generated income
- **Business Value:** Property owners track what their property earns.
- **User Scenario:** 3,000 SAR monthly rent is recorded as income, linked to the apartment.
- **Functional Requirements:** Ordinary income transaction with an asset link. It can be a recurring rule.
- **Business Rules:** Proposed: no separate income record. It counts in income once. The app does not infer it.
- **Financial Impact:** Wallet up and income up.
- **Dependencies:** F-07.01, F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-029. Backlog: EP-042. Other: S23
- **Acceptance Criteria:** Rent appears in both income totals and the asset view, and total income is not inflated.
- **Open Questions:** None. Built in Batch 13 PR A (PR #123, 72598a6) on web and Android, screen S33.

#### F-07.06 Asset profitability and performance

- **Feature ID:** F-07.06
- **Feature Name:** Asset profitability and performance
- **Module:** 7. Assets
- **Description:** A view of what an asset earned against what it cost.
- **Covers:** Asset profitability; Asset-level profitability and performance
- **Business Value:** Users can judge whether an asset pays off.
- **User Scenario:** An apartment earned 36,000 and cost 9,000 in a year: 27,000 before any estimate of value.
- **Functional Requirements:** Linked income minus linked expenses, with realized gain or loss on disposal if included. Unrealized changes shown separately.
- **Business Rules:** Shown only; posts nothing. Whether it uses actual cash or the attributable share needs a decision.
- **Financial Impact:** None.
- **Dependencies:** F-07.04, F-07.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-029. Backlog: EP-042, EP-059. Other: S23
- **Acceptance Criteria:** The figure reconciles with the linked transactions listed beside it.
- **Open Questions:** Actual cash or attributable share? Do gains count?

#### F-07.07 Depreciation and revaluation

- **Feature ID:** F-07.07
- **Feature Name:** Depreciation and revaluation
- **Module:** 7. Assets
- **Description:** Dated estimates of an asset's value.
- **Covers:** Depreciation; Revaluation; Current estimated value
- **Business Value:** Net worth stays realistic as assets age.
- **User Scenario:** A user records a new estimate of 70,000 for a car.
- **Functional Requirements:** Valuation records in the asset's currency. Depreciation is calculated, by a method chosen when EP-042 is planned.
- **Business Rules:** Never touches the ledger. Labelled as estimates. Appears only in asset and net worth views.
- **Financial Impact:** Net worth estimate only. Never cash.
- **Dependencies:** F-07.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-023. Backlog: EP-042. Built in Batch 12 PR B (PR #120, f12a8fb) on web and Android, screen S33. Other: S23, S27
- **Acceptance Criteria:** Valuation changes post nothing and appear only in those views.
- **Open Questions:** Which depreciation method? Built: dated manual valuations that post nothing. Straight-line depreciation: Batch 13 PR A (PR #123, 72598a6).

#### F-07.08 Disposal and sale

- **Feature ID:** F-07.08
- **Feature Name:** Disposal and sale
- **Module:** 7. Assets
- **Description:** Close an asset by sale or write-off.
- **Covers:** Disposal and sale; Disposal or sale
- **Business Value:** The record ends cleanly, with the cash correct.
- **User Scenario:** A car bought at 80,000 sells for 60,000. The wallet rises 60,000 and a 20,000 loss is shown, not expensed.
- **Functional Requirements:** A disposal record, with an `ASSET_SELL` movement for a sale.
- **Business Rules:** Sale cash is never income. Gain or loss is calculated and shown in the asset's view.
- **Financial Impact:** Wallet up by the sale amount. No income or expense unless the owner decides otherwise.
- **Dependencies:** F-07.02
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-023, ADR-019. Backlog: EP-042. Built in Batch 12 PR B (PR #120, f12a8fb) on web and Android, screen S33. Other: S23
- **Acceptance Criteria:** Sale cash reaches wallets only through movements.
- **Open Questions:** None. Gains and losses are shown only, never income or expense (Batch 12, A3). Built: sale into a wallet (`ASSET_SELL`), closing with no cash, and undoing either. Part sales: Batch 13 PR A (PR #123, 72598a6).

#### F-07.09 Damage and loss

- **Feature ID:** F-07.09
- **Feature Name:** Damage and loss
- **Module:** 7. Assets
- **Description:** Record damage, repairs and total loss.
- **Covers:** Damage and loss; Loss or damage
- **Business Value:** A complete history, including bad events.
- **User Scenario:** A car accident: a dated damage note, a repair expense and a new valuation.
- **Functional Requirements:** Proposed: a dated event with a note. Repairs are ordinary expenses. A value change is a valuation. Total loss is a disposal.
- **Business Rules:** A damage note posts nothing.
- **Financial Impact:** None from the note. Repairs are normal expenses.
- **Dependencies:** F-07.07
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-029. Backlog: EP-042. Other: S23
- **Acceptance Criteria:** A damage event changes no balance by itself.
- **Open Questions:** None. Built in Batch 13 PR A (PR #123, 72598a6) on web and Android, screen S33.

#### F-07.10 Asset attachments and history

- **Feature ID:** F-07.10
- **Feature Name:** Asset attachments and history
- **Module:** 7. Assets
- **Description:** Photos and documents on an asset, and a timeline of its events.
- **Covers:** Asset attachments; Asset photos and attachments; Asset history
- **Business Value:** Deeds and photos stay with the asset.
- **User Scenario:** A user attaches the car's registration and scrolls its history.
- **Functional Requirements:** Uses the shared attachments (F-12.07). A timeline of purchase, costs, valuations and disposal.
- **Business Rules:** Attachments have no financial effect.
- **Financial Impact:** None.
- **Dependencies:** F-07.01, F-12.07
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-029, ADR-033. Backlog: EP-042, EP-017. Other: S18, S23
- **Acceptance Criteria:** Attachments stay available offline, and removing one changes no figure.
- **Open Questions:** None beyond ADR-033's acceptance.

### Module 8: Loans, Debts and Installments

#### F-08.01 Borrowing and lending

- **Feature ID:** F-08.01
- **Feature Name:** Borrowing and lending
- **Module:** 8. Loans, Debts and Installments
- **Description:** Track money borrowed and lent, with outstanding balances.
- **Covers:** Borrowing; Lending; Money borrowed; Money lent to others; Outstanding balances
- **Business Value:** People want to know what they owe and are owed.
- **User Scenario:** A user lends a friend 500 SAR from Cash; the wallet falls and "Owed to me" rises by 500.
- **Functional Requirements:** S15 lists debts by person and direction. Status: open, partial, settled or overdue.
- **Business Rules:** A debt is a record outside the ledger. Lending posts `DEBT_LEND` and borrowing `DEBT_BORROW`. A debt with no cash moving posts nothing.
- **Financial Impact:** Wallet moves when cash moves. Never income or expense.
- **Dependencies:** F-01.15, F-06.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-004, ADR-019. Backlog: EP-016. Other: S15; AT-08; `packages/domain/src/debts.ts`; `packages/domain/test/debts.test.ts`; `packages/application/test/debts.test.ts`; `apps/web/test/debts.spec.ts`; `apps/mobile/e2e/debts-at08.yaml`; `docs/architecture/batch-6-plan.md`
- **Acceptance Criteria:** AT-08 passes with no double counting.
- **Open Questions:** None

#### F-08.02 Installment purchases

- **Feature ID:** F-08.02
- **Feature Name:** Installment purchases
- **Module:** 8. Loans, Debts and Installments
- **Description:** A purchase paid over time, recognized once.
- **Covers:** Installment purchases
- **Business Value:** Reports show what was bought, and installments do not count twice.
- **User Scenario:** A 1,200 phone: expense 1,200 on the purchase date with no wallet change, debt +1,200. A 200 down payment moves the wallet only.
- **Functional Requirements:** The user chooses "Everyday purchase" or "Asset" (the Asset choice comes with EP-042, EP-038 D2). The transaction holds `financedByDebtId`. One command records the purchase, its payable debt, an optional down payment and optional charges (EP-038, D24).
- **Business Rules:** The expense is recognized in full on the purchase date. It always counts in reports, even if balance-excluded entries are turned off.
- **Financial Impact:** Expense and budget in the purchase month. Wallet moves when paid.
- **Dependencies:** F-08.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-021. Backlog: EP-038. Other: S15, S21; INV-D9
- **Acceptance Criteria:** Lifetime expenses equal cash paid plus principal outstanding, at every step.
- **Open Questions:** None. PR #91 (EP-038 PR A, merged 2026-12-03) builds the core: the purchase moves no wallet, always counts in reports and budgets in the purchase month, cannot be voided while payments are active, split or refunded (EP-104). PR #93 (EP-038 PR C, merged 2026-12-04) adds Buy in installments on web and Android, from S15 and from S04.

#### F-08.03 Principal, interest and financing charges

- **Feature ID:** F-08.03
- **Feature Name:** Principal, interest and financing charges
- **Module:** 8. Loans, Debts and Installments
- **Description:** Keep principal, interest and charges as separate records.
- **Covers:** Principal and interest; Interest and financing fees; Loan interest and financing charges
- **Business Value:** Only the real cost counts as spending.
- **User Scenario:** A monthly 110 payment: 100 principal and 10 interest. Only the 10 is an expense.
- **Functional Requirements:** One action per payment, as one atomic command creating the settlement, movement and interest expense.
- **Business Rules:** Interest is in "Fees & charges" by default and can be recategorized. The user enters interest; the app calculates none.
- **Financial Impact:** Interest: expense and budget when paid. Principal: wallet and debt only.
- **Dependencies:** F-08.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-021. Backlog: EP-038, EP-016. Other: S15, S21; INV-D15
- **Acceptance Criteria:** Principal is never an expense and interest is never principal, including after a void.
- **Open Questions:** EP-016 (PR #57, on `main`) builds interest typed with a payment (an expense when paid, income when received, Batch 6 D6). PR #91 (EP-038 PR A, merged 2026-12-03) adds financing, administrative and late payment charges on debts the user owes, each paid now or added to what is owed and recognized once, and rebates of added charges (Q1); one "Amount owed", with no split of payments between principal and charges (Q2). PR #93 (EP-038 PR C, merged 2026-12-04) puts charges, Rebate and Cancel on S15, on web and Android.

#### F-08.04 Repayment schedules and adjustments

- **Feature ID:** F-08.04
- **Feature Name:** Repayment schedules and adjustments
- **Module:** 8. Loans, Debts and Installments
- **Description:** Planned due dates with expected principal and interest, adjustable by version.
- **Covers:** Repayment schedules; Due dates; Repayment schedule adjustments
- **Business Value:** Users can see what is due and when.
- **User Scenario:** After an early payment, a user chooses to shorten the term, and the earlier schedule is kept.
- **Functional Requirements:** `debt_schedule_items` with derived ids; an adjustment is a new dated schedule version (ADR-030, accepted 2026-12-03); weekly, every two weeks, monthly, quarterly and custom dates (D15); rounding in the last item (D17).
- **Business Rules:** Schedules have no effect until paid and never post by themselves. Recurring rules cannot post to a debt. A schedule change never changes principal or the amount owed (EP-038, D3; ADR-030).
- **Financial Impact:** None until paid.
- **Dependencies:** F-08.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-021, ADR-030. Backlog: EP-038. Other: S15, S21; INV-D11
- **Acceptance Criteria:** A schedule never posts by itself, and past items do not change.
- **Open Questions:** None (answered by EP-038 D3). PR #92 (EP-038 PR B, merged 2026-12-03) builds versions, installments and their status from payments, and planning again. PR #93 (EP-038 PR C, merged 2026-12-04) puts them on S15 with "Lower later installments" and "Plan the rest again", on web and Android.

#### F-08.05 Partial and early repayments

- **Feature ID:** F-08.05
- **Feature Name:** Partial and early repayments
- **Module:** 8. Loans, Debts and Installments
- **Description:** Pay any amount up to the outstanding principal, at any time.
- **Covers:** Partial repayments; Early repayments; Early repayment
- **Business Value:** Real repayments rarely match the plan.
- **User Scenario:** 500 owed, 200 paid: "Pay 200 SAR to Khalid from Cash. Cash balance goes down by 200 SAR. This isn't counted as an expense. Remaining debt: 300 SAR."
- **Functional Requirements:** S15 settlement states the wallet effect, the report treatment and the remaining debt before posting.
- **Business Rules:** Posts `DEBT_REPAYMENT_OUT` or `IN`. Overpayment is blocked and offered as a new opposite-direction debt. After an early payment the user chooses: keep the schedule and finish earlier, reduce later installments with the same final date, or settle in full (EP-038, D4).
- **Financial Impact:** Wallet and debt move. Never income or expense.
- **Dependencies:** F-08.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-004, ADR-021, ADR-030. Backlog: EP-016, EP-038. Other: S15; AT-08
- **Acceptance Criteria:** AT-08: a partial settlement shows the exact outstanding amount, with no duplicate income.
- **Open Questions:** EP-016 (PR #57, on `main`) builds partial payments with the stated effect, overpayment refused or recorded as a new opposite debt. PR #91 (EP-038 PR A, merged 2026-12-03) adds full early settlement in one command (payment, rebates, settlement discount and fees adding up to what is owed, Q5); PR #92 (merged 2026-12-03) adds the schedule choices: keep the schedule, or lower later installments to the same final date. PR #93 (EP-038 PR C, merged 2026-12-04) offers Settle in full and Lower later installments on S15, on web and Android.

#### F-08.06 Overdue installments and debt reminders

- **Feature ID:** F-08.06
- **Feature Name:** Overdue installments and debt reminders
- **Module:** 8. Loans, Debts and Installments
- **Description:** Derived overdue status and optional local reminders.
- **Covers:** Overdue installments; Debt reminders; Overdue installment notifications
- **Business Value:** Missed payments get noticed.
- **User Scenario:** A payment due on the 1st shows Overdue on the 2nd, with a local notice.
- **Functional Requirements:** Overdue is derived, never stored. One reminder setting per debt covers every unpaid installment, on the EP-033 engine: before or on the due date, and an optional overdue reminder 1 day after, off by default, with no repeats (ADR-030, EP-038 D7 and Q3).
- **Business Rules:** Changes no balance, budget or report. None fires for a settled debt or a paid item.
- **Financial Impact:** None.
- **Dependencies:** F-08.04, F-04.11
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-030. Backlog: EP-038, EP-057. Other: S15, S21
- **Acceptance Criteria:** Reminders fire offline, and none fires for a paid item.
- **Open Questions:** None (answered by EP-038 D7 and Q3). PR #92 (EP-038 PR B, merged 2026-12-03) builds overdue status, installment reminders and the optional overdue reminder. PR #93 (EP-038 PR C, merged 2026-12-04) adds the reminder choice and the overdue switch to the debt form, on web and Android.

#### F-08.07 Settlement history

- **Feature ID:** F-08.07
- **Feature Name:** Settlement history
- **Module:** 8. Loans, Debts and Installments
- **Description:** A debt's full list of repayments, with its links.
- **Covers:** Settlement history; Debt settlement history
- **Business Value:** Clear evidence if anyone disagrees later.
- **User Scenario:** A user opens a debt and sees each payment, wallet and remaining balance.
- **Functional Requirements:** S15 detail with links to movements and interest.
- **Business Rules:** Voiding a repayment reverses its movement and interest together and raises principal again.
- **Financial Impact:** Read only; voiding as stated.
- **Dependencies:** F-08.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-004, ADR-021. Backlog: EP-016. Other: S15
- **Acceptance Criteria:** History matches the outstanding amount after every void.
- **Open Questions:** None

#### F-08.08 Linked purchases, assets and corrections

- **Feature ID:** F-08.08
- **Feature Name:** Linked purchases, assets and corrections
- **Module:** 8. Loans, Debts and Installments
- **Description:** Explicit links between a purchase, debt and repayments, with a safe correction.
- **Covers:** Linked assets and purchases; Linked purchases and assets
- **Business Value:** A financed purchase can be fixed without breaking its records.
- **User Scenario:** A purchase price was wrong and repayments exist. The direct edit is blocked and a confirmed correction is offered.
- **Functional Requirements:** One atomic command: reversal and replacement, and a no-cash `principalCorrection`.
- **Business Rules:** Direct edits, voids and later date moves are blocked while repayments are active. The new amount cannot be below principal repaid. A correction versus a repayment across devices goes to review.
- **Financial Impact:** As shown and confirmed by the user before posting.
- **Dependencies:** F-08.02
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-021. Backlog: EP-038. Other: S15, S05; INV-D9
- **Acceptance Criteria:** Both ADR-021 invariants hold after every command. Principal never goes negative.
- **Open Questions:** None. PR #91 (EP-038 PR A, merged 2026-12-03) builds the correction and the blocks; a correction, rebate or payment made against an older state on another device goes to review. PR #93 (EP-038 PR C, merged 2026-12-04) adds the correction on S15 and the links on S05. The Asset half waits for EP-042. The Asset half is built in EP-117 (ADR-054; Batch 14, PR #131 and PR #133): S15 and S33 link each other, and a price correction changes what is owed and the cost, never a wallet.

#### F-08.09 Debt write-offs

- **Feature ID:** F-08.09
- **Feature Name:** Debt write-offs
- **Module:** 8. Loans, Debts and Installments
- **Description:** Close a debt with no wallet effect.
- **Covers:** Write-offs
- **Business Value:** Some debts are never repaid.
- **User Scenario:** A user writes off a 200 SAR debt a friend will not pay.
- **Functional Requirements:** A write-off action on S15, flagged for reports.
- **Business Rules:** No wallet effect, and never income or expense (Batch 6 D8). PR #91 (EP-038, Q4, merged 2026-12-03) keeps a reason and every earlier write-off when a debt is reopened; partial forgiveness is EP-105.
- **Financial Impact:** None on wallets.
- **Dependencies:** F-08.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-004. Backlog: EP-016. Other: S15
- **Acceptance Criteria:** A write-off closes the debt and changes no balance.
- **Open Questions:** None. A write-off never counts as income or expense and shows only on S15 (owner, 2026-11-15, Batch 6 D8).

### Module 9: Investments

#### F-09.01 Gold purchases and sales

- **Feature ID:** F-09.01
- **Feature Name:** Gold purchases and sales
- **Module:** 9. Investments
- **Description:** Record gold trades as a holding, not a wallet or currency.
- **Covers:** Gold purchases and sales; Gold purchases; Gold sales; Acquisition price
- **Business Value:** Saudi households often hold gold, and it is not spending.
- **User Scenario:** Buying 10 g for 2,500 SAR lowers the wallet through `HOLDING_BUY`. It is not an expense.
- **Functional Requirements:** Trade records with quantity, original amount and currency, and cost or proceeds. Charges paid in the purchase are part of cost.
- **Business Rules:** A separately paid charge stays an expense. A trade never counts as income or expense.
- **Financial Impact:** Wallet moves by cash. No expense, income or budget effect.
- **Dependencies:** F-01.15, F-01.11
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-019, ADR-023. Backlog: EP-043. Other: S34, S24; INV-D5
- **Acceptance Criteria:** Cost matches ADR-023's worked example exactly.
- **Open Questions:** None. Making charges, tax and fees paid in a purchase are part of cost; selling costs reduce proceeds (ADR-031). Built in Batch 13 PR C (PR #125, 1d7106b) and PR D (PR #127, a9a4ce5) on web and Android, screen S34.

#### F-09.02 Gold purity and weight

- **Feature ID:** F-09.02
- **Feature Name:** Gold purity and weight
- **Module:** 9. Investments
- **Description:** Karat and exact weight on each holding.
- **Covers:** Gold purity and weight; Gold quantity and weight; Gold purity
- **Business Value:** 18k and 24k have different prices, so mixing them gives a wrong cost.
- **User Scenario:** A user holds 21k and 24k separately, each with its own average per gram.
- **Functional Requirements:** Proposed: one holding per karat, weight in grams, exact unit conversion on entry.
- **Business Rules:** Quantities are decimal strings calculated with BigInt, never floating point. The app never converts between karats.
- **Financial Impact:** Decides which average cost and price apply.
- **Dependencies:** F-09.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-031. Backlog: EP-043. Other: S34, S24
- **Acceptance Criteria:** A purchase of a new karat creates a new holding, and quantities stay exact.
- **Open Questions:** None. Purity is entered as karat or fineness, with no default beyond 24 karat on the form; a holding is not split (ADR-031). Built in Batch 13 PR C (PR #125, 1d7106b) and PR D (PR #127, a9a4ce5) on web and Android, screen S34.

#### F-09.03 Weighted-average cost across currencies

- **Feature ID:** F-09.03
- **Feature Name:** Weighted-average cost across currencies
- **Module:** 9. Investments
- **Description:** One cost currency per holding, with explicit rates for trades in others.
- **Covers:** Weighted-average cost; Multiple purchase currencies with explicit rates; Purchase currency; Explicit exchange rates
- **Business Value:** The user always knows their real cost.
- **User Scenario:** A SAR holding buys 10 g for USD 700 at an entered 3.75 on 5 Nov: cost SAR 2,625.
- **Functional Requirements:** The cost currency is chosen at the first purchase and cannot change. The trade stores amounts, rate and date as entered.
- **Business Rules:** A missing rate blocks the trade and is never inferred. This conversion applies only to cost basis.
- **Financial Impact:** Cost and gains in the cost currency. The cash movement stays in the wallet's currency.
- **Dependencies:** F-09.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-023, ADR-001. Backlog: EP-043. Other: S34, S24; INV-D16
- **Acceptance Criteria:** Cost matches the worked examples. A missing rate blocks the trade.
- **Open Questions:** None. Built in Batch 13 PR C (PR #125, 1d7106b) and PR D (PR #127, a9a4ce5) on web and Android, screen S34.

#### F-09.04 Manual market valuation

- **Feature ID:** F-09.04
- **Feature Name:** Manual market valuation
- **Module:** 9. Investments
- **Description:** The user enters a price per unit, with a date.
- **Covers:** Manual valuation; Manual market valuation
- **Business Value:** An honest estimate, with no price feed.
- **User Scenario:** "Estimate at your price of 270 (set 3 Nov 2026)".
- **Functional Requirements:** Price records per unit, currency and date. Automatic pricing could be considered later, with approval.
- **Business Rules:** Cost is never changed by a price. With a price in another currency and no rate, value is not shown.
- **Financial Impact:** Estimate in investment and net worth views only.
- **Dependencies:** F-09.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-023. Backlog: EP-043. Other: S34, S24, S27
- **Acceptance Criteria:** Value is hidden when a needed rate is missing, and shown as an estimate otherwise.
- **Open Questions:** None. Built in Batch 13 PR C (PR #125, 1d7106b) and PR D (PR #127, a9a4ce5) on web and Android, screen S34.

#### F-09.05 Partial sales and gains

- **Feature ID:** F-09.05
- **Feature Name:** Partial sales and gains
- **Module:** 9. Investments
- **Description:** Sell part of a holding, with realized and unrealized gains shown.
- **Covers:** Partial sales; Realized gains and losses; Unrealized gains and losses
- **Business Value:** Users see what they actually made.
- **User Scenario:** Hold 15 g at 260; sell 6 g for 1,800: realized gain 240. At 270/g, 9 g show 90 unrealized.
- **Functional Requirements:** A sale removes cost at the current average, and the last sale removes the rest.
- **Business Rules:** Realized gain is proceeds minus cost removed. Unrealized is value minus remaining cost. Rounded half away from zero. Shown only.
- **Financial Impact:** Wallet up through `HOLDING_SELL`. Never income.
- **Dependencies:** F-09.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-023. Backlog: EP-043. Other: S34, S24
- **Acceptance Criteria:** Figures match ADR-023's table exactly. Nothing is left over after the last sale.
- **Open Questions:** None. Gains are investment performance, shown only, never income or expense (ADR-031). Built in Batch 13 PR C (PR #125, 1d7106b) and PR D (PR #127, a9a4ce5) on web and Android, screen S34.

#### F-09.06 Foreign-currency holdings

- **Feature ID:** F-09.06
- **Feature Name:** Foreign-currency holdings
- **Module:** 9. Investments
- **Description:** A USD position is a wallet flagged as an investment.
- **Covers:** Foreign-currency holdings
- **Business Value:** FX positions are tracked without being counted twice.
- **User Scenario:** Buying USD is a cross-currency transfer into a flagged wallet, and its average cost comes from the transfer amounts.
- **Functional Requirements:** Dated tracking periods on bank and other wallets (`investmentPeriods`, ADR-031), and an average-cost view.
- **Business Rules:** No separate holding exists, so it cannot be double-counted. Left out of available cash.
- **Financial Impact:** Holdings shows it once. No income or expense.
- **Dependencies:** F-01.10, F-01.04
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-023, ADR-026, ADR-001. Backlog: EP-043. Other: S34, S24, S27; INV-D10
- **Acceptance Criteria:** The wallet is never also counted as a holding.
- **Open Questions:** None. Built in Batch 13 PR C (PR #125, 1d7106b) and PR D (PR #127, a9a4ce5) on web and Android, screen S34.

#### F-09.07 Investment performance history

- **Feature ID:** F-09.07
- **Feature Name:** Investment performance history
- **Module:** 9. Investments
- **Description:** Cost, value and gains over time.
- **Covers:** Investment performance history; Investment performance
- **Business Value:** Users can see how a holding has done.
- **User Scenario:** A chart of gold value at each manual price date against cost.
- **Functional Requirements:** Proposed: calculated from trades and dated prices, never stored.
- **Business Rules:** Labelled as an estimate. Between prices it shows no invented values.
- **Financial Impact:** None.
- **Dependencies:** F-09.04, F-09.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-031. Backlog: EP-060. Other: S24
- **Acceptance Criteria:** Each point reconciles with the trades and prices of its date.
- **Open Questions:** None. ADR-031 accepted 2026-12-21; the core is on `main` (Batch 13 PR C, PR #125, 1d7106b), the screens are PR D. Built in EP-060 (Batch 14, PR #133, cffc8a3): S24 shows cost, value, realized and unrealized gain per holding and investment wallet by month; simple gain over cost only.

### Module 10: Events and Trips

#### F-10.01 Events, vacations and trips

- **Feature ID:** F-10.01
- **Feature Name:** Events, vacations and trips
- **Module:** 10. Events and Trips
- **Description:** Named events with dates that collect related spending.
- **Covers:** Events; Vacations and trips; Event and trip creation
- **Business Value:** "What did the wedding cost?" gets an answer.
- **User Scenario:** A user creates "Dubai trip, 1 to 5 Dec" and links expenses to it.
- **Functional Requirements:** Name, dates, optional budget, participants.
- **Business Rules:** Proposed rules in ADR-045. No ledger effect.
- **Financial Impact:** None.
- **Dependencies:** F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-020, ADR-045. Backlog: EP-039. Other: S25
- **Acceptance Criteria:** Events can be created and edited offline.
- **Open Questions:** None beyond ADR-033's acceptance.

#### F-10.02 Event budgets and budget versus actual

- **Feature ID:** F-10.02
- **Feature Name:** Event budgets and budget versus actual
- **Module:** 10. Events and Trips
- **Description:** An optional budget per event, compared with actual spending.
- **Covers:** Event budgets; Budget versus actual
- **Business Value:** Trips stay on plan.
- **User Scenario:** Trip budget 5,000, actual 5,600: shown as 112%.
- **Functional Requirements:** Per currency. Refunds net through the original's links (proposed).
- **Business Rules:** Event budgets never join "total budgeted". This extends ADR-006's scope.
- **Financial Impact:** None on money.
- **Dependencies:** F-10.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-045, ADR-006. Backlog: EP-039, EP-061. Other: S25
- **Acceptance Criteria:** Event budgets never join total budgeted, and actual reconciles with linked transactions.
- **Open Questions:** Is event budget spend gross or net of refunds? Proposed: net.

#### F-10.03 Linked transactions

- **Feature ID:** F-10.03
- **Feature Name:** Linked transactions
- **Module:** 10. Events and Trips
- **Description:** Attach transactions to an event.
- **Covers:** Linked transactions; Transaction attribution
- **Business Value:** Spending can be grouped without changing it.
- **User Scenario:** One hotel expense links to "Dubai trip".
- **Functional Requirements:** Links through `record_links`, with an `eventIds` filter.
- **Business Rules:** A link never reverses or reposts. An expense in two events does not inflate total spending.
- **Financial Impact:** None.
- **Dependencies:** F-10.01, F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-020, ADR-024, ADR-045. Backlog: EP-039. Other: S04, S25; INV-D6
- **Acceptance Criteria:** Event totals reconcile with linked transactions.
- **Open Questions:** None

#### F-10.04 Spending by participant

- **Feature ID:** F-10.04
- **Feature Name:** Spending by participant
- **Module:** 10. Events and Trips
- **Description:** How much of an event each person accounts for.
- **Covers:** Spending by participant; Event participants
- **Business Value:** Group trips can be understood per person.
- **User Scenario:** A trip with three people shows each person's share of 6,000.
- **Functional Requirements:** Uses shares where they exist, and otherwise shows "unassigned".
- **Business Rules:** Proposed; rows can overlap unless shares total exactly 100%.
- **Financial Impact:** None.
- **Dependencies:** F-10.03, F-06.04
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-045, ADR-028. Backlog: EP-039, EP-061. Other: S25
- **Acceptance Criteria:** Participant totals plus unassigned equal the event total.
- **Open Questions:** None. Accepted with EP-061 (Release 2 plan, D6, 2026-12-23) and built in S25 (Batch 14, PR #134, edbdb7a), from EP-040's shares.

#### F-10.05 Event categories and history

- **Feature ID:** F-10.05
- **Feature Name:** Event categories and history
- **Module:** 10. Events and Trips
- **Description:** An event's breakdown by category, and a list of past events.
- **Covers:** Event expense categories; Event spending by category; Event history
- **Business Value:** Compare trips and see where the money went.
- **User Scenario:** Last year's trip spent 40% on hotels, this year's 55%.
- **Functional Requirements:** Category breakdown in S25, with a list of events.
- **Business Rules:** Totals reconcile with S03 for the same filter.
- **Financial Impact:** None.
- **Dependencies:** F-10.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-045. Backlog: EP-039, EP-061. Other: S25
- **Acceptance Criteria:** Category totals reconcile with S03 for the event.
- **Open Questions:** None. Accepted with EP-061 (Release 2 plan, D6, 2026-12-23) and built in S25 (Batch 14, PR #134, edbdb7a).

### Module 11: Tags and Merchants

#### F-11.01 Custom tags

- **Feature ID:** F-11.01
- **Feature Name:** Custom tags
- **Module:** 11. Tags and Merchants
- **Description:** Free labels, several per transaction.
- **Covers:** Custom tags; Multiple tags per transaction
- **Business Value:** Users can slice spending in their own way.
- **User Scenario:** A dinner is tagged "work" and "client".
- **Functional Requirements:** Tag records and links.
- **Business Rules:** Unique per owner, ignoring case. Adding a tag never posts. Two devices adding the same tag create one link.
- **Financial Impact:** None. A transaction with several tags counts once.
- **Dependencies:** F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-020, ADR-045. Backlog: EP-039. Other: S04; INV-D6
- **Acceptance Criteria:** Tags are idempotent across retries and do not change totals.
- **Open Questions:** None

#### F-11.02 Tag filtering and reports

- **Feature ID:** F-11.02
- **Feature Name:** Tag filtering and reports
- **Module:** 11. Tags and Merchants
- **Description:** Filter and total by tag.
- **Covers:** Tag-based filtering; Tag filtering and reports
- **Business Value:** "How much did work trips cost?"
- **User Scenario:** Filtering S03 by "work" lists matching transactions and a total.
- **Functional Requirements:** A `tagIds` facet in `FilterSpec`.
- **Business Rules:** Breakdown screens state that rows can overlap.
- **Financial Impact:** None.
- **Dependencies:** F-11.01, F-15.15
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-024, ADR-045. Backlog: EP-039, EP-052. Other: S03, S19
- **Acceptance Criteria:** Tag totals reconcile with transaction queries.
- **Open Questions:** None

#### F-11.03 Merchant records and notes

- **Feature ID:** F-11.03
- **Feature Name:** Merchant records and notes
- **Module:** 11. Tags and Merchants
- **Description:** Businesses you buy from, separate from contacts, with notes.
- **Covers:** Merchant records; Merchant notes; Merchant notes and comparisons; Payee / Merchant on templates
- **Business Value:** Spending is tied to the shop, and notes are kept with it.
- **User Scenario:** "Corner Market" with the note "better prices on Tuesdays".
- **Functional Requirements:** Merchant table and links. Built (EP-045, PR #118, merged 2026-12-19, 93a6ea7; ADR-053): S31 on web and Android: add, edit, delete; an id derived from the normalized name, so two devices make one record; a rename onto a name in use is refused; a Merchant field on S04 for income and expenses, shown on S05; linking posts nothing.
- **Business Rules:** A merchant is a business, distinct from a contact. Notes are metadata.
- **Financial Impact:** None.
- **Dependencies:** F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-020, ADR-033, ADR-053. Backlog: EP-045. Other: S04, S26
- **Acceptance Criteria:** Merchants can be added and linked offline without any ledger entry.
- **Open Questions:** None. Merging duplicates is deferred (ADR-053, M7).

#### F-11.04 Restaurant ratings

- **Feature ID:** F-11.04
- **Feature Name:** Restaurant ratings
- **Module:** 11. Tags and Merchants
- **Description:** A personal rating of a merchant.
- **Covers:** Restaurant ratings; Ratings
- **Business Value:** Remember which places were good.
- **User Scenario:** A user rates a restaurant 4 out of 5.
- **Functional Requirements:** Proposed: 1 to 5, on the merchant. Built (EP-045, PR #118, merged 2026-12-19, 93a6ea7; ADR-053): a rating of 1 to 5 on the merchant, on its S31 form and detail.
- **Business Rules:** Ratings never affect money.
- **Financial Impact:** None.
- **Dependencies:** F-11.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-053. Backlog: EP-045. Other: S26
- **Acceptance Criteria:** A rating can be set and changed with no financial effect.
- **Open Questions:** None. Ratings are on the merchant only, not on a visit (ADR-053, M8).

#### F-11.05 Merchant history and analytics

- **Feature ID:** F-11.05
- **Feature Name:** Merchant history and analytics
- **Module:** 11. Tags and Merchants
- **Description:** A merchant's transactions and totals.
- **Covers:** Merchant transaction history; Merchant spending history; Merchant spending analytics
- **Business Value:** See how much goes where.
- **User Scenario:** "Spent 2,400 at Corner Market this year."
- **Functional Requirements:** A `merchantIds` filter, and S26. Built (EP-045, PR #118, merged 2026-12-19, 93a6ea7; ADR-053): S31 detail shows spending by month per currency (expenses less refunds) and the latest transactions; each month opens S03 on the merchant filter; S03 and S19 gain a merchant filter and chip. The S26 dashboard stays with EP-062.
- **Business Rules:** Per currency. Rows can overlap.
- **Financial Impact:** None.
- **Dependencies:** F-11.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024, ADR-033, ADR-053. Backlog: EP-045, EP-062. Other: S26, S03
- **Acceptance Criteria:** Totals reconcile with S03 for the same merchant filter.
- **Open Questions:** None

### Module 12: Receipts and Attachments

#### F-12.01 Transaction photos, receipt capture and camera

- **Feature ID:** F-12.01
- **Feature Name:** Transaction photos, receipt capture and camera
- **Module:** 12. Receipts and Attachments
- **Description:** Add a photo or file to a transaction, from the camera or gallery.
- **Covers:** Transaction photos; Receipt capture; Camera integration; Camera capture
- **Business Value:** Proof of purchase stays with the record.
- **User Scenario:** A user photographs a receipt while logging an expense, offline.
- **Functional Requirements:** Capture or choose on S04 and S18. EP-094 adds `expo-image-picker` and `expo-image-manipulator` on Android (approved 2026-11-18, D8); web needs none. Built (EP-094, PR #68): photos on income, expenses, refunds and transfers, from the camera or gallery on Android and a file or the camera on web, at most 5 per record, scaled to 2048 px and re-encoded as JPEG without EXIF (EP-094). Receipt capture on S18 stays with EP-017.
- **Business Rules:** Permission only when used, and refusal never blocks saving. Images and PDF, 10 MB per file (blueprint S18).
- **Financial Impact:** None.
- **Dependencies:** F-01.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-042. Backlog: EP-094, EP-017. Other: S04, S18, docs/architecture/roadmap-draft-2026-11-15.md
- **Acceptance Criteria:** The attachment remains available offline after creation.
- **Open Questions:** None beyond ADR-033's acceptance. Photos come first in EP-094 (split from EP-017 on 2026-11-15, R6): device only (R8), in backups but never in CSV (R7). Receipt capture on S18 built in EP-017 (PR #116).

#### F-12.02 Receipt attachments and viewer

- **Feature ID:** F-12.02
- **Feature Name:** Receipt attachments and viewer
- **Module:** 12. Receipts and Attachments
- **Description:** View and remove attachments.
- **Covers:** Receipt attachments
- **Business Value:** Find a receipt when returning an item.
- **User Scenario:** A user opens a transaction and views its receipt full-screen.
- **Functional Requirements:** S18 preview and full view; removal. Built (EP-094, PR #68): S05 and the refund detail list the photos; a viewer zooms (buttons and double tap, plus keyboard, wheel and pinch on web) and steps between them; removing one asks first and changes nothing financial; S03 marks rows with photos (EP-094). S18 stays with EP-017.
- **Business Rules:** Removing an attachment changes nothing financial. Templates do not copy receipts.
- **Financial Impact:** None.
- **Dependencies:** F-12.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-042. Backlog: EP-094, EP-017. Other: S18
- **Acceptance Criteria:** Safe deletion: the transaction is unchanged.
- **Open Questions:** None S18 built in EP-017 (PR #116).

#### F-12.03 Receipt line items, quantities and unit prices

- **Feature ID:** F-12.03
- **Feature Name:** Receipt line items, quantities and unit prices
- **Module:** 12. Receipts and Attachments
- **Description:** Manually entered receipt lines.
- **Covers:** Receipt line items; Quantities; Unit prices; Quantities and prices
- **Business Value:** Know what was bought, not only the total.
- **User Scenario:** "2 x milk at 6.50 = 13.00", and so on, totalling the payment.
- **Functional Requirements:** Description, quantity, unit price, line total and optional category. Built (EP-017, PR #115 and PR #116, merged 2026-12-15, f6f1a55; ADR-052): S18 on web and Android, opened from S05: items with quantity, unit, unit price, line total, discount and tax; receipt-wide discount, VAT (included or added) and rounding; Save draft; Confirm reviews the categories, then sets them on the payment without posting; Needs review when what was paid no longer matches; a receipt of a deleted expense or purchase keeps its state.
- **Business Rules:** A confirmed receipt's total must equal its payment. Exact decimals or minor units, never floating point.
- **Financial Impact:** None beyond allocations.
- **Dependencies:** F-12.02, F-12.04
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-052. Backlog: EP-017. Other: S18
- **Acceptance Criteria:** A confirmed receipt matches its payment's total.
- **Open Questions:** None

#### F-12.04 Multiple category allocations

- **Feature ID:** F-12.04
- **Feature Name:** Multiple category allocations
- **Module:** 12. Receipts and Attachments
- **Description:** One payment across several categories.
- **Covers:** Multiple category allocations; Multiple categories within one receipt
- **Business Value:** A supermarket receipt covers groceries and household goods but is one bank line.
- **User Scenario:** A 300 SAR receipt: 200 Food and 100 Household, with one ledger entry for 300.
- **Functional Requirements:** `allocations` on the transaction, up to 200. Lines are entered as amounts (EP-048 D4); a refund of a split expense is spread over its lines by the largest-remainder method (D3).
- **Business Rules:** A transaction has one `categoryId` or allocations, never both. They sum exactly to the amount. Older apps treat it as read-only, and reports warn. Priority stays on the transaction.
- **Financial Impact:** One ledger entry. Category totals and budgets count each line once.
- **Dependencies:** F-01.14, F-02.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-022. Backlog: EP-048. Other: S04, S10; INV-D8
- **Acceptance Criteria:** Allocations sum exactly to the payment, with one ledger entry, and each line counts once.
- **Open Questions:** None

#### F-12.05 Transaction groups

- **Feature ID:** F-12.05
- **Feature Name:** Transaction groups
- **Module:** 12. Receipts and Attachments
- **Description:** Several payments for one purchase.
- **Covers:** Transaction groups; Transaction groups and allocations
- **Business Value:** One receipt paid partly by cash and partly by card stays together.
- **User Scenario:** A 500 purchase, 200 cash and 300 card: two transactions in one group.
- **Functional Requirements:** Optional `transaction_groups`; one atomic command to create, revise and void. Built (EP-017, PR #115 and PR #116, merged 2026-12-15, f6f1a55; ADR-052): S04 "Pay from several wallets" (2 to 10 payments in one currency, a card per payment); S05 lists the payments with original, refunded and net amounts, and "Purchase deleted" with the original before deletion once all are deleted; Delete this payment or the whole purchase; S03 marks the payments.
- **Business Rules:** The group holds no money, and its total is derived. Most purchases need none.
- **Financial Impact:** Each member posts its own entry.
- **Dependencies:** F-12.04
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-022, ADR-052. Backlog: EP-017 (moved from EP-048, owner 2026-11-30, D1). Other: S05
- **Acceptance Criteria:** The group total equals its members' sum, and a retry creates no duplicates.
- **Open Questions:** None

#### F-12.06 Duplicate receipt detection

- **Feature ID:** F-12.06
- **Feature Name:** Duplicate receipt detection
- **Module:** 12. Receipts and Attachments
- **Description:** Warn when a receipt looks already recorded.
- **Covers:** Duplicate receipt detection
- **Business Value:** Stops the same expense being entered twice.
- **User Scenario:** Scanning the same receipt again shows "This may already be recorded".
- **Functional Requirements:** Same image hash, or same merchant, date and total. Built (EP-017, PR #115 and PR #116, merged 2026-12-15, f6f1a55; ADR-052): S18 warns of another receipt with the same merchant, date and total, and of a payment photo identical to one on another record (this device only), each linking to the other record.
- **Business Rules:** Only warns. The user decides, and nothing is blocked or merged.
- **Financial Impact:** Helps prevent double entry. Posts nothing.
- **Dependencies:** F-12.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-052. Backlog: EP-017. Other: S18
- **Acceptance Criteria:** A repeated receipt warns, and the user can still save.
- **Open Questions:** None

#### F-12.07 Attachment storage, privacy and asset attachments

- **Feature ID:** F-12.07
- **Feature Name:** Attachment storage, privacy and asset attachments
- **Module:** 12. Receipts and Attachments
- **Description:** How files are stored, protected and synced, for any record.
- **Covers:** Asset attachments; Attachment storage and privacy; Attachment handling
- **Business Value:** Receipts and deeds are sensitive.
- **User Scenario:** A deed attached to an asset stays on the device until the user opts into sync.
- **Functional Requirements:** Local first. Encrypted where the platform allows, and web limits disclosed. Upload only after opt-in, to private storage. Built (EP-094, PR #68): transaction photos stay on the device (ADR-042): encrypted files on Android (AES-256-GCM, key in Keystore), a separate IndexedDB database on web; not synced; in backups as format 3 encrypted segments, optional with "Include photos"; never in CSV. Asset photos are built the same way (EP-042 part 2, PR #123, ADR-029), and trade photos have their attachment subject (EP-043). Upload to private storage is not built.
- **Business Rules:** Location metadata removed where feasible. Private access policies and RLS.
- **Financial Impact:** None.
- **Dependencies:** F-16.08
- **Implementation Status:** Partial
- **Approval Status:** Proposed
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-042, ADR-008. Backlog: EP-017, EP-019. Other: S18
- **Acceptance Criteria:** A second user cannot read another user's files. Nothing uploads before opt-in.
- **Open Questions:** Upload to private storage waits for the ADR-008 legal review (R8). Settled: encrypted backups include photos (R7, ADR-042).

### Module 13: AI Features

#### F-13.01 AI receipt scanning

- **Feature ID:** F-13.01
- **Feature Name:** AI receipt scanning
- **Module:** 13. AI Features
- **Description:** Read a receipt image into a draft.
- **Covers:** AI receipt scanning; Receipt text extraction
- **Business Value:** Saves typing.
- **User Scenario:** A photo fills in total, date and merchant for review.
- **Functional Requirements:** A spike first, then the feature.
- **Business Rules:** Extracted data is only a draft until confirmed.
- **Financial Impact:** None until the user confirms.
- **Dependencies:** F-12.03, F-13.07
- **Implementation Status:** Planned
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-034. Backlog: EP-046. Other: S04, S18
- **Acceptance Criteria:** Extracted data is only a draft until the user confirms it.
- **Open Questions:** Provider, and on-device or server processing.
- **Blocked By:** AI provider, paid-service approval and legal review (OD-22, OD-24)

#### F-13.02 Merchant and product extraction

- **Feature ID:** F-13.02
- **Feature Name:** Merchant and product extraction
- **Module:** 13. AI Features
- **Description:** Pull merchant and product names out of a receipt.
- **Covers:** Merchant extraction; Product extraction
- **Business Value:** Feeds merchant and price history with little effort.
- **User Scenario:** A scan proposes "Corner Market", and lines of milk and bread.
- **Functional Requirements:** Proposed lines are reviewed before saving.
- **Business Rules:** Nothing saves without confirmation.
- **Financial Impact:** None.
- **Dependencies:** F-13.01, F-14.01
- **Implementation Status:** Planned
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-034. Backlog: EP-046. Other: S18
- **Acceptance Criteria:** Extracted values appear in review and are editable.
- **Open Questions:** None beyond ADR-034's acceptance.
- **Blocked By:** AI provider, paid-service approval and legal review (OD-22, OD-24)

#### F-13.03 Suggested categories

- **Feature ID:** F-13.03
- **Feature Name:** Suggested categories
- **Module:** 13. AI Features
- **Description:** Preselect a likely category that the user can change.
- **Covers:** Suggested categories; AI category suggestions
- **Business Value:** Faster entry.
- **User Scenario:** "Coffee shop" suggests Food › Coffee.
- **Functional Requirements:** Proposed: on-device rules tried first.
- **Business Rules:** Always changeable. Never posts by itself.
- **Financial Impact:** None.
- **Dependencies:** F-13.07
- **Implementation Status:** Proposed
- **Approval Status:** Proposed
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-034. Backlog: EP-068. Other: S04
- **Acceptance Criteria:** A suggestion can always be changed before saving.
- **Open Questions:** None beyond ADR-034's acceptance.
- **Blocked By:** AI provider, paid-service approval and legal review (OD-22, OD-24)

#### F-13.04 Voice and chat transaction entry

- **Feature ID:** F-13.04
- **Feature Name:** Voice and chat transaction entry
- **Module:** 13. AI Features
- **Description:** Describe a transaction by voice or chat, to get a draft.
- **Covers:** Voice transaction entry; Chat transaction entry
- **Business Value:** Hands-free capture.
- **User Scenario:** "Spent 40 on lunch from cash" opens S04 filled in.
- **Functional Requirements:** Drafts open S04. `origin` records `voice` or `chat`.
- **Business Rules:** Manual entry works offline without them.
- **Financial Impact:** None until confirmed.
- **Dependencies:** F-13.05, F-13.07
- **Implementation Status:** Planned
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-034, ADR-020. Backlog: EP-047. Other: S04
- **Acceptance Criteria:** Drafts open S04 and never post without confirmation.
- **Open Questions:** Provider.
- **Blocked By:** AI provider, paid-service approval and legal review (OD-22, OD-24)

#### F-13.05 AI drafts and user confirmation

- **Feature ID:** F-13.05
- **Feature Name:** AI drafts and user confirmation
- **Module:** 13. AI Features
- **Description:** All AI output is a draft.
- **Covers:** AI transaction drafts; User confirmation; User confirmation before posting
- **Business Value:** The ledger stays under the user's control.
- **User Scenario:** The user reviews, changes the amount and saves.
- **Functional Requirements:** Every AI path ends in S04 or receipt review.
- **Business Rules:** Decided by the owner: AI-generated transactions never post automatically.
- **Financial Impact:** None until the user saves.
- **Dependencies:** F-01.07
- **Implementation Status:** Designed
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-034. Backlog: EP-046, EP-047. Other: S04
- **Acceptance Criteria:** A test proves no AI path can post without a user save.
- **Open Questions:** None

#### F-13.06 Factual spending insights

- **Feature ID:** F-13.06
- **Feature Name:** Factual spending insights
- **Module:** 13. AI Features
- **Description:** Descriptive summaries of the user's own data.
- **Covers:** Spending insights; Factual spending insights; Unusual spending patterns
- **Business Value:** Patterns become visible without advice.
- **User Scenario:** "Restaurants are up 30% on last month", linking to the transactions.
- **Functional Requirements:** Trends, category comparisons, budget variances, merchant price comparisons, recurring summaries, unusual patterns.
- **Business Rules:** Decided by the owner: factual only, no personalized investment advice. Proposed: figures come only from domain functions.
- **Financial Impact:** None.
- **Dependencies:** F-15.11, F-13.07
- **Implementation Status:** Proposed
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-034. Backlog: EP-068. Other: S02, S10
- **Acceptance Criteria:** Each figure matches its source dashboard, and no insight gives investment advice.
- **Open Questions:** Can insights run on the device with no provider?
- **Blocked By:** AI provider decision, unless insights run on the device (OD-22, OD-23)

#### F-13.07 AI privacy and provider controls

- **Feature ID:** F-13.07
- **Feature Name:** AI privacy and provider controls
- **Module:** 13. AI Features
- **Description:** What may leave the device, and who processes it.
- **Covers:** Privacy and provider controls; AI privacy and provider requirements
- **Business Value:** Financial data is sensitive, and consent must be real.
- **User Scenario:** A user turns on scanning after being told what is sent and to whom.
- **Functional Requirements:** Proposed: opt-in per feature, data minimization, turn off at any time.
- **Business Rules:** No training on user data, by contract. Legal review and paid-service approval are required before EP-046 and EP-047.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Proposed
- **Approval Status:** Pending Decision
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-034, ADR-008. Backlog: EP-046, EP-047, EP-068. Other: S16
- **Acceptance Criteria:** Nothing leaves the device before opt-in, verified by a network test.
- **Open Questions:** Provider, on-device or server, paid-service approval, legal review.
- **Blocked By:** AI provider, paid-service approval and legal review (OD-22, OD-24)

### Module 14: Product and Price Intelligence

#### F-14.01 Product catalog

- **Feature ID:** F-14.01
- **Feature Name:** Product catalog
- **Module:** 14. Product and Price Intelligence
- **Description:** Products the user has bought.
- **Covers:** Product catalog
- **Business Value:** Makes price history possible.
- **User Scenario:** "Milk 1 L" is created from a receipt line.
- **Functional Requirements:** Proposed: name, optional brand, default unit. Built (EP-045, PR #118, merged 2026-12-19, 93a6ea7; ADR-053): S32 on web and Android: name, optional brand and default unit; an id derived from the normalized name; picked or added per item on S18.
- **Business Rules:** Purchases come from receipt lines.
- **Financial Impact:** None.
- **Dependencies:** F-12.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-053. Backlog: EP-045. Other: S26
- **Acceptance Criteria:** A product can be created from a receipt line.
- **Open Questions:** None. Merging duplicates is deferred (ADR-053, M7).

#### F-14.02 Product purchase and price history

- **Feature ID:** F-14.02
- **Feature Name:** Product purchase and price history
- **Module:** 14. Product and Price Intelligence
- **Description:** Each product's past purchases and prices.
- **Covers:** Product purchase history; Price history; Product price history
- **Business Value:** Users spot price creep.
- **User Scenario:** Milk: 6.00 in January, 6.50 in June.
- **Functional Requirements:** Calculated from receipt lines. Built (EP-045, PR #118, merged 2026-12-19, 93a6ea7; ADR-053): prices worked out on read from items on confirmed receipts that name the product; S32 detail lists the price history.
- **Business Rules:** Per currency and comparable unit.
- **Financial Impact:** None.
- **Dependencies:** F-14.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-053. Backlog: EP-045. Other: S26
- **Acceptance Criteria:** History matches the receipt lines.
- **Open Questions:** None

#### F-14.03 Merchant price comparison

- **Feature ID:** F-14.03
- **Feature Name:** Merchant price comparison
- **Module:** 14. Product and Price Intelligence
- **Description:** Compare one product's price across merchants.
- **Covers:** Merchant price comparison; Price comparison by merchant
- **Business Value:** Know where to buy.
- **User Scenario:** Milk at 6.50 at Corner Market and 6.20 at City Market.
- **Functional Requirements:** A comparison table in S26. Built (EP-045, PR #118, merged 2026-12-19, 93a6ea7; ADR-053): S32 detail shows the lowest price with its merchant; S31 detail lists the products bought there with their latest price. The S26 comparison table stays with EP-062.
- **Business Rules:** Per currency and unit, with no inferred conversion.
- **Financial Impact:** None.
- **Dependencies:** F-14.02, F-11.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-053. Backlog: EP-045, EP-062. Other: S26
- **Acceptance Criteria:** Comparisons stay per currency and unit.
- **Open Questions:** None

#### F-14.04 Lowest price and price trends

- **Feature ID:** F-14.04
- **Feature Name:** Lowest price and price trends
- **Module:** 14. Product and Price Intelligence
- **Description:** Historical lowest price and direction over time.
- **Covers:** Lowest historical price; Historical lowest prices; Price trends
- **Business Value:** Know a good deal when you see one.
- **User Scenario:** "Lowest you paid: 5.75, in March."
- **Functional Requirements:** Calculated, in S26. Built (EP-045, PR #118, merged 2026-12-19, 93a6ea7; ADR-053): S32 shows the latest and lowest price per currency and unit, and the change since the previous purchase. Trend charts stay with EP-062.
- **Business Rules:** From recorded purchases only, never an outside price feed.
- **Financial Impact:** None.
- **Dependencies:** F-14.02
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-053. Backlog: EP-045, EP-062. Other: S26
- **Acceptance Criteria:** The figure matches the lowest receipt line for the product.
- **Open Questions:** None.

#### F-14.05 Quantity and unit normalization

- **Feature ID:** F-14.05
- **Feature Name:** Quantity and unit normalization
- **Module:** 14. Product and Price Intelligence
- **Description:** Compare prices across sizes of one measure.
- **Covers:** Quantity and unit normalization; Product quantity and unit normalization
- **Business Value:** 1 kg against 500 g becomes comparable.
- **User Scenario:** 500 g at 6.00 and 1 kg at 10.00 show as 12.00/kg and 10.00/kg.
- **Functional Requirements:** Proposed: exact factors within one measure. Incomparable units are shown apart. Built (EP-045, PR #118, merged 2026-12-19, 93a6ea7; ADR-053): mass, volume and count compare by exact factors; any other unit compares only with itself, on its own card (M6). Nothing is converted between currencies.
- **Business Rules:** Not currency conversion; no rate is inferred.
- **Financial Impact:** None.
- **Dependencies:** F-14.02
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-033, ADR-001, ADR-053. Backlog: EP-045. Other: S26
- **Acceptance Criteria:** Normalized prices are exact, and incomparable units are never combined.
- **Open Questions:** None.

### Module 15: Dashboards and Analytics

#### F-15.01 Main Financial Dashboard

- **Feature ID:** F-15.01
- **Feature Name:** Main Financial Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** The home screen: balances, income, expenses, priorities, categories and trend for a period.
- **Covers:** Main Financial Dashboard
- **Business Value:** The first answer to "how am I doing?"
- **User Scenario:** A user opens the app and sees this month's income, expenses and closing balance, then taps through to the transactions.
- **Functional Requirements:** S02 exists as a fixed screen with period (week, month, custom), currency, opening, closing, income, expense, priority breakdown, category shares and trend. EP-050 moves it onto the framework with no redesign, and EP-051 adds indicators.
- **Business Rules:** This week starts on Sunday. Selected currency and period apply to every tile. No placeholder amount appears.
- **Financial Impact:** Read only.
- **Dependencies:** F-01.21
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-024. Backlog: EP-012, EP-050, EP-051. Other: S02; `packages/domain/test/dashboard.test.ts`; `apps/web/test/dashboard.spec.ts`; `apps/mobile/e2e/dashboard.yaml`; `apps/web/test/indicators.spec.ts`; `apps/mobile/e2e/indicators.yaml`; `apps/mobile/e2e/indicators-ar.yaml`
- **Acceptance Criteria:** Today's aggregates reconcile with the ledger. Existing S02 tests pass unchanged after the move.
- **Open Questions:** None. Batch 3 (PR #43, on `main`) moves S02 onto the widget registry with no redesign and adds Balances, Savings and Budgets this month below today's content.

#### F-15.02 Income & Expense Dashboard

- **Feature ID:** F-15.02
- **Feature Name:** Income & Expense Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** Statistics and trends by category and period.
- **Covers:** Income & Expense Dashboard
- **Business Value:** Shows where the money goes over time.
- **User Scenario:** A user compares the last three months by category.
- **Functional Requirements:** S10 exists as a fixed screen with one currency at a time, presets, grouping and averages. EP-054 moves it onto the framework.
- **Business Rules:** A partial month counts by its share of days. Periods before the first entry or after today are not counted. CSV export waits for EP-027.
- **Financial Impact:** Read only.
- **Dependencies:** F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024. Backlog: EP-014, EP-054. Other: S10; `packages/domain/test/statistics.test.ts`; `apps/web/test/statistics.spec.ts`; `apps/mobile/e2e/statistics.yaml`; `apps/mobile/test/statistics.test.tsx`; `packages/application/test/statistics.test.ts`
- **Acceptance Criteria:** Totals reconcile with S03 for the same filters.
- **Open Questions:** D7: the monthly average crashes the screen near the largest supported amounts (EP-049). EP-054 moved S10 onto the dashboard framework (Batch 14, PR #132, 3599362); its period, trend unit and custom range survive a reload.

#### F-15.03 Assets Dashboard

- **Feature ID:** F-15.03
- **Feature Name:** Assets Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** Asset values, costs and income.
- **Covers:** Assets Dashboard
- **Business Value:** An overview of owned property.
- **User Scenario:** A user sees attributable values of a car and land, marked as estimates.
- **Functional Requirements:** S23, with its module only.
- **Business Rules:** Values use the attributable share. Running costs stay expenses. Valuation changes are not cash.
- **Financial Impact:** Read only.
- **Dependencies:** F-07.01, F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024, ADR-023. Backlog: EP-059. Other: S23
- **Acceptance Criteria:** Values use the attributable share, and valuation changes are not cash.
- **Open Questions:** None

#### F-15.04 Net Worth Dashboard

- **Feature ID:** F-15.04
- **Feature Name:** Net Worth Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** Assets and holdings minus liabilities.
- **Covers:** Net Worth Dashboard; Net worth
- **Business Value:** The whole financial picture in one place.
- **User Scenario:** Per currency: wallets + assets + gold − debts.
- **Functional Requirements:** S27, from one domain function. A combined figure appears only as a labelled estimate.
- **Business Rules:** Each wallet, asset, holding and debt counts exactly once. A wallet flagged as an investment is not also a holding.
- **Financial Impact:** Read only.
- **Dependencies:** F-08.01, F-07.01, F-09.01, F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-023, ADR-024. Backlog: EP-044. Other: S27; INV-D10
- **Acceptance Criteria:** Each item counts exactly once.
- **Open Questions:** None Built in EP-044 (Batch 14, PR #130, 492018c, and PR #133, cffc8a3): S27 on web and Android.

#### F-15.05 Budget Dashboard

- **Feature ID:** F-15.05
- **Feature Name:** Budget Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** Budgets on the shared framework.
- **Covers:** Budget Dashboard
- **Business Value:** Budgets stay consistent with every other screen.
- **User Scenario:** S08 looks the same but shares its components.
- **Functional Requirements:** S08 exists as a fixed screen. EP-055 moves it.
- **Business Rules:** Nested budgets are never added twice.
- **Financial Impact:** Read only.
- **Dependencies:** F-02.05, F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024. Backlog: EP-013, EP-055. Other: S08; AT-05
- **Acceptance Criteria:** AT-05 still passes.
- **Open Questions:** None EP-055 moved S08 onto the dashboard framework (Batch 14, PR #132, 3599362); AT-05 passes.

#### F-15.06 Family Spending Dashboard

- **Feature ID:** F-15.06
- **Feature Name:** Family Spending Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** Spending by person.
- **Covers:** Family Spending Dashboard
- **Business Value:** A household view.
- **User Scenario:** Each child's spending this year.
- **Functional Requirements:** S22, with its module only.
- **Business Rules:** Shares are counted once.
- **Financial Impact:** Read only.
- **Dependencies:** F-06.07, F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024. Backlog: EP-058. Other: S22
- **Acceptance Criteria:** Person totals reconcile with transaction totals.
- **Open Questions:** None Built in EP-058 (PR #109, 2951a7e).

#### F-15.07 Debt & Installment Dashboard

- **Feature ID:** F-15.07
- **Feature Name:** Debt & Installment Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** Debts, installments and upcoming payments.
- **Covers:** Debt & Installment Dashboard; Debt and installment dashboards
- **Business Value:** A clear view of obligations.
- **User Scenario:** Expenses, cash payments and outstanding principal shown as three separate figures.
- **Functional Requirements:** S21, with its modules only. Built (EP-057, PR #113, merged 2026-12-14, 781bf40): under More, from S15 and Home; owed and owed to me, overdue, the next 30 days, expected interest and Coming up as of today; period figures (This month by default, Last month, This year, All time, a custom range) one currency at a time; a Debt-related S03 filter that reconciles with its figures; progress from cash paid only; web and Android.
- **Business Rules:** The three figures are never added together.
- **Financial Impact:** Read only.
- **Dependencies:** F-08.02, F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R2
- **Related References:** ADRs: ADR-021, ADR-024. Backlog: EP-057. Other: S21
- **Acceptance Criteria:** The figures are shown apart and satisfy the ADR-021 invariants.
- **Open Questions:** None

#### F-15.08 Investment Dashboard

- **Feature ID:** F-15.08
- **Feature Name:** Investment Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** Holdings, cost and gains.
- **Covers:** Investment Dashboard
- **Business Value:** How investments are doing.
- **User Scenario:** Gold at manual prices, labelled as an estimate.
- **Functional Requirements:** S24, with its module only.
- **Business Rules:** Value is hidden when a needed rate is missing.
- **Financial Impact:** Read only.
- **Dependencies:** F-09.05, F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-023, ADR-024. Backlog: EP-060. Other: S24
- **Acceptance Criteria:** Cost basis matches ADR-023's worked examples.
- **Open Questions:** None Built in EP-060 (Batch 14, PR #133, cffc8a3): S24 on web and Android.

#### F-15.09 Events & Trips Dashboard

- **Feature ID:** F-15.09
- **Feature Name:** Events & Trips Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** Event spending and budgets.
- **Covers:** Events & Trips Dashboard
- **Business Value:** The cost of each event at a glance.
- **User Scenario:** A trip's budget versus actual, by category.
- **Functional Requirements:** S25, with its module only.
- **Business Rules:** An expense in two events does not inflate total spending.
- **Financial Impact:** Read only.
- **Dependencies:** F-10.03, F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024. Backlog: EP-061. Other: S25
- **Acceptance Criteria:** Event totals reconcile with linked transactions.
- **Open Questions:** None Built in EP-061 (Batch 14, PR #134, edbdb7a): S25 on web and Android.

#### F-15.10 Merchant & Product Price Analytics Dashboard

- **Feature ID:** F-15.10
- **Feature Name:** Merchant & Product Price Analytics Dashboard
- **Module:** 15. Dashboards and Analytics
- **Description:** Merchant spending and product prices.
- **Covers:** Merchant & Product Price Analytics Dashboard
- **Business Value:** Shop smarter.
- **User Scenario:** The top five merchants and product price changes.
- **Functional Requirements:** S26, with its module only.
- **Business Rules:** Comparisons stay per currency and unit.
- **Financial Impact:** Read only.
- **Dependencies:** F-11.05, F-14.02, F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024. Backlog: EP-062. Other: S26
- **Acceptance Criteria:** No inferred conversion anywhere.
- **Open Questions:** None Built in EP-062 (Batch 14, PR #134, edbdb7a): S26 on web and Android; per product, unit and currency, never converted.

#### F-15.11 Shared analytics service

- **Feature ID:** F-15.11
- **Feature Name:** Shared analytics service
- **Module:** 15. Dashboards and Analytics
- **Description:** One data loader and shared terms behind every report, with cash-flow classes.
- **Covers:** Shared analytics services; Shared analytics service
- **Business Value:** Every platform shows the same figure.
- **User Scenario:** S02 and S10 agree on November's expenses, because they use one function.
- **Functional Requirements:** `loadAnalyticsData` and `dashboardData` in application, with pure metric functions in domain. Calculations are already pure and centralized; the shared loader does not exist.
- **Business Rules:** Screens never calculate money. Benchmarks are rerun against EP-037. No stored summaries without evidence.
- **Financial Impact:** Read only.
- **Dependencies:** F-01.15, F-01.14, F-16.06
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024. Backlog: EP-049. Other: `docs/architecture/dashboard-architecture.md`; `packages/domain/test/analytics.test.ts`; `packages/application/test/analytics.test.ts`
- **Acceptance Criteria:** S02, S08 and S10 show the same figures as before. Classes sum to closing minus opening.
- **Open Questions:** None. Batch 3 (PR #43, on `main`) adds `loadAnalyticsData`,, used by S02, S08 and S10.

#### F-15.12 Dashboard and widget registries

- **Feature ID:** F-15.12
- **Feature Name:** Dashboard and widget registries
- **Module:** 15. Dashboards and Analytics
- **Description:** Registries saying which dashboards and widgets exist, what data they need and when they apply.
- **Covers:** Dashboard registry; Widget registry
- **Business Value:** New modules add dashboards without rewriting screens.
- **User Scenario:** A widget with no data simply does not appear.
- **Functional Requirements:** Registries in application. A type-checked map requires a renderer on each platform.
- **Business Rules:** Show only what has data. A module registers its widgets when it ships.
- **Financial Impact:** None.
- **Dependencies:** F-15.11
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024. Backlog: EP-050. Other: `docs/architecture/dashboard-architecture.md`; `packages/application/test/widgets.test.ts`
- **Acceptance Criteria:** A widget with no data is not shown. A missing renderer is a compile error.
- **Open Questions:** None. Batch 3 (PR #43, on `main`) adds the widget registry; one dashboard (main) exists, and each platform maps every widget id to a renderer, checked by the type checker.

#### F-15.13 Reusable KPI cards and charts

- **Feature ID:** F-15.13
- **Feature Name:** Reusable KPI cards and charts
- **Module:** 15. Dashboards and Analytics
- **Description:** Shared components taken from today's screens.
- **Covers:** Reusable KPI cards; Reusable charts; Reusable components
- **Business Value:** Consistent look and behaviour.
- **User Scenario:** Every KPI has the same tile, and charts show text values beside bars.
- **Functional Requirements:** Extracted from S02, S08 and S10 with no redesign. CSS and View bars stay; no chart library.
- **Business Rules:** Colour is never the only signal.
- **Financial Impact:** None.
- **Dependencies:** F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024, ADR-012. Backlog: EP-050. Other: S02
- **Acceptance Criteria:** Existing S02 tests pass unchanged on web and mobile.
- **Open Questions:** Batch 3 (PR #43, on `main`) extracts S02's sections as widgets and adds a labelled `Fact` figure; S08 and S10 keep their own components (EP-054, EP-055). S08 and S10 moved onto the framework in EP-054 and EP-055 (PR #132).

#### F-15.14 Drill-down navigation

- **Feature ID:** F-15.14
- **Feature Name:** Drill-down navigation
- **Module:** 15. Dashboards and Analytics
- **Description:** Every summarizing metric links to the records behind it.
- **Covers:** Drill-down navigation
- **Business Value:** Any figure can be explained.
- **User Scenario:** Tapping "Total expenses" opens S03 filtered to that period.
- **Functional Requirements:** Exists today from S02 through `historyHref`. `DrillDown` generalizes it.
- **Business Rules:** Each metric carries the filter that lists its records.
- **Financial Impact:** None.
- **Dependencies:** F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024. Backlog: EP-012, EP-050. Other: S02, S03
- **Acceptance Criteria:** Drill-down totals equal the metric.
- **Open Questions:** Batch 3 (PR #43, on `main`) adds `drillDownFilter`, used by S02, S08 and S10, carrying the currency; a general `DrillDown` component waits for EP-054. Every dashboard (S02, S08, S10, S21 to S27) drills down through the shared S19 facets, each list equal to its figure (EP-054, PR #132, and the dashboards' own PRs).

#### F-15.15 Unified filters

- **Feature ID:** F-15.15
- **Feature Name:** Unified filters
- **Module:** 15. Dashboards and Analytics
- **Description:** One filter shape across S03, S10 and dashboards.
- **Covers:** Unified filters; Shared filters
- **Business Value:** Filters carry between screens and mean the same thing.
- **User Scenario:** A filter from S10 opens S03 with the same results.
- **Functional Requirements:** `FilterSpec` grows from `HistoryFilter`. Today there are three shapes. Currency is added first, and other facets with their modules.
- **Business Rules:** AND between facets, OR within one. Invalid link values are dropped. Main categories include their subcategories.
- **Financial Impact:** None.
- **Dependencies:** F-15.11, F-16.06
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024. Backlog: EP-052. Other: S03, S10, S19; INV-D12; `apps/web/test/indicators.spec.ts`
- **Acceptance Criteria:** Existing history links still work. Benchmarks are rerun against EP-037.
- **Open Questions:** None. Batch 3 (PR #43, on `main`) adds the currency facet to S19 and the shared filter; other facets come with their modules.

#### F-15.16 Widget preferences and ordering

- **Feature ID:** F-15.16
- **Feature Name:** Widget preferences and ordering
- **Module:** 15. Dashboards and Analytics
- **Description:** Show, hide and order widgets, with a preferred dashboard and defaults.
- **Covers:** Widget preferences; Widget ordering; Customizable widgets
- **Business Value:** Each person sees what matters to them.
- **User Scenario:** A user hides "Priorities" on their phone only.
- **Functional Requirements:** Stored per form factor, syncing when EP-021 allows. One table and migration. Batch 8 (D3 to D6): "Customize Home" shows or hides each Home section and moves it up or down, and sets the period (week or month) and currency Home opens with; Restore default. Phone (Android, web below 1,024 px) and desktop (web from 1,024 px) each have their own record; desktop keeps two columns and the order applies within each. The balance card is always first. "Opens with" on S16 General (owner, 2026-12-24, D1 to D4): Home or one dashboard (Budgets, Statistics, S21 to S27), per form factor, stored as an optional `preferredDashboard` in the same record (no schema version change, ADR-051). It opens only when the app starts on Home: Back and the Home tab return to Home, and a link, shortcut or reminder still opens its own screen.
- **Business Rules:** Unknown widget ids are kept, not dropped. Derived ids prevent duplicates: UUID v5 of profile, dashboard and form factor (D4). A synced settings-class record; when two devices change the same field, the newer change wins with no review entry (D5). In backups from format 5 (D6).
- **Financial Impact:** None.
- **Dependencies:** F-15.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024. Backlog: EP-053. Other: S02
- **Acceptance Criteria:** Preferences survive a restart offline. Two devices cannot create duplicate records.
- **Open Questions:** None. Moved to R2, after EP-021, by the owner on 2026-11-08 (D9); the preferred dashboard is built (owner, 2026-12-24).

#### F-15.17 Offline analytics

- **Feature ID:** F-15.17
- **Feature Name:** Offline analytics
- **Module:** 15. Dashboards and Analytics
- **Description:** All figures compute locally with no network.
- **Covers:** Offline analytics; Offline calculations
- **Business Value:** The app is useful anywhere.
- **User Scenario:** On a flight, S02, S08 and S10 all work.
- **Functional Requirements:** Local calculation with TanStack Query as the read cache. It works on these screens on Android; on web the service worker (EP-031, PR #44) lets the app open offline after one online visit.
- **Business Rules:** The server never computes dashboards. `networkMode` is `always`.
- **Financial Impact:** None.
- **Dependencies:** F-16.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-024, ADR-015. Backlog: EP-012, EP-013, EP-014, EP-031. Other: S02, S08, S10; `apps/mobile/e2e/dashboard.yaml`
- **Acceptance Criteria:** Each dashboard works in airplane mode on web and Android.
- **Open Questions:** Opening the web app offline is tested automatically in Chromium only; Firefox, WebKit and real Safari by hand only. iOS not tested.

#### F-15.18 Main dashboard indicators

- **Feature ID:** F-15.18
- **Feature Name:** Main dashboard indicators
- **Module:** 15. Dashboards and Analytics
- **Description:** Available cash, holdings, credit liabilities, operating savings, net cash flow, budget utilization and commitments.
- **Covers:** Available cash; Operating savings; Net cash flow; Financial commitments
- **Business Value:** Clear, separately named figures.
- **User Scenario:** Available cash 12,000; operating savings 2,000; net cash flow -500.
- **Functional Requirements:** EP-051 adds wallet, income, expense, savings, cash-flow and budget indicators. EP-056 adds upcoming and overdue commitments (R2): Home's "Coming up" card (PR #87) lists recurring entries waiting for confirmation, recurring dates in the next 7 days and debts due; installments join it with EP-038. `netMovement` exists in the domain and is unused.
- **Business Rules:** Available cash: active cash and bank wallets, plus `other` only when classified, never credit, investment, restricted or archived. Terms are never combined into one savings figure.
- **Financial Impact:** Read only.
- **Dependencies:** F-15.13, F-01.04, F-01.22
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024, ADR-026. Backlog: EP-051, EP-056. Other: S02; INV-D3, INV-D18; `packages/application/test/widgets.test.ts`; `apps/web/test/indicators.spec.ts`
- **Acceptance Criteria:** Each indicator reconciles with its source screen, in both languages, on web and mobile. No placeholder appears.
- **Open Questions:** Batch 3 (PR #43) adds the R1 indicators: balances, savings, net cash flow and budget utilization. Commitments (EP-056) are on `main` since PR #87 (Batch 8): Home's "Coming up" card, with installments since EP-038 PR B (PR #92).

#### F-15.19 Incomplete-report warning

- **Feature ID:** F-15.19
- **Feature Name:** Incomplete-report warning
- **Module:** 15. Dashboards and Analytics
- **Description:** A report that leaves out records it cannot read says so.
- **Covers:** Reports say when they are incomplete
- **Business Value:** A partial figure must never look complete.
- **User Scenario:** An older app receives a newer record, and shows "This report may be incomplete. Update the app."
- **Functional Requirements:** `reportCompleteness` in EP-049. It ships before sync.
- **Business Rules:** Balances stay right regardless. Allocated receipts and refunds on older apps trigger it.
- **Financial Impact:** None.
- **Dependencies:** F-15.11, F-16.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-022, ADR-024, ADR-025. Backlog: EP-049. Other: S02, S08, S10; INV-D17; `apps/web/test/indicators.spec.ts`
- **Acceptance Criteria:** The warning appears in English and Arabic for a fixture with newer records.
- **Open Questions:** None. Batch 3 (PR #43, on `main`) shows the notice on S02, S08 and S10 in English and Arabic; ledger entries of an unknown source are counted once EP-021's holding table exists.

### Module 16: Offline, Synchronization and Security

#### F-16.01 SQLite storage on mobile

- **Feature ID:** F-16.01
- **Feature Name:** SQLite storage on mobile
- **Module:** 16. Offline, Synchronization and Security
- **Description:** An encrypted local database on mobile.
- **Covers:** SQLite
- **Business Value:** Data lives on the device and is protected.
- **User Scenario:** A phone stores all data encrypted, with no account.
- **Functional Requirements:** `expo-sqlite` with SQLCipher, and the key in Keystore or Keychain.
- **Business Rules:** Android `allowBackup` is false. Spike passed on Android; iOS is not tested.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-008. Backlog: EP-003a, EP-005. Other: `packages/data-access/src/sqlite/expoDriver.ts`; `packages/data-access/test/sqlite.test.ts`; `docs/spikes/EP-003a.md`
- **Acceptance Criteria:** Conformance suite passes on SQLite. The database cannot be opened without the key.
- **Open Questions:** None

#### F-16.02 IndexedDB (Dexie) storage on web

- **Feature ID:** F-16.02
- **Feature Name:** IndexedDB (Dexie) storage on web
- **Module:** 16. Offline, Synchronization and Security
- **Description:** A local database in the browser.
- **Covers:** IndexedDB/Dexie
- **Business Value:** The web app works with no account.
- **User Scenario:** A user runs the app in a browser and keeps data there.
- **Functional Requirements:** Dexie 4.4.6, a multi-tab commit-time check with reload on conflict, and one database per profile.
- **Business Rules:** Web local encryption is limited and disclosed. Persistent storage is requested once at the end of onboarding.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-008, ADR-010. Backlog: EP-003a, EP-005. Other: `packages/data-access/src/indexeddb/dexieStore.ts`; `packages/data-access/browser/conformance.spec.ts`; `spikes/web-storage/browser/storage.spec.ts`
- **Acceptance Criteria:** Conformance passes in Chromium, Firefox and WebKit.
- **Open Questions:** None

#### F-16.03 Offline-first operation

- **Feature ID:** F-16.03
- **Feature Name:** Offline-first operation
- **Module:** 16. Offline, Synchronization and Security
- **Description:** All core use works without a network or account.
- **Covers:** Offline-first operations; Offline operation; Offline-first support
- **Business Value:** Local-only use must never need login.
- **User Scenario:** A new user finishes onboarding and logs expenses in airplane mode.
- **Functional Requirements:** Writes commit locally first. No optimistic ledger writes.
- **Business Rules:** Sync is opt-in. Logout never deletes local data.
- **Financial Impact:** None.
- **Dependencies:** F-16.01, F-16.02
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-007, ADR-015. Backlog: EP-005, EP-008, EP-010. Other: AT-10; `apps/mobile/e2e/onboarding-offline.yaml`; `apps/web/test/onboarding.spec.ts`; `packages/data-access/test/core.test.ts`
- **Acceptance Criteria:** Offline CRUD and dashboards work with no connection. Opening the web app offline depends on F-16.06.
- **Open Questions:** None

#### F-16.04 Schema migrations

- **Feature ID:** F-16.04
- **Feature Name:** Schema migrations
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Versioned local database upgrades that keep data.
- **Covers:** Schema migrations; Schema versioning
- **Business Value:** App updates never lose data.
- **User Scenario:** An update adds a table, and existing data stays.
- **Functional Requirements:** Migrations 1 to 7 on `main`. Migration 7 was checked on Android by upgrading with existing data. A failed migration rolls back.
- **Business Rules:** Additive and restricting changes are treated differently. A stored-schema snapshot guards changes.
- **Financial Impact:** Ledger rows are unchanged by any migration.
- **Dependencies:** F-16.01, F-16.02
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-018. Backlog: EP-005, EP-007, EP-034. Other: `packages/data-access/src/sqlite/schema.ts`; `packages/data-access/test/sqlite.test.ts`; `packages/contracts/test/stored-schemas.snapshot.json`
- **Acceptance Criteria:** Later migrations keep data, and a failing one rolls back.
- **Open Questions:** None

#### F-16.05 Forward compatibility

- **Feature ID:** F-16.05
- **Feature Name:** Forward compatibility
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Older apps stay safe with newer data.
- **Covers:** Forward compatibility
- **Business Value:** A mixed-version household loses nothing.
- **User Scenario:** An older phone sees "Entry from a newer version", with a correct balance.
- **Functional Requirements:** Unknown entries count in balances. Unknown fields survive saves. Newer records are read-only. Newer databases are refused.
- **Business Rules:** `DATA_FORMAT` is raised only for changes older apps cannot handle. The sync server publishes a minimum format.
- **Financial Impact:** Balances always correct.
- **Dependencies:** F-01.20
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-018. Backlog: EP-034. Other: `packages/contracts/src/compatibility.ts`; `packages/application/test/compatibility.test.ts`; `docs/ep-034/verification.md`; `packages/contracts/test/compatibility.test.ts`; `packages/domain/test/compatibility.test.ts`
- **Acceptance Criteria:** A fixture with newer-format entries keeps balances correct and hides nothing.
- **Open Questions:** None

#### F-16.06 Indexed lookups and performance baseline

- **Feature ID:** F-16.06
- **Feature Name:** Indexed lookups and performance baseline
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Measure and improve speed at 10,000 and 50,000 entries.
- **Covers:** Performance
- **Business Value:** The app stays fast for years of data.
- **User Scenario:** A phone with 50,000 entries still opens the dashboard within 2 seconds.
- **Functional Requirements:** Index lookups in both adapters, and a benchmark of saves, S02, S08, S10, filtering and refresh. Merged in PR #36 (PR A): the benchmark, indexed lookups and a baseline in `docs/ep-037/results.md`. Saves, S02 and S10 missed their targets at 50,000 entries. PR #37 (PR B) adds daily totals (ADR-037) and brings S02 and S10 within target. PR #38 (PR C) scopes saves, and every target is met at 50,000 entries. Android figures are emulator-only, and a real phone test comes before release.
- **Business Rules:** Targets: save at most 500 ms p95, dashboard at most 2 s p95. No stored summary without evidence and its own plan.
- **Financial Impact:** None; balances must match the full ledger.
- **Dependencies:** F-01.15, F-01.14, F-01.16
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-024. Backlog: EP-037. Other: `docs/architecture/dashboard-architecture.md`
- **Acceptance Criteria:** Results recorded against targets on a named device or labelled emulator-only.
- **Open Questions:** None

#### F-16.07 Web PWA

- **Feature ID:** F-16.07
- **Feature Name:** Web PWA
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Manifest, offline service worker and install prompt.
- **Covers:** Web offline loading
- **Business Value:** Web users can open the app offline and storage lasts longer.
- **User Scenario:** After one online visit, the app loads in airplane mode.
- **Functional Requirements:** A manifest and icons, a hand-written service worker with one cache per build, an update notice with Reload, and an Install button in S16 on Chromium, with Add to Home Screen steps on iOS Safari.
- **Business Rules:** An app update never leaves an old tab writing to a newer database. Installing makes persistence more likely and avoids Safari's 7-day deletion on iOS.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-010. Backlog: EP-031. Other: `apps/web/next.config.ts`
- **Acceptance Criteria:** Loads and works offline in the ADR-010 browsers, and can be installed.
- **Open Questions:** Merged in PR #44. Offline opening, updates and install are tested automatically in Chromium only, as Playwright routes service worker requests there; Firefox, real Safari and iOS install are not tested.

#### F-16.08 Supabase schema, data ownership and access controls

- **Feature ID:** F-16.08
- **Feature Name:** Supabase schema, data ownership and access controls
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Cloud tables with row-level security.
- **Covers:** Data ownership; Access controls; Supabase
- **Business Value:** One user can never see another's data.
- **User Scenario:** A second test user is refused every row and file of the first.
- **Functional Requirements:** First cloud migration (EP-019 plan, revision 2): 17 tables including movements, record links, refunds, rules, rule versions and occurrences; attachments come with EP-017. RLS on every table; financial tables read-only for clients; no physical delete; version check; `server_seq` for pulls; account purge. Tested on the local Supabase stack only.
- **Business Rules:** RLS on all user tables and storage. No service-role keys in clients. Cloud region and retention need legal review first.
- **Financial Impact:** The server re-runs the posting function and rejects mismatches.
- **Dependencies:** F-01.15, F-01.14, F-16.06, F-04.10, F-01.16
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-007, ADR-008, ADR-018, ADR-027. Backlog: EP-019. Other: S17; `packages/data-access/test/supabase-rls.test.ts`
- **Acceptance Criteria:** Tenant isolation and migration tests pass.
- **Open Questions:** Legal review of Saudi data protection is still open. Merged to `main` in PR #47 (2026-11-10), local stack only; storage policies come with attachments (EP-017).

#### F-16.09 Opt-in sign-in and local-to-cloud linking

- **Feature ID:** F-16.09
- **Feature Name:** Opt-in sign-in and local-to-cloud linking
- **Module:** 16. Offline, Synchronization and Security
- **Description:** An optional account that adopts local data safely.
- **Covers:** Account linking; Cloud account
- **Business Value:** Multi-device use without forcing anyone to sign in.
- **User Scenario:** A user signs in after months offline, and existing data is checked for duplicates.
- **Functional Requirements:** S17: sign in, enable, pause, retry, sign out, delete cloud data. EP-020 built sign-in, linking, sign out and delete cloud data on web and Android; enable, pause and retry come with sync (EP-021).
- **Business Rules:** Never uploads before opt-in. Disconnecting does not delete the local ledger.
- **Financial Impact:** None.
- **Dependencies:** F-16.08
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-007, ADR-008. Backlog: EP-020. Other: S17; AT-04, AT-10; `apps/web/test/sync.spec.ts`, `apps/mobile/e2e/cloud-signin.yaml`, `apps/mobile/e2e/cloud-disabled-at10.yaml`
- **Acceptance Criteria:** AT-10 and the opt-in part of AT-04 pass without forced sign-in (AT-04 in full moved to EP-021, DECISIONS.md 2026-11-10).
- **Open Questions:** Merged to `main` in PR #48 (2026-11-13), local Supabase stack only, no cloud project; iOS not tested. Production email and region stay with ADR-008's legal review.

#### F-16.10 Sync queue, cursors and idempotent push and pull

- **Feature ID:** F-16.10
- **Feature Name:** Sync queue, cursors and idempotent push and pull
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Reliable background exchange of changes.
- **Covers:** Supabase synchronization; Synchronization
- **Business Value:** Devices converge with no duplicate money.
- **User Scenario:** A push dies midway. On retry the server answers IDEMPOTENCY_REPLAY and posts nothing.
- **Functional Requirements:** Durable queue, cursors and retries in `packages/sync`. Holding table and minimum-format check. PR A (sync core: outbox, `sync-push` function, push and pull, 15 tests against the local stack) is merged to `main` as PR #49 (2026-11-14). PR B (S17 sync status on web and Android, triggers on open, foreground, after saves, every 5 minutes and Sync now, one syncing tab on web) is merged to `main` as PR #50 (2026-11-14). Protocol: docs/architecture/sync-protocol.md.
- **Business Rules:** Retention of at least 90 days; longer-offline devices do a full resync. Sync classes for financial, category, metadata and link records.
- **Financial Impact:** No duplicate ledger postings.
- **Dependencies:** F-16.08, F-16.09, F-15.19
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-007, ADR-018, ADR-020. Backlog: EP-021. Other: OFFLINE-CHAOS-1 (sync part); `packages/sync/test/pushHandler.test.ts`
- **Acceptance Criteria:** Retries converge with no duplicates. An older client keeps correct balances.
- **Open Questions:** None. Merged to `main` in PR #49 and PR #50 (2026-11-14), local Supabase stack only; iOS and WebKit against the stack not tested. The same recurring occurrence generated on two devices before either syncs is a replay, and the server keeps the first device's rows (DECISIONS.md, 2026-11-14).

#### F-16.11 Device conflict resolution

- **Feature ID:** F-16.11
- **Feature Name:** Device conflict resolution
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Review of concurrent financial and category edits.
- **Covers:** Device conflict resolution; Conflict handling
- **Business Value:** Silent overwrites of money are never acceptable.
- **User Scenario:** Two devices edit one expense. A banner asks the user to choose, and both versions stay in the audit trail.
- **Functional Requirements:** Local version conflicts exist today. Cross-device review does not.
- **Business Rules:** A conflicted financial revision is excluded from balances until resolved. A category conflict leaves balances unchanged. Metadata auto-merges unless both changed one field. An over-refund goes to review.
- **Financial Impact:** As stated, always visible.
- **Dependencies:** F-16.10
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-007, ADR-020, ADR-025, ADR-039. Backlog: EP-022, EP-084. Other: AT-03; `packages/contracts/src/errors.ts`; `packages/application/src/conflicts.ts`
- **Acceptance Criteria:** AT-03 detects conflicts with no silent financial overwrite.
- **Open Questions:** Done (2026-11-15). PR A (PR #52, on `main`): refused changes are set aside, their entries held out, merges and resolution as use cases, and refund annotate (EP-084, ADR-039 proposed). PR B (PR #53, on `main`): the review list inside S17, banners on S02, S03, S07, S08 and S10, the S03 mark and S05 conflicts, on web and Android.

#### F-16.12 Admin portal and audit logging

- **Feature ID:** F-16.12
- **Feature Name:** Admin portal and audit logging
- **Module:** 16. Offline, Synchronization and Security
- **Description:** A protected portal with no access to user finances.
- **Covers:** Admin permissions
- **Business Value:** Operations without privacy risk.
- **User Scenario:** An admin manages roles but cannot read a user's transactions.
- **Functional Requirements:** Server on `main` (EP-023 PR A, PR #144, local stack only): roles, an append-only audit log, account lookup, sync health counts, suspend and restore, the minimum data format, all checked on the server with a second factor; a suspended or admin account cannot sync, and S17 says so. The admin app, `apps/admin` (screens A01 to A05: sign-in with an authenticator, account lookup with suspend and restore, sync health, configuration, audit log), on `main` (PR B, PR #145, 88dad3b). Both merged 2026-12-25; WebKit and iOS not tested.
- **Business Rules:** Enforced on the server, not just hidden. Administrators have no access to financial data.
- **Financial Impact:** None.
- **Dependencies:** F-16.08
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R1
- **Related References:** ADRs: ADR-008. Backlog: EP-023. Other: `docs/architecture/ep-023-plan.md`; `supabase/migrations/20261225000000_admin.sql`; `supabase/functions/admin-action/index.ts`; `apps/admin/test/admin.spec.ts`; `packages/sync/test/admin.supabase.test.ts`; `packages/sync/test/accountRefused.test.ts`
- **Acceptance Criteria:** Roles enforced server-side, with no unrestricted financial access.
- **Open Questions:** None. Plan approved 2026-12-25 (docs/architecture/ep-023-plan.md, D1 to D10, revision 2); later screens are EP-085 (R2).

#### F-16.13 CSV export and import

- **Feature ID:** F-16.13
- **Feature Name:** CSV export and import
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Export data, and import with preview and duplicate handling.
- **Covers:** Data export; Export; CSV export
- **Business Value:** Users own their data, and web users need it as a safety net.
- **User Scenario:** A user exports before changing phones, and on import sees 3 duplicates flagged.
- **Functional Requirements:** Export and import in S16 on web and Android (PR #45), in the documented format (docs/architecture/csv-format.md), with a preview, duplicate handling and wallets and categories created as needed (D2).
- **Business Rules:** Duplicates are previewed before commit. Round trip preserves the ledger. Includes refunds and movements.
- **Financial Impact:** Import posts through normal commands.
- **Dependencies:** F-01.15, F-01.14, F-01.16
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-018. Backlog: EP-027, EP-024. Other: S16; AT-09
- **Acceptance Criteria:** Round-trip export and import preserves the ledger.
- **Open Questions:** Round trip as defined in D1: voided records and earlier edits are not recreated. Statistics CSV stays out of R1 (D3). iOS not tested.

#### F-16.14 Excel export

- **Feature ID:** F-16.14
- **Feature Name:** Excel export
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Export as an Excel workbook.
- **Covers:** Excel export
- **Business Value:** Easier analysis and printing.
- **User Scenario:** A user opens a monthly export in Excel.
- **Functional Requirements:** As well as CSV: "Export Excel" on S16's export page, web (download) and Android (share sheet). One sheet with exactly the CSV export's rows and columns; headers in the profile's language, right to left for Arabic. Amounts are number cells with their currency's decimals (text above 15 significant digits); the local date is a date cell. No new dependency (EP-066, D1).
- **Business Rules:** Local only. Values keep the CSV's codes. An Excel export counts as an export for the web reminder (D6). Never imported.
- **Financial Impact:** None.
- **Dependencies:** F-16.13
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: None. Backlog: EP-066. Other: S16
- **Acceptance Criteria:** The workbook matches the CSV export figure for figure.
- **Open Questions:** None. OD-30 settled: no library (EP-066, D1).

#### F-16.15 Encrypted backup and restore

- **Feature ID:** F-16.15
- **Feature Name:** Encrypted backup and restore
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Passphrase-encrypted backup files.
- **Covers:** Backup; Restore; Backup and restore
- **Business Value:** Recover after losing a phone.
- **User Scenario:** A user restores on a new phone with their passphrase.
- **Functional Requirements:** Versioned file format carrying `DATA_FORMAT`.
- **Business Rules:** A lost passphrase is unrecoverable, and the user is told at creation. An older app refuses a newer backup.
- **Financial Impact:** Restores the ledger exactly.
- **Dependencies:** F-01.15, F-01.14, F-01.16, F-16.05
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-008, ADR-018. Backlog: EP-028, EP-026. Other: S16
- **Acceptance Criteria:** Backup restores on a clean install across platforms.
- **Open Questions:** None. Format version 1 has no attachments; a later version adds them with EP-017 (D5). Merged to `main` in PR #46 (2026-11-08), on web and Android, with native key derivation (DECISIONS.md, 2026-11-08); iOS not tested.

#### F-16.16 Backup to the user's own cloud drive

- **Feature ID:** F-16.16
- **Feature Name:** Backup to the user's own cloud drive
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Automatic encrypted backup to Google Drive or iCloud.
- **Covers:** Google Drive/iCloud backup
- **Business Value:** Set and forget.
- **User Scenario:** A nightly backup goes to the user's own Drive.
- **Functional Requirements:** Toggle, with last backup time. Needs its own ADR.
- **Business Rules:** Encrypted before leaving the device. Needs a privacy review and sign-in approval.
- **Financial Impact:** None.
- **Dependencies:** F-16.15
- **Implementation Status:** Planned
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-044. Backlog: EP-067. Other: S16
- **Acceptance Criteria:** A restore matches the source, and turning it off stops uploads.
- **Open Questions:** On hold (owner, 2026-11-30): spikes S1 and S1b failed (docs/ep-067/spike.md); Android's folder picker does not offer Drive, and a picked Drive file stopped uploading after a restart. Resumes with the Google Drive API after release readiness and the ADR-008 legal review, with a superseding ADR for ADR-044 and a new plan. ADR-044 had been accepted with the EP-067 plan (2026-11-29). OD-29 settled.

#### F-16.17 Web storage health and export reminders

- **Feature ID:** F-16.17
- **Feature Name:** Web storage health and export reminders
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Warn web users when browser data is at risk.
- **Covers:** Export reminders
- **Business Value:** Browser data can vanish, so users must be told.
- **User Scenario:** After 30 days with no export, a reminder appears.
- **Functional Requirements:** The health check and policy exist. The one-time notice shows in S01. S16 shows the storage status and the last export. S02 shows the reminder with Export now (PR #45).
- **Business Rules:** Not persisted: 30 days or 50 new records. Persisted: 90 days. Counts unique financial records, not postings.
- **Financial Impact:** None.
- **Dependencies:** F-16.02
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-010. Backlog: EP-005, EP-008, EP-024, EP-027. Other: S01, S16; `packages/data-access/src/exportReminder.ts`
- **Acceptance Criteria:** The reminder is due by policy, and shows on web only.
- **Open Questions:** None

#### F-16.18 Privacy controls

- **Feature ID:** F-16.18
- **Feature Name:** Privacy controls
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Local-first data, minimal collection and honest disclosure.
- **Covers:** Privacy; Privacy and access controls
- **Business Value:** Financial data is highly sensitive.
- **User Scenario:** Nothing is sent during onboarding.
- **Functional Requirements:** Local storage, no tracking, a web disclosure, the Keystore key, and a privacy statement on S16 (PR #44). Cloud privacy controls come with sync.
- **Business Rules:** Not end-to-end encrypted in v1, and this is disclosed. Legal review needed before production sync.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Partial
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-008. Backlog: EP-008, EP-024. Other: S16; AT-10
- **Acceptance Criteria:** A test confirms nothing is sent while onboarding.
- **Open Questions:** Legal review covers cloud region, retention, family, property and investment data, and AI.

#### F-16.19 App lock

- **Feature ID:** F-16.19
- **Feature Name:** App lock
- **Module:** 16. Offline, Synchronization and Security
- **Description:** PIN and biometric lock.
- **Covers:** App lock
- **Business Value:** A borrowed phone reveals nothing.
- **User Scenario:** The app locks after a minute away.
- **Functional Requirements:** Auto-lock with biometrics or a PIN.
- **Business Rules:** No data is visible when locked.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: None. Backlog: EP-029. Other: S16, docs/architecture/batch-6-plan.md (D11 to D14), `packages/application/src/appLock.ts`, `apps/web/src/lock/AppLock.tsx`, `apps/mobile/src/lock/AppLock.tsx`; tests `packages/application/test/appLock.test.ts`, `apps/web/test/app-lock.spec.ts`, `apps/mobile/test/appLock.test.tsx`, `apps/mobile/e2e/app-lock.yaml`
- **Acceptance Criteria:** Auto-lock works, with no data visible when locked.
- **Open Questions:** None. On web the lock hides the screen only; the data is not encrypted by it. iOS not tested.

#### F-16.20 Arabic and English

- **Feature ID:** F-16.20
- **Feature Name:** Arabic and English
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Full bilingual interface, RTL and LTR.
- **Covers:** Arabic and English
- **Business Value:** The main audience reads Arabic.
- **User Scenario:** Switching to Arabic mirrors the layout and keeps amounts readable.
- **Functional Requirements:** A typed message catalog with system fonts. Delivered screens support both. Plural strings wait for the first screen that needs them.
- **Business Rules:** English is the default. Arabic uses Western digits. Layouts use logical properties. Direction changes follow ADR-013.
- **Financial Impact:** None; amounts are stored independently of locale.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-011, ADR-013. Backlog: EP-004. Other: AT-09; `packages/ui/src/messages/en.ts`; `packages/ui/src/messages/ar.ts`; `apps/mobile/e2e/onboarding-arabic.yaml`; `apps/mobile/test/direction.test.tsx`; `packages/ui/test/locale.test.ts`; `packages/ui/test/messages.test.ts`; `spikes/rtl-amounts/browser/rtl.spec.ts`
- **Acceptance Criteria:** Arabic and English layouts work on web and Android. AT-09 fully passes with S16.
- **Open Questions:** Hijri date display is an open item (F-18.02).

#### F-16.21 Android, iOS and Web readiness

- **Feature ID:** F-16.21
- **Feature Name:** Android, iOS and Web readiness
- **Module:** 16. Offline, Synchronization and Security
- **Description:** Release quality on all three platforms, with E2E, security and accessibility suites.
- **Covers:** Android, iOS, and Web; Web, Android, and iOS readiness; Cross-platform readiness
- **Business Value:** The product promises all three.
- **User Scenario:** AT-01 to AT-10 pass on each platform before release.
- **Functional Requirements:** Web screens delivered and tested by Playwright; Android tested on an emulator with Maestro; iOS has never been run. Release readiness, recovery drill and rollback plan come last.
- **Business Rules:** No Mac is available, so iOS is a release blocker. Playwright WebKit is not Safari. Physical device tests are still to do.
- **Financial Impact:** None.
- **Dependencies:** F-16.10, F-16.13, F-16.15, F-16.07, F-15.18
- **Implementation Status:** Partial
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-010. Backlog: EP-025, EP-026, EP-086. Other: AT-01 to AT-10; `apps/web/playwright.config.ts`; `.github/workflows/ci.yml`; `docs/ep-025/acceptance-matrix.md`
- **Acceptance Criteria:** AT-01 to AT-10 tested on supported platforms. Release checklist approved.
- **Open Questions:** iOS and real Safari move to EP-086, a gate before any iOS release; R1 may ship on Android and web first (owner, 2026-11-15, EP-025 D1).
- **Blocked By:** iOS needs a Mac (OD-31)

#### F-16.22 Modular architecture and package boundaries

- **Feature ID:** F-16.22
- **Feature Name:** Modular architecture and package boundaries
- **Module:** 16. Offline, Synchronization and Security
- **Description:** A TypeScript monorepo whose layers are separated and checked automatically.
- **Covers:** Additional module present in the repository: architecture foundation
- **Business Value:** Financial rules stay in one tested place, shared by every platform.
- **User Scenario:** A screen cannot calculate money or reach storage directly, because the lint rule fails.
- **Functional Requirements:** pnpm and Turborepo workspace with `packages/domain`, `contracts`, `application`, `data-access`, `ui` and `config`, `sync`, CI on pull requests, and change events with a read cache. There is no `packages/test-fixtures`: test helpers live in each package and the benchmark seed in `packages/data-access/src/testing` (DECISIONS, EP-037).
- **Business Rules:** Domain imports only types from contracts. Application imports only domain and contracts. Screens call use cases.
- **Financial Impact:** None directly; it keeps calculations pure and deterministic.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-009, ADR-014, ADR-015. Backlog: EP-001, EP-002, EP-019. Other: `.github/workflows/ci.yml`; `eslint.config.js`; `packages/application/README.md`; `packages/config/test/boundaries.test.ts`; `packages/config/test/index.test.ts`; `spikes/portable-core/browser/probes.spec.ts`; `spikes/portable-core/test/probes.test.ts`
- **Acceptance Criteria:** Lint fails on a forbidden import, and format, lint, typecheck and tests run in CI.
- **Open Questions:** None.

### Module 17: Settings and User Experience

#### F-17.01 Onboarding

- **Feature ID:** F-17.01
- **Feature Name:** Onboarding
- **Module:** 17. Settings and User Experience
- **Description:** Start with no account.
- **Covers:** Onboarding
- **Business Value:** Friction-free start and privacy by default.
- **User Scenario:** Choose a language, currency and optional name, create a first wallet, or skip.
- **Functional Requirements:** S01 with an optional first wallet. Web requests persistent storage once and shows the one-time data notice.
- **Business Rules:** No network or login needed. Android backup is off.
- **Financial Impact:** An optional opening balance posts an OPENING entry.
- **Dependencies:** F-16.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-008, ADR-011. Backlog: EP-008. Other: S01; `packages/contracts/src/entities/profile.ts`; `packages/application/test/onboarding.test.ts`; `apps/web/test/onboarding.spec.ts`; `apps/mobile/test/onboarding.test.tsx`
- **Acceptance Criteria:** A new install finishes onboarding in airplane mode.
- **Open Questions:** None

#### F-17.02 Getting started checklist

- **Feature ID:** F-17.02
- **Feature Name:** Getting started checklist
- **Module:** 17. Settings and User Experience
- **Description:** Guided first steps on the empty dashboard.
- **Covers:** Getting started
- **Business Value:** New users are not faced with empty charts.
- **User Scenario:** 1. Create a wallet. 2. Log your first expense. 3. Set a monthly budget (optional).
- **Functional Requirements:** Shows on S02 while there is no data. The web "Export a backup" step waits for EP-027.
- **Business Rules:** Completion comes from data, never a flag. Only "dismissed" is stored.
- **Financial Impact:** None.
- **Dependencies:** F-15.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: None. Backlog: EP-012. Other: S02; `apps/web/test/dashboard.spec.ts`
- **Acceptance Criteria:** Steps complete by themselves, and the list disappears when done or dismissed.
- **Open Questions:** None

#### F-17.03 User preferences and language selection

- **Feature ID:** F-17.03
- **Feature Name:** User preferences and language selection
- **Module:** 17. Settings and User Experience
- **Description:** Choose the app language, and other preferences.
- **Covers:** User preferences; Language selection
- **Business Value:** The app adapts to the person.
- **User Scenario:** A user switches to Arabic from More.
- **Functional Requirements:** The language choice is in S16; the temporary switch on More is gone (PR #44).
- **Business Rules:** The choice is saved before any direction change. Mobile reloads when direction changes, after telling the user.
- **Financial Impact:** None.
- **Dependencies:** F-16.20
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-013. Backlog: EP-004, EP-024. Other: S16; AT-09; `apps/mobile/test/languageSwitch.test.tsx`
- **Acceptance Criteria:** AT-09: changing language preserves amounts and mirrors the layout.
- **Open Questions:** None

#### F-17.04 Currency preferences

- **Feature ID:** F-17.04
- **Feature Name:** Currency preferences
- **Module:** 17. Settings and User Experience
- **Description:** Base currency, chosen at onboarding.
- **Covers:** Currency preferences; Default currency configurable
- **Business Value:** SAR by default, changeable.
- **User Scenario:** A user in Egypt chooses EGP.
- **Functional Requirements:** Base currency is on the profile, chosen at onboarding and changed in S16 (PR #44).
- **Business Rules:** A display preference only; never changes original amounts. No FX fetching.
- **Financial Impact:** None.
- **Dependencies:** F-17.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-001. Backlog: EP-008, EP-024. Other: S01, S16
- **Acceptance Criteria:** Changing base currency changes no stored amount.
- **Open Questions:** None

#### F-17.05 Financial settings

- **Feature ID:** F-17.05
- **Feature Name:** Financial settings
- **Module:** 17. Settings and User Experience
- **Description:** Report treatment of excluded entries, the budget warning threshold and start of week. Date format follows the language and is not a setting in R1 (D6).
- **Covers:** Financial settings
- **Business Value:** Report behaviour is visible and in the user's control.
- **User Scenario:** A user turns off "Include balance-excluded entries".
- **Functional Requirements:** In S16 (PR #44): include balance-excluded entries (default on), the budget "approaching" threshold from 50% to 95% (default 80%; "exceeded" stays at 100%), and start of week (Saturday, Sunday or Monday; default Sunday; S02 only).
- **Business Rules:** Disclosed on the dashboard.
- **Financial Impact:** Changes what reports include, never balances.
- **Dependencies:** F-01.08, F-02.06
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-002, ADR-006. Backlog: EP-024. Other: S16
- **Acceptance Criteria:** Each setting changes the matching figures everywhere.
- **Open Questions:** Date format was removed from R1 by the owner on 2026-11-08 (D6); catalog 1.4.

#### F-17.06 Themes and design system

- **Feature ID:** F-17.06
- **Feature Name:** Themes and design system
- **Module:** 17. Settings and User Experience
- **Description:** Light and dark themes from shared tokens.
- **Covers:** Theme; Design system (additional, present in the repository)
- **Business Value:** A comfortable and accessible look.
- **User Scenario:** The app follows the device's dark mode.
- **Functional Requirements:** Tokens in `packages/ui`. A manual override can be added with S16.
- **Business Rules:** WCAG 2.2 AA contrast, checked by unit tests. Income and expense are never shown by colour alone.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-012. Backlog: EP-004, EP-024, EP-088. Other: `packages/ui/README.md`; `packages/ui/test/tokens.test.ts`
- **Acceptance Criteria:** Contrast tests pass in both themes.
- **Open Questions:** None

#### F-17.07 Notifications

- **Feature ID:** F-17.07
- **Feature Name:** Notifications
- **Module:** 17. Settings and User Experience
- **Description:** Local notifications for reminders.
- **Covers:** Notifications
- **Business Value:** Timely nudges, with no server.
- **User Scenario:** A bill reminder arrives offline.
- **Functional Requirements:** EP-033 builds the engine (ADR-043): a pure reminder list from the data, scheduled on Android by `expo-notifications` and shown on web while a tab is open. Used by recurring rules and by a debt's due date (D2); schedules and overdue notices stay with EP-038.
- **Business Rules:** Device-local, no server. No amount in a notification. Permission is asked when a reminder is first turned on. Settings, Reminders turns them off on this device.
- **Financial Impact:** None.
- **Dependencies:** F-16.07
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-030. Backlog: EP-033. Other: None yet
- **Acceptance Criteria:** Reminders fire offline on Android, and on web while a tab of the app is open (ADR-043).
- **Open Questions:** None (D3, D4, 2026-11-29).

#### F-17.08 Navigation

- **Feature ID:** F-17.08
- **Feature Name:** Navigation
- **Module:** 17. Settings and User Experience
- **Description:** Bottom bar on phones and sidebar on wide screens, with the same destinations.
- **Covers:** Navigation
- **Business Value:** Predictable movement around the app.
- **User Scenario:** Home, Budget, central Add, Wallets, More.
- **Functional Requirements:** Shared model in `packages/ui`. S20 has no entry yet, and S21 onward are added only as they ship.
- **Business Rules:** Screen ids S01 to S20 do not change. The dashboard list is decided in the EP-050 plan.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-024. Backlog: EP-004. Other: `packages/ui/src/navigation.ts`; `apps/mobile/test/bottomBar.test.tsx`; `apps/web/test/shell.spec.ts`; `docs/architecture/screen-inventory.md`; `apps/mobile/test/screens.test.tsx`; `packages/ui/test/navigation.test.ts`
- **Acceptance Criteria:** Same destinations on mobile and web, in both directions.
- **Open Questions:** Grouping More is open (F-19.11).

#### F-17.09 Search and filters

- **Feature ID:** F-17.09
- **Feature Name:** Search and filters
- **Module:** 17. Settings and User Experience
- **Description:** Find transactions by text, date, amount, type, wallet, category and priority.
- **Covers:** Search; Filters
- **Business Value:** Any record can be found.
- **User Scenario:** "Coffee", in November, over 20 SAR.
- **Functional Requirements:** S19 sheet. Contact and sync status facets come later. Report filters unify in F-15.15.
- **Business Rules:** AND between facets, OR within one, inclusive dates. Filtering never changes records.
- **Financial Impact:** None.
- **Dependencies:** F-01.12
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-017. Backlog: EP-011. Other: S19; `packages/contracts/src/history.ts`; `packages/domain/test/history.test.ts`; `apps/web/test/history.spec.ts`; `packages/contracts/test/history.test.ts`
- **Acceptance Criteria:** Clearing filters restores the full history without altering records.
- **Open Questions:** None

#### F-17.10 Accessibility

- **Feature ID:** F-17.10
- **Feature Name:** Accessibility
- **Module:** 17. Settings and User Experience
- **Description:** Screen readers, contrast, touch targets and non-colour signals.
- **Covers:** Accessibility
- **Business Value:** Everyone can use the app.
- **User Scenario:** A screen reader announces "Expense, 50 SAR, Food".
- **Functional Requirements:** Axe checks on web screens and accessibility labels on mobile. Bars have text values beside them.
- **Business Rules:** Colour is never the only signal.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Partial
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-012. Backlog: EP-004, EP-025. Other: `apps/web/test/categories.spec.ts`; `apps/web/test/templates.spec.ts`; `apps/web/test/a11y.spec.ts`; `apps/mobile/e2e/font-scale-200.yaml`
- **Acceptance Criteria:** Delivered web screens pass axe. The full cross-platform audit passes in EP-025.
- **Open Questions:** None

#### F-17.11 Responsive layouts

- **Feature ID:** F-17.11
- **Feature Name:** Responsive layouts
- **Module:** 17. Settings and User Experience
- **Description:** Layouts for phone and web widths.
- **Covers:** Responsive layouts
- **Business Value:** One product on any screen.
- **User Scenario:** A tablet browser shows the sidebar.
- **Functional Requirements:** Adaptive shell, with logical properties for direction.
- **Business Rules:** No hard-coded left or right.
- **Financial Impact:** None.
- **Dependencies:** F-17.08
- **Implementation Status:** Partial
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-013, ADR-024. Backlog: EP-004, EP-069, EP-072. Other: `apps/web/test/shell.spec.ts`
- **Acceptance Criteria:** No horizontal page scroll at phone width, in either direction.
- **Open Questions:** One breakpoint and no tablet layout (F-19.05). Sideways scroll was fixed by EP-069. Batch 2 (PR #42, on `main`) extends the layout guards to 600, 768, 1440 and 1920 px (EP-072).

#### F-17.12 Reset data

- **Feature ID:** F-17.12
- **Feature Name:** Reset data
- **Module:** 17. Settings and User Experience
- **Description:** Erase local data with a confirmation.
- **Covers:** Factory reset; Reset with confirmation
- **Business Value:** A clean start, or preparing to hand over a device.
- **User Scenario:** A user selling their phone erases all data.
- **Functional Requirements:** In S16 (PR #44): erases this device's profile database, its key and the app registry, after a checkbox and a separate Erase, then opens S01.
- **Business Rules:** Must never run from logout. Needs an explicit confirmation.
- **Financial Impact:** Removes local data, irreversibly.
- **Dependencies:** F-16.15
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: None. Backlog: EP-024. Other: S16
- **Acceptance Criteria:** Reset needs confirmation, and logout never triggers it.
- **Open Questions:** "Export first" in the reset confirmation shipped with EP-027 (PR #45).

#### F-17.13 Android quick add

- **Feature ID:** F-17.13
- **Feature Name:** Android quick add
- **Module:** 17. Settings and User Experience
- **Description:** An app shortcut and a home-screen widget that open Add transaction.
- **Covers:** App shortcut; home-screen widget
- **Business Value:** Logging an expense starts from the home screen.
- **User Scenario:** A user long-presses the app icon and taps Add expense.
- **Functional Requirements:** An Android app shortcut and a widget, both opening S04 offline.
- **Business Rules:** With the app lock on, the PIN comes first and the widget shows no balance.
- **Financial Impact:** None.
- **Dependencies:** F-16.19
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: None. Backlog: EP-097. Other: S04, docs/architecture/roadmap-draft-2026-11-15.md
- **Acceptance Criteria:** Both open S04 offline; with the lock on, the PIN comes first and no balance shows.
- **Open Questions:** None. After the redesign (R11).

### Module 18: Other Proposals

#### F-18.01 Small-business or project workspaces

- **Feature ID:** F-18.01
- **Feature Name:** Small-business or project workspaces
- **Module:** 18. Other Proposals
- **Description:** A separate workspace with its own profit and loss, kept out of personal figures.
- **Covers:** Small-business wallets; Project Workspace
- **Business Value:** Side businesses need accounts apart from personal money.
- **User Scenario:** A freelancer tracks a side business's income and costs in its own workspace.
- **Functional Requirements:** From the 2026-10-25 SRS and the Arabic overview. Only a request so far: no ADR, backlog item or rule.
- **Business Rules:** Requires approval before any rule is written. It would affect every report and budget.
- **Financial Impact:** To be decided.
- **Dependencies:** None
- **Implementation Status:** Missing
- **Approval Status:** Pending Decision
- **Priority:** P3
- **Release:** Future
- **Related References:** ADRs: None. Backlog: None. Other: None
- **Acceptance Criteria:** To be set if approved.
- **Open Questions:** Is this in scope? It needs an ADR and a backlog item.

#### F-18.02 Hijri date display

- **Feature ID:** F-18.02
- **Feature Name:** Hijri date display
- **Module:** 18. Other Proposals
- **Description:** Show Hijri dates alongside Gregorian.
- **Covers:** Hijri date display
- **Business Value:** Relevant to many Saudi users.
- **User Scenario:** A date shows both calendars.
- **Functional Requirements:** A "Hijri dates" switch in S16 General, off by default. With it on, dates on record screens show the Umm al-Qura date after the Gregorian one, and record date fields show it under them (EP-096, D3 to D5). Month labels, period ranges, chart axes, the S20 calendar grid and filter dates stay Gregorian (D4).
- **Business Rules:** Display only (ADR-005 unchanged): stored dates, periods, filters, budgets and reports stay Gregorian. Umm al-Qura with no day adjustment (D2), 1356 to 1500 AH from a table in `packages/ui` (D1). A profile setting kept on each device, like the start of week: profile settings do not sync in R1 (EP-021 D6). Syncing them is EP-103 (Batch 8, D7; corrects the earlier "syncs" note).
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-005. Backlog: EP-096. Other: docs/architecture/roadmap-draft-2026-11-15.md
- **Acceptance Criteria:** Every date shown can show its Hijri date in English and Arabic; stored dates, filters and monthly reports are unchanged.
- **Open Questions:** None. Decided 2026-11-15 (R10): display only, beside the Gregorian date, as a setting.

#### F-18.03 Fast-entry refinements

- **Feature ID:** F-18.03
- **Feature Name:** Fast-entry refinements
- **Module:** 18. Other Proposals
- **Description:** A custom numeric keypad, and a recent-transactions list on the dashboard.
- **Covers:** Custom numeric keypad; Recent transactions on the dashboard
- **Business Value:** Even fewer taps for everyday entry.
- **User Scenario:** A user taps in an amount on an in-app keypad.
- **Functional Requirements:** From the 2026-10-25 SRS. Not in the blueprint, backlog or ADRs.
- **Business Rules:** None defined.
- **Financial Impact:** None.
- **Dependencies:** F-01.07
- **Implementation Status:** Missing
- **Approval Status:** Pending Decision
- **Priority:** P3
- **Release:** Future
- **Related References:** ADRs: None. Backlog: None. Other: None
- **Acceptance Criteria:** To be set if approved.
- **Open Questions:** Are these wanted?


### Module 19: Design System and User Experience

#### F-19.01 Design foundations

- **Feature ID:** F-19.01
- **Feature Name:** Design foundations
- **Module:** 19. Design System and User Experience
- **Description:** Shared colour, type, spacing, radius and touch-target tokens for web and mobile.
- **Covers:** Design foundations; Color palette; Semantic colors; Typography; Spacing scale; Elevation; Borders; Existing design tokens
- **Business Value:** Web, Android and iOS look like one product, and contrast can be tested.
- **User Scenario:** A developer styles a new card only with tokens, and it works in both themes and languages.
- **Functional Requirements:** `packages/ui/src/tokens.ts` holds 12 colours per theme, a spacing, radius and type scale, a 48 px target and a 1024 px breakpoint. Web receives them as CSS variables and mobile through `useTheme`. Proposed additions: link, info, danger, disabled and overlay colours, and border-width and breakpoint tokens.
- **Business Rules:** No hard-coded colours outside the category palette. Existing token values do not change without a decision.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-012, ADR-035. Backlog: EP-004, EP-070, EP-088. Other: `packages/ui/src/tokens.ts`; `packages/ui/test/tokens.test.ts`; `apps/web/src/theme.ts`; `docs/design/DESIGN-SYSTEM.md`
- **Acceptance Criteria:** Every proposed token has light and dark values, and text pairs pass the contrast test. The category palette joins that test.
- **Open Questions:** None Batch 2 (PR #42, on `main`) adds the `link` and `disabled` tokens and outlined category swatches (EP-070). The Premium Fintech tokens, font and themes are built in EP-088 (PR #60; ADR-040).

#### F-19.02 Themes

- **Feature ID:** F-19.02
- **Feature Name:** Themes
- **Module:** 19. Design System and User Experience
- **Description:** Light mode, dark mode, and following the device.
- **Covers:** Themes; Light mode; Dark mode; System preference; Dark mode support; Theme selection
- **Business Value:** Comfortable use in any light.
- **User Scenario:** A user chooses Dark in Settings, whatever the phone is set to.
- **Functional Requirements:** Light, dark and following the device exist on both platforms. A manual choice in S16 (PR #44) overrides the device and is kept on this device.
- **Business Rules:** Web uses a media query and mobile `useColorScheme`. A dark web axe scan had 0 violations on 13 routes on 2026-11-05.
- **Financial Impact:** None.
- **Dependencies:** F-19.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R1
- **Related References:** ADRs: ADR-012. Backlog: EP-004, EP-024. Other: S16; `apps/mobile/src/theme/useTheme.ts`; `apps/web/test/shell.spec.ts`
- **Acceptance Criteria:** A manual choice overrides the device and survives a restart.
- **Open Questions:** None

#### F-19.03 Core components

- **Feature ID:** F-19.03
- **Feature Name:** Core components
- **Module:** 19. Design System and User Experience
- **Description:** Buttons, inputs, dropdowns, cards, dialogs, tabs, tables, navigation and notifications.
- **Covers:** Core components; Buttons; Inputs; Dropdowns; Cards; Dialogs; Tabs; Tables; Notifications; Reusable UI components; Component inventory; Component libraries
- **Business Value:** Consistency and less code as modules arrive.
- **User Scenario:** A new debt screen reuses Field, Card and Dialog, and looks at home at once.
- **Functional Requirements:** Mobile has 14 shared components. Web has CSS classes and no component layer. Dialogs, sheets, tables and banners do not exist as components. No third-party UI library on either platform, and none is proposed.
- **Business Rules:** One contract, one implementation per platform. Migrate as screens are touched, with no redesign.
- **Financial Impact:** None.
- **Dependencies:** F-19.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-035. Backlog: EP-070, EP-074. Other: `apps/mobile/src/components/Button.tsx`; `apps/web/app/globals.css`; `docs/design/DESIGN-SYSTEM.md`
- **Acceptance Criteria:** Each component has a written contract and an implementation on both platforms, and existing screen tests pass unchanged.
- **Open Questions:** None Batch 2 (PR #42, on `main`) adds web `Button`, `LinkButton`, `Field`, `Card`, `SegmentedControl` and `ConfirmDialog` (EP-070, EP-071). The redesign built the shared components on web and Android (EP-088 to EP-099), and EP-074 G1 and G2 (PR #135) the shared fact line and amount fields. No screen needs a shared table (EP-074 gap audit, G5).

#### F-19.04 Financial components

- **Feature ID:** F-19.04
- **Feature Name:** Financial components
- **Module:** 19. Design System and User Experience
- **Description:** Wallet cards, currency inputs, transaction rows, category selectors, recurrence controls, KPI cards, charts and filters.
- **Covers:** Financial components; Wallet cards; Currency inputs; Transaction lists; Category selectors; Recurring transaction controls; Financial KPI cards; Charts; Forms, validation, and financial input components
- **Business Value:** Money always looks and behaves the same.
- **User Scenario:** A KPI card, a wallet card and a refund row all show amounts the same way, and none clips.
- **Functional Requirements:** `AmountText` and `formatAmount` exist on both platforms and are the only way to show money. The others are written per screen and platform. Web and mobile charts are bars, and mobile's S02 trend is text only.
- **Business Rules:** Amount inputs reject too many decimals, never round. No chart library without approval. Recurrence controls come with EP-018, KPI cards and charts with EP-050, filters with EP-052.
- **Financial Impact:** Display only, though a clipped figure misleads (F-19.09).
- **Dependencies:** F-19.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-035, ADR-024. Backlog: EP-070, EP-050, EP-052, EP-018. Other: `packages/ui/src/amount.ts`; `apps/web/src/components/AmountText.tsx`; `apps/mobile/src/components/AmountText.tsx`; `packages/ui/test/amount.test.ts`
- **Acceptance Criteria:** Each planned module reuses them, and an amount never clips at any width in either language.
- **Open Questions:** None Charts are drawn as SVG on web and Android (EP-092, PR #64 and PR #66).

#### F-19.05 Responsive layouts for mobile, tablet and desktop

- **Feature ID:** F-19.05
- **Feature Name:** Responsive layouts for mobile, tablet and desktop
- **Module:** 19. Design System and User Experience
- **Description:** Layout classes for phone, tablet and desktop.
- **Covers:** Layouts; Responsive Mobile, Tablet, and Desktop layouts; Responsive behavior
- **Business Value:** The dashboards need more than one narrow column.
- **User Scenario:** A desktop user sees dashboard cards side by side, and a tablet user two columns.
- **Functional Requirements:** One breakpoint exists: bottom bar below 1024 px, sidebar above, with content capped at 720 px. Mobile has no tablet layout. Proposed: compact below 600, medium to 1023, wide from 1024.
- **Business Rules:** The page never scrolls sideways; only tables scroll inside their own container.
- **Financial Impact:** None.
- **Dependencies:** F-19.01
- **Implementation Status:** Partial
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-035, ADR-024. Backlog: EP-072, EP-074, EP-075. Other: S02, S04; `apps/web/app/globals.css`
- **Acceptance Criteria:** No sideways page scroll at 400, 800 and 1280 px in either language, by an automated check.
- **Open Questions:** None. Mobile tablet layouts are R2 (EP-074). On Android, the keyboard hides S04's note field and Save on `main`; the fix (EP-075) is in an open PR. Batch 2 (PR #42, on `main`) guards 320 to 1920 px, including 600, 768, 1440 and 1920 (EP-072); tablet layouts stay in EP-074.

#### F-19.06 Accessibility target

- **Feature ID:** F-19.06
- **Feature Name:** Accessibility target
- **Module:** 19. Design System and User Experience
- **Description:** WCAG 2.2 AA as the target, with keyboard, screen-reader, contrast and touch rules. No compliance is claimed.
- **Covers:** Accessibility; WCAG 2.2 AA as a target; Keyboard navigation; Screen-reader labels; Contrast; Touch accessibility; Accessibility compliance
- **Business Value:** Everyone should be able to manage their money.
- **User Scenario:** A blind user records an expense with TalkBack, and hears the type, amount and category.
- **Functional Requirements:** Exists: token contrast tests, labels and roles in code, skip link, focus style, web axe tests. Not done: TalkBack, VoiceOver, a full keyboard pass, 200% text, any mobile scanner.
- **Business Rules:** Compliance is stated only after an audit. Scans miss real problems: axe reported 0 violations with defect D2 present.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Partial
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-012, ADR-035. Backlog: EP-004, EP-025. Other: `packages/ui/test/tokens.test.ts`; `docs/design/UI-UX-GUIDELINES.md`
- **Acceptance Criteria:** EP-025's audit records evidence for each WCAG 2.2 AA criterion on web, Android and iOS.
- **Open Questions:** How will iOS be audited? It needs a Mac.

#### F-19.07 Localization of the interface

- **Feature ID:** F-19.07
- **Feature Name:** Localization of the interface
- **Module:** 19. Design System and User Experience
- **Description:** Full Arabic RTL and English LTR, with mirrored navigation and correct financial formatting.
- **Covers:** Localization; Arabic RTL and English LTR support; Mirrored navigation; Appropriate financial formatting
- **Business Value:** The main audience reads Arabic.
- **User Scenario:** In Arabic, the bottom bar mirrors and amounts stay readable with Western digits.
- **Functional Requirements:** Works on delivered screens, with logical layout only, one formatter and a typed catalog with matching keys. Layout guards run in both languages on web.
- **Business Rules:** See F-16.20. Layouts wrap and never truncate money.
- **Financial Impact:** None.
- **Dependencies:** F-16.20
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-011, ADR-013. Backlog: EP-004, EP-069. Other: `packages/ui/src/locale.ts`; `apps/mobile/src/language/direction.ts`
- **Acceptance Criteria:** Layout guards pass in Arabic as well as English.
- **Open Questions:** None Every screen in the screen inventory works in English and Arabic on web and Android.

#### F-19.08 UX states

- **Feature ID:** F-19.08
- **Feature Name:** UX states
- **Module:** 19. Design System and User Experience
- **Description:** Loading, empty, success, error, offline, sync pending, conflict and recovery.
- **Covers:** UX States; Loading, empty, error, and offline states; Synchronization pending; Conflict; Recovery; Success
- **Business Value:** Users always know what is happening, especially with money.
- **User Scenario:** A sync conflict shows a banner on the record, with a way to resolve it.
- **Functional Requirements:** Loading text, empty states with one action (EP-093), field errors with focus on the first (EP-071), Retry on screen errors, translated error and not-found pages (EP-071), version conflict with reload, the update prompt (EP-031), "Saved" after form saves (EP-099), the restore cover (EP-108, EP-112), sync status and pending count on S17 (EP-021), and the conflict banner, row marks and review list (EP-022).
- **Business Rules:** Conflicted amounts are clearly marked (ADR-007). Offline never blocks local work.
- **Financial Impact:** None directly; conflict states show what is excluded from balances.
- **Dependencies:** F-19.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-035, ADR-007. Backlog: EP-071, EP-021, EP-022, EP-074. Other: `docs/design/UI-UX-GUIDELINES.md`
- **Acceptance Criteria:** Every screen specifies each state that applies, and each state is tested.
- **Open Questions:** None. A single error summary for several errors at once (EP-074 G3) is deferred.

#### F-19.09 Web UI defect fixes and layout guards

- **Feature ID:** F-19.09
- **Feature Name:** Web UI defect fixes and layout guards
- **Module:** 19. Design System and User Experience
- **Description:** Fix clipped amounts, invisible selection, sideways scroll, unstyled links and visible screen ids, and test for them.
- **Covers:** Visual inconsistencies; Visual and accessibility gaps
- **Business Value:** A financial figure that cannot be read is a real defect in a finance app.
- **User Scenario:** Total income shows in full inside its tile at any width.
- **Functional Requirements:** D1: S02 and S10 amounts overflow tiles by up to 62 px. D2: the selected option is invisible on S01, S04, S11 and S13. D3: sideways scroll at 400 px on S02, S04, S10 and S13. D4: links use the browser's blue and are 20 px tall. D6: screen ids and backlog ids appear on More and placeholders.
- **Business Rules:** Fixes only, with no redesign and no ledger or schema change. Automated guards in both languages. Measured on 2026-11-05 in Chromium.
- **Financial Impact:** None on stored values. Figures become readable.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P0
- **Release:** R1
- **Related References:** ADRs: ADR-035. Backlog: EP-069. Other: S02, S04, S10, S11, S13; `docs/architecture/ep-069-plan.md`; `docs/design/UI-UX-GAP-ANALYSIS.md`; `docs/design/screenshots/defect-web-s02-clipped-en.png`; `docs/ep-069/verification.md`; `apps/web/test/layout.spec.ts`; `apps/mobile/e2e/layout-long-amounts.yaml`
- **Acceptance Criteria:** No amount exceeds its container and no page scrolls sideways at 320, 375, 400, 800, 1024 and 1280 px in either language. A selected option is visibly different.
- **Open Questions:** None. TalkBack, iOS and real Safari were not run; see `docs/ep-069/verification.md`.

#### F-19.10 Iconography

- **Feature ID:** F-19.10
- **Feature Name:** Iconography
- **Module:** 19. Design System and User Experience
- **Description:** One icon set for navigation, actions and categories.
- **Covers:** Iconography; Icons
- **Business Value:** Faster recognition, and a consistent look across platforms.
- **User Scenario:** The bottom bar shows an icon and a label, on all platforms.
- **Functional Requirements:** Today navigation is text with a "+", and categories use 16 emoji that vary per platform. Built-in categories store an icon name that is never shown.
- **Business Rules:** Icons always have a label or spoken name. Directional icons mirror. A new dependency needs approval.
- **Financial Impact:** None.
- **Dependencies:** F-19.01
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-035, ADR-012. Backlog: EP-073, EP-088. Other: `packages/ui/src/icons.ts`; `packages/ui/src/categoryStyle.ts`; `packages/contracts/src/entities/defaultCategories.ts`; `apps/web/src/components/Icon.tsx`; `apps/mobile/src/components/Icon.tsx`
- **Acceptance Criteria:** Icons appear on all platforms, and pass contrast and mirror correctly.
- **Open Questions:** Lucide approved by the owner on 2026-11-16 (`lucide-react` and `lucide-react-native` 1.62.0, `react-native-svg` 15.16.0). Built in EP-088 Phase 1, on `main` (PR #60): navigation icons on web and Android, built-in categories mapped from their stored icon names, directional icons mirrored in Arabic. Category icons on screens come with Phase 2. Category icons on screens built in Phase 2 (PR #64 to PR #67).

#### F-19.11 Navigation architecture

- **Feature ID:** F-19.11
- **Feature Name:** Navigation architecture
- **Module:** 19. Design System and User Experience
- **Description:** Screen hierarchy, user journeys and consistent navigation.
- **Covers:** Navigation Architecture; Screen hierarchy; User journeys; Consistent navigation patterns; Implemented screens and navigation
- **Business Value:** The app must stay simple as modules are added.
- **User Scenario:** A user finds Debts under a clear group, rather than in a list of 18 items.
- **Functional Requirements:** Five destinations exist on both platforms. More lists 23 destinations in seven groups by topic: Money, Assets and investments, Planning and reports, People and events, Shopping, Organize, App; each dashboard follows its own list (owner, 2026-12-24).
- **Business Rules:** Screen ids do not change. Links navigate and buttons act.
- **Financial Impact:** None.
- **Dependencies:** F-17.08
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-024, ADR-035. Backlog: EP-004, EP-050. Other: `packages/ui/src/navigation.ts`; `docs/design/SCREEN-INVENTORY.md`; `docs/design/UI-UX-GUIDELINES.md`
- **Acceptance Criteria:** Every shipped screen is reachable in at most two steps, with a recorded entry point.
- **Open Questions:** None. Grouping settled 2026-12-24 (OD-37).

#### F-19.12 Customization

- **Feature ID:** F-19.12
- **Feature Name:** Customization
- **Module:** 19. Design System and User Experience
- **Description:** Dashboard widgets, display preferences and theme selection.
- **Covers:** Customization; Dashboard widgets; Display preferences
- **Business Value:** Each person sees what matters to them.
- **User Scenario:** A user hides a widget and picks Dark.
- **Functional Requirements:** See F-15.16 for widgets and F-19.02 for themes. Currency is chosen per report; the base currency is set at onboarding.
- **Business Rules:** Preferences never change financial values.
- **Financial Impact:** None.
- **Dependencies:** F-15.16, F-19.02
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P2
- **Release:** R2
- **Related References:** ADRs: ADR-024. Backlog: EP-053, EP-024. Other: S02, S16
- **Acceptance Criteria:** Preferences survive a restart offline.
- **Open Questions:** Theme selection ships in R1 with F-19.02; widget preferences moved to R2 with EP-053 (D9).

#### F-19.13 Design documentation and screen inventory

- **Feature ID:** F-19.13
- **Feature Name:** Design documentation and screen inventory
- **Module:** 19. Design System and User Experience
- **Description:** The design system, guidelines, screen inventory and gap analysis as maintained documents.
- **Covers:** Screen Inventory and UX Review; Design System Deliverables; DESIGN-SYSTEM.md; UI-UX-GUIDELINES.md; SCREEN-INVENTORY.md; UI-UX-GAP-ANALYSIS.md
- **Business Value:** Decisions and status stay in one reviewable place.
- **User Scenario:** A developer checks a screen's states and rules before changing it.
- **Functional Requirements:** Four documents in `docs/design/`, with real screenshots of implemented screens, marked as actual and not proposed.
- **Business Rules:** A screen's status changes in the same PR as the screen.
- **Financial Impact:** None.
- **Dependencies:** None
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-035. Backlog: EP-070. Other: `docs/design/DESIGN-SYSTEM.md`; `docs/design/UI-UX-GUIDELINES.md`; `docs/design/SCREEN-INVENTORY.md`; `docs/design/UI-UX-GAP-ANALYSIS.md`
- **Acceptance Criteria:** The build fails if any of the 27 screens is missing from the inventory, or a link is broken.
- **Open Questions:** None The screen inventory lists S01 to S34.

#### F-19.14 Visual redesign

- **Feature ID:** F-19.14
- **Feature Name:** Visual redesign
- **Module:** 19. Design System and User Experience
- **Description:** A new look for the whole app: style guide, icons, one font, a balance card on Home, fast Add transaction, new tabs, charts, grouped settings, and every remaining screen.
- **Covers:** Visual redesign; Home balance card; fast entry; Transactions tab; charts; grouped settings
- **Business Value:** Look and feel scored lowest in the owner's rating (2026-11-15); a clearer, more attractive app is used more.
- **User Scenario:** A user opens Home and sees the total balance, wallet cards and the latest expenses at a glance, then adds an expense in four taps.
- **Functional Requirements:** Style guide and mockups in two or three directions first; then EP-088 (foundation), EP-089 to EP-093 and EP-098 (screens). Tabs: Home, Transactions, Add, Budgets, More. Charts as SVG with no chart library.
- **Business Rules:** No feature is removed and no data, balance, sync or report changes. The app keeps its own design and copies no other app. Every redesign PR passes the look-and-feel gate: before and after screenshots in English and Arabic, light and dark, phone and desktop, approved by the owner (R14).
- **Financial Impact:** None. Every figure equals today's for the same data.
- **Dependencies:** F-19.01, F-19.03
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: ADR-012, ADR-035, ADR-040. Backlog: EP-088, EP-089, EP-090, EP-091, EP-092, EP-093, EP-098. Other: docs/architecture/roadmap-draft-2026-11-15.md; docs/design/PREMIUM_FINTECH_REDESIGN.md; docs/design/PREMIUM_FINTECH_IMPLEMENTATION_PLAN.md
- **Acceptance Criteria:** Each item's "done when" in BACKLOG.md, and the owner's approval of each PR's screenshots.
- **Open Questions:** The owner's Premium Fintech specification (2026-11-16) sets the direction: navy and gold, Readex Pro, Lucide. Phase 1 (EP-088 foundation) is on `main` (PR #60, 2026-11-16): tokens, font, icons and 12 shared components on web and Android; every screen takes the new palette, font and navigation, with layouts changing from Phase 2. ADR-040 accepted on 2026-11-16 after a check against the specification. Phase 2 (PRs #62 to #65), Batch 1 (PR #66) and Batch 2 (PR #67, 2026-11-18) are on `main`: every screen is in the new look on web and Android. iOS not tested.

#### F-19.15 Motion and feedback

- **Feature ID:** F-19.15
- **Feature Name:** Motion and feedback
- **Module:** 19. Design System and User Experience
- **Description:** Short transitions, pressed states, bars and charts that fill, and a "Saved" message.
- **Covers:** Motion; feedback; reduced motion
- **Business Value:** The app feels responsive and confirms what happened.
- **User Scenario:** A user saves an expense and sees a short "Saved" message.
- **Functional Requirements:** 150 to 250 ms animations that never block input.
- **Business Rules:** Every animation is off when the device or browser asks for reduced motion; nothing moves while a screen reader reads it.
- **Financial Impact:** None.
- **Dependencies:** F-19.14
- **Implementation Status:** Implemented
- **Approval Status:** Accepted
- **Priority:** P1
- **Release:** R1
- **Related References:** ADRs: None. Backlog: EP-099. Other: docs/architecture/roadmap-draft-2026-11-15.md
- **Acceptance Criteria:** Every animation is off under reduced motion; no animation delays a save or a navigation.
- **Open Questions:** None.

## Design System and UI/UX

The current UI has a real foundation: shared tokens, one amount formatter and a two-language catalog. It is not yet a complete design system. Web has no component layer, patterns differ between web and mobile, and the audit found user-facing defects. **No accessibility compliance is claimed.** Everything under "Proposed" is a plan for review and is not built. This documentation changes no screen.

**Documents:** [Design System](../design/DESIGN-SYSTEM.md), [UI and UX Guidelines](../design/UI-UX-GUIDELINES.md), [Screen Inventory](../design/SCREEN-INVENTORY.md), [Gap Analysis](../design/UI-UX-GAP-ANALYSIS.md), [ADR-035](../adr/ADR-035.md), accepted.

### Design foundations (exist in code)

From [tokens.ts](../../packages/ui/src/tokens.ts). Text pairs are checked by a unit test.

<!-- include:swatches -->

| Scale | Values |
|---|---|
| Spacing | 4, 8, 12, 16, 24, 32 |
| Radius | 6, 10, 16, pill |
| Type (size / line) | caption 12/16, label 14/20, body 15/22, title 20/28, amount 24/32 |
| Touch target | 48 |
| Breakpoint | 1024 (sidebar) |
| Elevation | 1 px borders, no shadows |
| Fonts | System fonts only (ADR-012) |
| Icons | Text navigation with a "+", 16 emoji for categories |
| UI libraries | None. Next.js and Expo Router, with native date pickers |

### UI/UX implementation status

| Area | Status | Evidence |
|---|---|---|
| Tokens | Exists | Used across web CSS (206 variable uses, 0 hex colours) and mobile (248 uses, 2 literal glyph sizes) |
| Themes | Exists, no manual choice | Follows the device on both platforms |
| Web components | Missing | CSS classes used directly |
| Mobile components | Partial | 14 shared components |
| Financial components | Partial | `AmountText` shared in concept; the rest per screen |
| Responsive | Partial | One breakpoint; no sideways scroll at tested widths since EP-069 |
| RTL and LTR | Exists | Logical layout, mirrored navigation, layout guards in both languages |
| Accessibility | Partial, **not compliant by claim** | axe: 0 violations on 13 routes, both languages and themes, Chromium, 400 px, 2026-11-05. No TalkBack, VoiceOver or full keyboard test |
| Forms | Exists | Field errors, one at a time; decimals rejected, never rounded |
| Loading and empty | Exists | Consistent text, with actions on empty lists |
| Error states | Partial | No Retry action |
| Success feedback | Partial | Navigation, and a few messages |
| Offline, sync, conflict | Missing | Arrive with EP-021 and EP-022 |
| iOS | Not verified | Never run |

### Component inventory

| Component | Web | Mobile | Target |
|---|---|---|---|
| Button | CSS class | `Button` | Component on both |
| Text input | CSS class | `Field` | Component on both |
| Dropdown or picker | Native select | `ChoiceList`, `CurrencyPicker` | Native on web, sheet on mobile |
| Check list | Native, full-height row | `CheckList` | Keep |
| Segmented control | CSS | Styles per screen | Component on both |
| Date and time | Native | `DateField`, `DateTimeField` | Keep native |
| Card | CSS class | `Card` | Component on both |
| Dialog | `window.confirm` and inline panels | `Alert.alert` | One pattern per platform |
| Tabs, tables, banners | None | None | Proposed, when needed |
| Navigation | `AppShell` | `BottomBar` | Keep |
| Amount | `AmountText` | `AmountText` | Keep; containers must fit it |
| Wallet card, transaction row, category picker | Per screen | Per screen | Shared contract |
| Currency input | `AmountField` | `Field` with options | One component |
| KPI card, charts | Per screen | Per screen | EP-050 |
| Filters | S19 | S19 | EP-052 |

### Screen inventory

Each screen links to its [full specification](../design/SCREEN-INVENTORY.md): purpose, actions, components, navigation, data, rules, states, platforms and languages.

| Screen | Name | Status | Backlog |
|---|---|---|---|
| [S01](../design/SCREEN-INVENTORY.md#s01) | Onboarding | Delivered | EP-008 |
| [S02](../design/SCREEN-INVENTORY.md#s02) | Home | Delivered | EP-012, EP-050, EP-051 |
| [S03](../design/SCREEN-INVENTORY.md#s03) | Transactions | Delivered | EP-011 |
| [S04](../design/SCREEN-INVENTORY.md#s04) | New or edit transaction | Delivered | EP-010, EP-015 |
| [S05](../design/SCREEN-INVENTORY.md#s05) | Transaction details | Delivered | EP-010 |
| [S06](../design/SCREEN-INVENTORY.md#s06) | Wallets | Delivered | EP-009 |
| [S07](../design/SCREEN-INVENTORY.md#s07) | Wallet details | Delivered | EP-009 |
| [S08](../design/SCREEN-INVENTORY.md#s08) | Budgets | Delivered | EP-013 |
| [S09](../design/SCREEN-INVENTORY.md#s09) | Edit budget | Delivered | EP-013 |
| [S10](../design/SCREEN-INVENTORY.md#s10) | Statistics | Delivered | EP-014 |
| [S11](../design/SCREEN-INVENTORY.md#s11) | Categories | Delivered | EP-015 |
| [S12](../design/SCREEN-INVENTORY.md#s12) | Templates | Delivered | EP-015 |
| [S13](../design/SCREEN-INVENTORY.md#s13) | Edit template | Delivered | EP-015 |
| [S14](../design/SCREEN-INVENTORY.md#s14) | Contacts and people | Not built | EP-016, EP-040 |
| [S15](../design/SCREEN-INVENTORY.md#s15) | Debts | Not built | EP-016, EP-038 |
| [S16](../design/SCREEN-INVENTORY.md#s16) | Settings | Placeholder | EP-024 |
| [S17](../design/SCREEN-INVENTORY.md#s17) | Cloud and sync | Delivered | EP-020 |
| [S18](../design/SCREEN-INVENTORY.md#s18) | Receipts | Not built | EP-017 |
| [S19](../design/SCREEN-INVENTORY.md#s19) | Search and filters | Delivered | EP-011 |
| [S20](../design/SCREEN-INVENTORY.md#s20) | Recurring transactions | Not built | EP-018, EP-032 |
| [S21](../design/SCREEN-INVENTORY.md#s21) | Debt & Installment dashboard | Built (PR #113) | EP-057 |
| [S22](../design/SCREEN-INVENTORY.md#s22) | Family Spending dashboard | Not built | EP-058 |
| [S23](../design/SCREEN-INVENTORY.md#s23) | Assets dashboard | Not built | EP-059 |
| [S24](../design/SCREEN-INVENTORY.md#s24) | Investment dashboard | Not built | EP-060 |
| [S25](../design/SCREEN-INVENTORY.md#s25) | Events & Trips dashboard | Not built | EP-061 |
| [S26](../design/SCREEN-INVENTORY.md#s26) | Merchant & Product Price dashboard | Not built | EP-062 |
| [S27](../design/SCREEN-INVENTORY.md#s27) | Net Worth dashboard | Not built | EP-044 |

### Visual and accessibility gaps

Full list in the [Gap Analysis](../design/UI-UX-GAP-ANALYSIS.md).

| ID | Gap | Severity | Backlog |
|---|---|---|---|
| D1 | S02 and S10 amounts overflow their tiles on web, by up to 62 px | High, fixed by EP-069 | EP-069 |
| D2 | Selected option invisible on web S01, S04, S11 and S13 | High, fixed by EP-069 | EP-069 |
| D3 | Page scrolls sideways at 400 px on S02, S04, S10 and S13 | Medium, fixed by EP-069 | EP-069 |
| D4 | Links ignore tokens and are 20 px tall | Medium, fixed by EP-069 | EP-069 |
| D5 | Credit wallets show a negative-balance warning | Medium | EP-064 |
| D6 | Developer screen ids and backlog ids appear on More and placeholders | Low, fixed by EP-069 | EP-069 |
| D7 | S10 crashes near the largest supported amounts | Low | EP-049 |
| G17 | A crashed screen shows an untranslated default page | Medium | EP-071 |
| I1 | S04 on mobile is very long, because lists are fully expanded | Medium | EP-070 |
| I2 | Three confirmation patterns | Medium | EP-071 |
| I10 | The S02 trend has bars on web and text only on mobile | Low | EP-050 |
| G1 | No web component layer | Medium | EP-070 |
| G3 | One breakpoint, and no tablet layout | Medium | EP-072 |
| G4 | Errors have no Retry | Medium | EP-071 |
| G13 | No TalkBack, VoiceOver, zoom or full keyboard test | High | EP-025 |

### Proposed improvements

Nothing here is built yet. The owner approved EP-069 as a high-priority R1 task and accepted ADR-035 on 2026-11-05, and limited other design work before sync to essential R1 needs, with no new UI framework and no redesign. The [EP-069 plan](../architecture/ep-069-plan.md) has the fixes and the test plan.

| Item | R1 Required | R1 Optional, nonblocking | R2 Planned |
|---|---|---|---|
| EP-069 | D1, D2, D3, D4, D6 and layout guards | None | None |
| EP-070 | `link` and `disabled` tokens; category colours in contrast tests; `SegmentedControl`, link and button, `Field` and `Card` on web; `AmountText` container rule; KPI card with EP-050 | `CurrencyInput`, `WalletCard`, `TransactionRow`, `CategoryPicker`, mobile picker sheet | EP-074: migrating every screen, table, bottom sheet |
| EP-071 | Retry on screen errors; replacing `window.confirm`, which uses the browser's language; focus on errors. Offline, sync and conflict states are built inside EP-021 and EP-022 | Success feedback, several errors at once | EP-074: skeletons, broader polish |
| EP-072 | Tablet and desktop widths stay usable, which EP-069's guards check | Wide dashboard grid | EP-074: mobile tablet layouts |
| EP-073 | None | None | All icons |
| EP-024 | None | Manual theme choice | Further theme options |
| EP-025 | WCAG 2.2 AA audit, before release | None | None |

**Dependencies:** EP-069 follows EP-035. The R1 part of EP-070 comes before EP-050, because the dashboard framework reuses it. EP-051 no longer depends on EP-072. **No item in EP-019 to EP-022 depends on a design item,** so these cannot delay sync. EP-025 does depend on them, because they matter for release.

**Effort (judgment, not measurement; compared with EP-014, about 1,600 changed lines):** EP-069 small. EP-070 R1 part smaller than EP-014. EP-071 R1 part small. EP-072 R1 part very small. Together they add less than one EP-014 to the work before EP-050, and none of it to sync itself.

### Actual screenshots of implemented screens

**These are real captures, not proposed designs.** No proposed designs have been drawn. Web images were taken on 2026-11-05 from `main`, with invented data. Android images come from earlier backlog items and may predate later changes. iOS has none.

#### Defects before EP-069

These show the state before the fix. After images are in `docs/ep-069/`.

![Web S02 at 1280 px: amounts overflow their tiles (D1)](../design/screenshots/defect-web-s02-clipped-en.png)
![Web S02 in Arabic at 400 px: amounts overflow (D1, D3)](../design/screenshots/defect-web-s02-clipped-ar.png)
![Web S04 at 400 px: no type appears selected (D2)](../design/screenshots/defect-web-s04-type.png)

#### Web

![S02 checklist](../design/screenshots/web-s02-checklist.png)
![S02 at tablet width](../design/screenshots/web-tablet-s02.png)
![S02 dark theme, phone](../design/screenshots/webphone-dark-s02.png)
![S03 transactions](../design/screenshots/web-s03-history.png)
![S05 details, phone](../design/screenshots/webphone-s05-detail.png)
![S06 wallets](../design/screenshots/web-s06-wallets.png)
![S06 in Arabic, phone](../design/screenshots/webphone-ar-s06.png)
![S07 wallet](../design/screenshots/web-s07-wallet.png)
![S08 empty state](../design/screenshots/web-s08-budgets-empty.png)
![S09 budget editor](../design/screenshots/web-s09-budget-editor.png)
![S10 statistics](../design/screenshots/web-s10-statistics.png)
![S11 categories](../design/screenshots/web-s11-categories.png)
![S12 templates](../design/screenshots/web-s12-templates.png)
![S13 template editor](../design/screenshots/web-s13-template-editor.png)
![S19 filters, phone](../design/screenshots/webphone-s19-filters.png)
![More menu with the temporary language switch](../design/screenshots/web-more.png)
![S16 placeholder](../design/screenshots/web-s16-placeholder.png)

#### Android

![S02 dashboard](../ep-012/android-dashboard.png)
![S02 checklist](../ep-012/android-checklist.png)
![S01 in Arabic](../ep-008/android-ar-step1.png)
![S03 history](../ep-011/android-history.png)
![S03 no results](../ep-011/android-no-results.png)
![S04 from a template](../ep-015/android-from-template.png)
![S05 details](../ep-010/android-at01-detail.png)
![S06 wallets](../ep-009/android-wallet-list.png)
![S07 wallet](../ep-009/android-wallet-detail.png)
![S08 budgets](../ep-013/android-at05.png)
![S10 statistics](../ep-014/android-statistics.png)
![S11 categories](../ep-015/android-categories.png)
![More in Arabic, dark](../ep-004/android-ar-more-dark.png)

## Open Decisions Register

These stay open. Baseline approval does not decide them.

| ID | Decision | Affects | Recommendation |
|---|---|---|---|
| OD-02 | Accept ADR-033, ADR-034 and ADR-039 (ADR-028 accepted 2026-11-15; ADR-029 and ADR-031 accepted 2026-12-21) | R2 modules | Accept each before its module is planned |
| OD-03 | Approve the EP-063 implementation plan | Refunds | Plan follows the PR |
| OD-07 | Amount shares when a transaction changes (ADR-028) | F-06.05 | Edit succeeds, set marked for review, nothing rescales |
| OD-08 | Is a person's phone number synced? | F-06.01 | Decide in the privacy review |
| OD-09 | Can a merchant ever be a person? | F-11.03, F-06.01 | Keep them separate, as in ADR-020 |
| OD-10 | Member budgets change ADR-006's category-only scope | F-06.06 | Accept, kept out of total budgeted |
| OD-11 | Profitability: actual cash or attributable share? | F-07.06 | Needs your input |
| OD-12 | Do gains and losses ever count as income or expense? | F-07.08, F-09.05 | Settled: shown only, never income or expense, for assets (Batch 12, A3) and gold and investment wallets (ADR-031, Batch 13) |
| OD-13 | Depreciation method | F-07.07 | Decide when planning EP-042 |
| OD-14 | Reminder timing, and how often overdue notices repeat | F-04.11, F-08.06 | Settled 2026-11-29 (EP-033 D3, D4): off by default, "1 day before" preselected; no overdue notices |
| OD-15 | Can a schedule change raise a debt's total? | F-08.04 | No; corrections change principal |
| OD-16 | How does the write-off flag appear in reports? | F-08.09 | Decide when planning EP-016 |
| OD-17 | Default karats, splitting a holding, resale of making charges | F-09.01, F-09.02 | Settled in ADR-031 (Batch 13): purity entered per holding, no split, making charges part of cost |
| OD-18 | Card due-date reminders, and expired-card warnings | F-05.02, F-05.04 | Decide when planning EP-041 |
| OD-20 | Can a rating apply to a visit? Who merges duplicates? | F-11.03, F-11.04, F-14.01 | Settled 2026-12-16 (Batch 12, M7, M8): ratings on the merchant only; no merging in R2, rename and delete only |
| OD-21 | Is event budget spend gross or net of refunds? | F-10.02 | Net |
| OD-22 | AI provider, on-device or server, paid-service approval | F-13.01 to F-13.07 | Blocks EP-046, EP-047, EP-068 |
| OD-23 | Can factual insights run on the device with no provider? | F-13.06 | Yes where possible |
| OD-24 | Legal review: Saudi data protection, cloud region, retention, family, property, investment and AI data | F-16.08, F-16.18, F-13.07 | Needed before production sync; outside input |
| OD-25 | Small-business or project workspaces | F-18.01 | Decide; it needs an ADR if approved |
| OD-27 | Custom keypad and recent transactions on the dashboard | F-18.03 | Decide |
| OD-29 | ADR for backup to the user's own cloud drive | F-16.16 | Settled 2026-11-29: ADR-044, accepted with the EP-067 plan |
| OD-30 | Library for Excel export | F-16.14 | Settled 2026-11-29 (EP-066, D1): no library; a small writer in `packages/application` |
| OD-31 | How will iOS be tested? | F-16.21 | Needs a Mac; release blocker |
| OD-33 | Supply the Technical Specification v1.1? | Reference only | Optional; see the gap report |
| OD-36 | Icon set, and whether it needs a new dependency | F-19.10 | Settled 2026-11-16: Lucide (`lucide-react`, `lucide-react-native`, `react-native-svg`), approved by the owner |
| OD-37 | How to group the growing More menu | F-19.11 | Settled 2026-12-24 (owner): seven groups by topic, each dashboard after its list (`MORE_GROUPS`) |
| OD-38 | A mobile accessibility linter (new dependency) | F-19.06 | Decide when planning EP-025 |

### Resolved decisions

| ID | Decision | Affects | Outcome | Date |
|---|---|---|---|---|
| OD-01 | Approve this catalog as the requirements baseline | All | Approved as baseline v1.0 | 2026-11-05 |
| OD-04 | EP-036 plan: should link types be an open list? | F-01.14 | Yes: a validated, extensible registry | 2026-11-05 |
| OD-05 | EP-036 plan: should a save with no changes do nothing? | F-01.14 | Yes: no ledger entry, reversal, version or timestamp change, and no audit event | 2026-11-05 |
| OD-06 | EP-036 plan: should a category or note edit still show "Edited"? | F-01.14 | Yes: genuine metadata edits show "Edited" | 2026-11-05 |
| OD-34 | Accept ADR-035; the direction is approved in principle | Module 19 | ADR-035 accepted | 2026-11-05 |
| OD-35 | Approve the EP-069 implementation plan | F-19.09 | EP-069 plan approved | 2026-11-05 |
| OD-40 | How modification history is kept for metadata edits | F-01.14 | An append-only `record_revisions` table, added in EP-036 | 2026-11-05 |
| OD-28 | Does EP-053 join R1? | F-15.16 | No: R2, after EP-021 (D9) | 2026-11-08 |
| OD-32 | Offer a final export before reset? | F-17.12 | Yes, added with EP-027 (D7) | 2026-11-08 |
| OD-19 | Are attachments included in encrypted backups? | F-12.07, F-16.15 | Not in backup format 1; a later format adds them with EP-017 (Batch 5, D5) | 2026-11-08 |

## Requirements Gap Report

### Result of the completeness check

| Check | Result |
|---|---|
| Backlog items | All referenced; see the traceability tables |
| ADRs | All referenced |
| Existing screens | All 20 plus the 7 reserved dashboards referenced |
| Database models | All stored entities referenced |
| Current tests | All 73 test files referenced |
| Feature verification report, sections 1 to 18 | All 187 items in the owner's module lists map to an entry through **Covers** |
| Application code | Not changed. Features were checked against code on 2026-11-05 and the unit suite ran then; web E2E and Maestro were not rerun |

### Features missing from repository documentation before this catalog

| Feature | Now captured in |
|---|---|
| Refunds | ADR-025, EP-063 |
| Investment performance history | ADR-031, EP-060 |
| Event participant spending and event history | ADR-033, EP-039 |
| Merchant notes | ADR-033, EP-045 |
| Duplicate receipt detection | ADR-033, EP-017 |
| AI category suggestions, factual insights | ADR-034, EP-068 |
| Lowest prices, price trends, unit normalization | ADR-033, EP-045 |
| Wallet classification for investment and restricted funds | ADR-026, EP-051 |
| Asset income, profitability, named co-owners, asset photos | ADR-029, EP-042 |
| Early repayment, schedule adjustments, debt reminders | ADR-030, EP-038 |
| Gold purity and weight | ADR-031, EP-043 |
| Bank account metadata, billing cycle, statement and due dates | ADR-032, EP-041 |
| Excel export | EP-066 |
| Backup to the user's own cloud drive | EP-067 |
| Pause a rule until a date | ADR-027, EP-033 |
| Reset data (in blueprint S16, not named in the backlog) | F-17.12, under EP-024 |

### Duplicate requirements

| Requirement | Where it appeared | Resolution |
|---|---|---|
| People | Contacts, family, borrowers, co-owners, participants | One `people` entity (ADR-028) |
| Reminders | EP-033 and debts | One engine in EP-033; debt reminders in EP-038 |
| Backup and restore | EP-026 and EP-028 | EP-028 only; EP-026 renamed |
| AT-07 | EP-024 and EP-030 | Kept in both; EP-024 now depends on EP-030 |
| Attachments | EP-017, EP-042 | Shared attachments; EP-042 depends on EP-017 |
| Line items and products | EP-017, EP-045, EP-046 | Lines in EP-017, products in EP-045, extraction in EP-046 |
| Income and Expense, Budget, Debt dashboards | Existing screens and later items | Existing screens stay; later items move them, with no duplicate build |

### Contradictory financial rules

| Conflict | Status |
|---|---|
| ADR-006 subtracts refunds, while no refund existed and EP-013 was Done | Resolved by ADR-025; the code follows in EP-063 |
| ADR-001 "only transfers cross currencies", against cross-currency refunds | Resolved by ADR-025: the wallet stays in one currency, and the applied amount is in the original's |
| ADR-002 warning on every negative balance, against credit wallets | Resolved by ADR-026 |
| ADR-020 shares in basis points only, against amount shares | Decided by the owner; recorded in ADR-028 and the EP-036 plan |
| ADR-006 category-only budgets, against member and event budgets | Open: ADR-028, ADR-033 |
| AI advice non-goal, against spending insights | Resolved by the owner: factual only (ADR-034) |
| Blueprint `template_id`, against ADR-016 rules holding their own defaults | Resolved by ADR-027 |
| "No inferred conversion", against unit normalization | Proposed in ADR-033: exact units are allowed, currency conversion is not |
| ADR-016 occurrence ids, against random ledger entry ids | Resolved by ADR-027 |
| 2026-10-25 SRS: `REAL` amounts, no central servers, 100 ms writes, Google Drive sync | Superseded by ADR-001, ADR-007 and ADR-008 and the blueprint targets. The owner approved optional drive backup as EP-067 |
| Blueprint Flutter recommendation and phase labels | Superseded by `AGENTS.md`, `DECISIONS.md` and the backlog |
| Blueprint S05 "allow undo" | Superseded: no undo in R1 (`DECISIONS.md`) |
| Blueprint S08 weekly or custom periods and optional wallet scope | Superseded by ADR-006 |

### Unapproved requirements

Listed so they are not lost; nothing here should be built until decided: F-18.01, F-18.02 and F-18.03. Rules in ADR-029 to ADR-034 marked "for approval" or "proposed" are also not yet decided (ADR-028 was accepted on 2026-11-15), and F-07.06, F-13.07, F-15.16, F-19.10 and F-19.12 are pending a decision.

### Test gaps

| Gap | Type | Where it is closed |
|---|---|---|
| AT-03 concurrent edit | Feature not built | EP-022 |
| AT-08 debt settlement | Feature not built | EP-016 |
| AT-07 through the screens | Only domain level today | EP-030 |
| INV-D14 credit card repayment | Test missing; transfers are otherwise covered | EP-049 |
| iOS | Never run | EP-025, needs a Mac |
| Performance | Targets met at 50,000 entries on `main`; emulator and browsers only, no real phone yet | EP-025, EP-026 |

### Technical Specification v1.1

**Result: not found. It is recorded as a missing reference, and it is not reconstructed here.**

**Searched:** the working tree, every local and remote branch, all Git history by file name and text, `expense-planner-project.zip`, the two archives next to the repository (`Expense_Planner_AI_Development_Handoff_Chat.zip`, `expense_planner_decisions_and_backlog_v1_1 Claude.zip`), and the project folder. The blueprint's Part III is a different document.

**All references**

| Where | Reference |
|---|---|
| ADR-001 to ADR-008 | "Source: Technical Specification v1.1, Section 10" |
| ADR-009 | "Source: Technical Specification v1.1, Section 3" |
| `docs/README.md` | A placeholder asking for the file |
| `docs/spikes/EP-003a-plan.md` | "not yet in `docs/`" |
| `AGENTS.md` | Said it was in `docs/`; corrected by this PR |

**What depends on it:** only the provenance of ADR-001 to ADR-009. Each states its decision in full, so nothing needs the specification to be understood or implemented.

**Superseded by:** the accepted ADRs, `DECISIONS.md`, the blueprint, `BACKLOG.md` and, once approved, this catalog.

**Is it genuinely required? No.** It would only help if you want the original reasoning on record. If you have it, it goes in `docs/` unchanged.

### Not reviewed

Android was not re-run for the UI audit itself, Firefox and WebKit were not measured, and screen readers have never been tested; see the [Gap Analysis](../design/UI-UX-GAP-ANALYSIS.md).

The 35 reference screenshots in the project folder's `PIC` directory were not opened for this catalog. The blueprint's Appendix A traces 11 of them. They may be worth a separate pass if you think a feature in them was missed. Screenshot values must never be used as data.

### Non-goals, unless separately approved

Direct bank connectivity, real-money transfers, AI-generated financial advice, public social features, automated FX fetching, production subscription billing, and shared family ledgers.

## Baseline and Change Control

| Item | Value |
|---|---|
| Baseline version | v1.0 |
| Approved | By the product owner, 2026-11-05 |
| Previous draft | [Version 0.2](archive/CATALOG-v0.2-draft-649b58c.md), from commit `649b58c` |
| Baseline commit | The merge commit of the PR that records this approval, tagged `catalog-baseline-v1.0` |

**What the approval covers:** the features, their scope, and their release and priority classification. **What it does not cover:** it does not mark anything as built, does not accept the open decisions above, and does not accept rules in proposed ADRs (ADR-028 to ADR-034).

### Final consistency verification

| Check | Result |
|---|---|
| Traceability | All backlog items, ADRs, screens, acceptance tests, stored models and test files are referenced; see Traceability |
| Release against the backlog | No mismatches. Every R1 or R2 feature has a backlog item in that release; Future features have none |
| Priority against the backlog | 7 features differed and were aligned to their backlog items. F-19.02 stays lower, as the owner deferred it |
| Implementation status against the backlog | No feature marked Implemented lacks a Done backlog item, and no unbuilt feature has only Done items |
| Scope accepted, rules still proposed | F-12.01, F-12.02, F-13.01, F-13.02, F-13.05, F-13.06, F-14.01, F-14.02, F-14.03 and F-17.07: scope is accepted, while their rules in ADR-030, ADR-033 and ADR-034 stay proposed (ADR-028 accepted 2026-11-15) |
| Financial rules against accepted ADRs | No conflict found, by reading the entries against the ADRs. This is a review by reading, not a mechanical proof. Current behaviour that later items change is described as such: refunds (F-01.19) and reversals on metadata edits (F-01.13, F-01.14) |
| Unresolved decisions | All listed in the Open Decisions Register |

The build now fails on an unknown backlog item, a release mismatch, or a feature marked Implemented with no Done backlog item.

### Keeping the catalog current

This is a standing project rule, also in `AGENTS.md`.

- Update the catalog whenever a feature is added, implemented, modified, tested, merged, deferred, removed or reclassified, or an ADR affects it, in the same PR where practical.
- A feature is Implemented only when its code is merged into `main` and its required tests have passed. Say whether code is on a local branch, in an open PR, or on `main`, and list what remains untested.
- Regenerate with `node scripts/build-catalog.mjs --pdf`. CI runs `--check`, so a stale Markdown or HTML catalog fails the build. CI does not rebuild the PDF.
- Update the backlog, decision log, ADRs, screen inventory and design documents when affected, and add a row to the Change History.
- The private review page does not update by itself. It is republished by hand after each relevant merge, showing the commit it came from.
- A change to an approved requirement needs the owner's approval, and raises the catalog version.

### Change History

| Version | Date | Commit | Change |
|---|---|---|---|
| 2.0 | 2026-12-25 | 88dad3b | No requirement change: EP-023 merged (PR #144, f42e5a5, and PR #145, 88dad3b); F-16.12 Implemented (admin portal and audit logging, screens A01 to A05, local Supabase stack only); EP-023 Done |
| 2.0 | 2026-12-24 | 93522b0 | No requirement change: F-15.16 Implemented, "Opens with" on S16 (owner, 2026-12-24, D1 to D4); F-19.08 and F-16.22 Implemented, their gaps already closed by EP-071, EP-021, EP-022, EP-099 and EP-021's `packages/sync`; F-12.07 text corrected (asset photos built in EP-042), still Partial; Executive Summary rewritten |
| 2.0 | 2026-12-24 | 2521384 | No requirement change: F-19.11 Implemented, More grouped by topic (OD-37 settled by the owner); F-05.06 Implemented, "Pay card" on S07 (owner, 2026-12-24) |
| 2.0 | 2026-12-24 | 8e59e9a | Status reconciliation, no requirement change: features built and merged in earlier items but never moved in the catalog are set to Implemented, each checked against the backlog, DECISIONS and the code: F-01.03, F-01.04, F-01.16 to F-01.19, F-01.21, F-04.10, F-05.01 to F-05.04 (and Accepted with ADR-032), F-06.01, F-06.02, F-06.04 to F-06.07, F-07.01, F-07.04, F-12.01, F-12.02, F-15.06, F-15.13, F-15.14, F-15.18, F-19.01, F-19.03, F-19.04, F-19.07, F-19.10 and F-19.13. Still Partial, with their gap noted: F-05.06, F-12.07, F-15.16, F-16.18, F-16.22, F-17.11, F-19.05, F-19.08, F-19.11 |
| 2.0 | 2026-12-24 | 128d1a6 | Batches 14 and 15 merged (PR #130 to PR #137) and verified (docs/batch-15/verification.md); ADR-054 accepted: F-06.03, F-07.02, F-08.08, F-09.07, F-15.02, F-15.04, F-15.05 and F-15.08 to F-15.10 Implemented; F-10.04 and F-10.05 Accepted and Implemented (D6); EP-044, EP-054, EP-055, EP-060 to EP-062, EP-087, EP-103 and EP-117 Done, EP-074 R2 part Done |
| 1.9 | 2026-12-22 | a9a4ce5 | Batch 13 PR D merged (PR #127): EP-043 Done; F-09.01 to F-09.06 Implemented (S34 Investments, holding detail, buy and sell, S07 Investment section, web and Android); OD-12 and OD-17 settled by ADR-031; F-09.07 stays Designed for EP-060; no requirement change |
| 1.9 | 2026-12-21 | 1d7106b | Batch 13 PRs A to C merged (PR #123, 72598a6; PR #124, 9d7cf8d; PR #125, 1d7106b); ADR-029 and ADR-031 accepted: F-07.03 and F-07.05 to F-07.10 Implemented and Accepted (F-07.02 stays Partial for EP-117); F-15.03 Implemented; F-09.01 to F-09.06 Partial and Accepted (core only, screens in PR D); F-09.07 Designed and Accepted; no requirement change |
| 1.9 | 2026-12-15 | f6f1a55 | EP-017 PR B merged (PR #116), after PR A (PR #115, 91407a1): F-12.03, F-12.05 and F-12.06 Implemented and Accepted (ADR-052); EP-017 Done; no requirement change |
| 1.9 | 2026-12-04 | 55670ad | EP-038 PR C merged (PR #93): F-08.02 to F-08.06 Implemented; F-08.08 stays Partial (financed assets wait for EP-042); EP-038 Done; no requirement change |
| 1.9 | 2026-12-03 | PR #93, open | EP-038 PR B merged (PR #92, 9de64e7): F-08.04 and F-08.06 Partial on `main`. PR C built: installment screens on web and Android for F-08.02 to F-08.06 and F-08.08, still Partial until merged; EP-106 added (two flaky web tests that predate PR C); no requirement change |
| 1.9 | 2026-12-03 | PR #92, open | EP-038 PR A merged (PR #91, c463eb5): F-08.02 and F-08.08 Partial on `main`; rebate timing confirmed. PR B built: F-08.04 and F-08.06 Partial (open PR #92) |
| 1.8 | 2026-12-03 | PR #91, open | EP-038 plan approved with amendments (D1 to D26, Q1 to Q6); ADR-030 accepted; F-08.06 Accepted. PR A built: F-08.02 and F-08.08 Partial (open PR #91); F-08.03, F-08.05 and F-08.09 updated; F-08.04 open question answered (D3). EP-104 and EP-105 added |
| 1.7 | 2026-12-02 | PR #87 (0f48a8c) | Batch 8 merged: EP-053 and EP-056 Done; F-19.12 Implemented; F-15.16 Partial on `main` (preferred dashboard waits for a second dashboard); F-15.18 Partial (installments with EP-038) |
| 1.7 | 2026-12-02 | PR #87, open | Batch 8 approved (D1 to D7) and built: EP-056 "Coming up" on Home (F-15.18) and EP-053 Home preferences (F-15.16, F-19.12 Partial, not yet on `main`). F-18.02 corrected: the Hijri setting stays on each device, like other profile settings (D7); EP-103 added |
| 1.6 | 2026-12-02 | PR #88 (9c69a00) | EP-039 PR B merged (plan approved, B1 to B5): S29 Events, S30 Tags, the S04 tag and event fields, S03, S05 and S10 on web and Android; F-10.01, F-10.02, F-10.03, F-11.01 and F-11.02 Implemented, EP-039 Done; no requirement change |
| 1.6 | 2026-12-02 | PR #86 (584b620) | EP-039 PR A merged (plan approved, D1 to D11; ADR-045 accepted): F-10.01, F-10.02, F-10.03, F-11.01 and F-11.02 Partial (on `main`; screens in PR B); backup format 5; no requirement change |
| 1.6 | 2026-11-30 | branch `ep-067-plan` | EP-067 on hold by the owner after spikes S1 and S1b failed; F-16.16 stays Planned, to resume with the Google Drive API after release readiness |
| 1.6 | 2026-12-01 | PR #81 | Batch 7 merged (505fa0f): EP-065 template archive and favourites, F-03.06 Implemented, EP-065 Done; EP-101 recorded, no fix (D2) |
| 1.6 | 2026-11-30 | PR #79 | EP-048 PR B merged (8ea82cd): split lines on S04, S05 and S03 on web and Android; F-12.04 Implemented, EP-048 Done |
| 1.6 | 2026-11-30 | PR #78 | EP-048 PR A merged (638dfd9): split transactions in the ledger, reports, CSV, Excel and sync; F-12.04 Partial until the screens (PR #79) merge |
| 1.6 | 2026-11-30 | PR #78, open | EP-048 PR A built (plan approved, D1 to D10): F-12.04 Partial (open PR; screens in PR B). Transaction groups (F-12.05) move from EP-048 to EP-017 (D1); no requirement change |
| 1.6 | 2026-11-30 | PR #77 | EP-097 merged (1f44f67): Android app shortcuts and the Quick add widget; F-17.13 Implemented (Pixel launcher on the emulator only); EP-097 Done |
| 1.6 | 2026-11-30 | PR #77, open | EP-097 built (Android app shortcuts and Quick add widget, no new dependency): F-17.13 Partial (open PR) |
| 1.6 | 2026-11-30 | PR #76 | EP-096 merged (8845dd5): Hijri dates, display only, on web and Android; F-18.02 Implemented (iOS not tested); EP-096 Done |
| 1.6 | 2026-11-30 | PR #76, open | EP-096 built (Hijri dates, display only, no new dependency): F-18.02 Partial (open PR) |
| 1.6 | 2026-11-30 | PR #75 | EP-066 merged (e46b2e3): Excel export on web and Android; F-16.14 Implemented (iOS not tested); EP-066 Done. The owner accepted about 9 s for a 50,000-entry export. OD-29 settled by ADR-044 |
| 1.6 | 2026-11-29 | PR #75, open | EP-066 built (Excel export on web and Android, no new dependency): F-16.14 Partial (open PR); OD-30 settled (D1) |
| 1.6 | 2026-11-29 | PR #74 | EP-033 merged (dc7ebd3): reminders, the S20 calendar and pause until a date on web and Android; F-04.11 and F-17.07 Implemented (iOS not tested); EP-033 Done |
| 1.6 | 2026-11-29 | PR #74, open | EP-033 built (reminders, S20 calendar, pause until a date; ADR-043 accepted): F-04.11 and F-17.07 Partial (open PR). Requirement change approved by the owner (D1): on web a reminder shows only while a tab is open, not on installed web apps with every tab closed. OD-14 settled (D3, D4) |
| 1.5 | 2026-11-29 | PR #73 | EP-100 merged: cloud people, debts and payments sync with several rows per account; a debt made before linking no longer blocks the first upload; a refused first upload pauses sync instead of hiding data; critical defects D7 and D8 closed; EP-100 Done |
| 1.5 | 2026-11-29 | PR #73, open | EP-100 built, in review: cloud indexes fixed (D7) and two first-upload defects found and fixed (D8); local stack only |
| 1.5 | 2026-11-28 | PR #70 | EP-100 added (P0, R1, first after EP-095): cloud people, debts and payments limited to one live row per account; critical defect D7 recorded; no feature status change |
| 1.5 | 2026-11-28 | PR #69 | EP-095 merged (savings goals, ADR-041): F-02.09 Implemented on `main`; EP-095 Done; More-400 visual baseline gains the Savings goals row |
| 1.5 | 2026-11-19 | PR #69, open | EP-095 built (savings goals, ADR-041 accepted): F-02.09 Partial (open PR #69); S28 added; backup format 4 |
| 1.5 | 2026-11-19 | PR #68 | EP-094 merged (bill photos, ADR-042): F-12.01, F-12.02 and F-12.07 Partial on `main` (receipts on S18, asset attachments and upload stay with EP-017 and later items); EP-094 Done |
| 1.5 | 2026-11-19 | PR #68, open | EP-094 built (bill photos, ADR-042 accepted): F-12.01, F-12.02 and F-12.07 Partial (open PR #68); backup format 3 with encrypted photo segments |
| 1.5 | 2026-11-18 | PR #67 | Batch 2 merged: Settings (S16) as a grouped list with sub-pages, the More hub, S01, S05, S11 to S15, S17 with its review list, S20 and the lock screen in the new look; empty states with one action; motion and a "Saved" message, off under reduced motion; EP-093, EP-098 and EP-099 Done; F-19.14 and F-19.15 Implemented |
| 1.5 | 2026-11-18 | PR #66 | Batch 1 merged (F-19.14): Transactions (S03, Phase 2E), Wallets (S06, S07), Budgets (S08, S09) and Statistics charts (S10) redesigned; tab labels stay on one line at large text; EP-091 and EP-092 Done; EP-093 and EP-098 stay In progress for Batch 2; no feature status change |
| 1.5 | 2026-11-17 | PR #65 | Phase 2D merged (F-19.14, EP-090): Add/Edit transaction redesigned (large amount, wallet and category pickers, recent-category chips, More details, fixed Cancel and Save); EP-089 Done after the deferred full suites; no feature status change |
| 1.5 | 2026-11-17 | PR #64 | Phase 2C merged (F-19.14, EP-089): Home redesigned (balance card, quick actions, wallet cards, donut and trend, recent transactions); no feature status change |
| 1.5 | 2026-11-16 | PR #63 | Phase 2B merged (F-19.14): tabs Home, Transactions, Add, Budgets, More (R4); wallets first under More; desktop frame classes; no feature status change |
| 1.5 | 2026-11-16 | PR #62 | Phase 2A merged (F-19.14): category colours from S11 everywhere, tree picker, selectors, compact controls; no feature status change |
| 1.5 | 2026-11-16 | docs PR | ADR-040 accepted (owner, after verification against the specification); category colour rule decided; Phase 2 plan written for approval |
| 1.5 | 2026-11-16 | PR #60 | EP-088 merged (Premium Fintech foundation, Phase 1): EP-088 and EP-073 Done; F-19.10 and F-19.14 Partial on `main` |
| 1.5 | 2026-11-16 | PR #60, open | EP-088 Phase 1 (Premium Fintech foundation): F-19.10 and F-19.14 Partial; OD-36 settled (Lucide); ADR-040 proposed |
| 1.5 | 2026-11-16 | PR #59 | Owner approved the redesign and new features (R1 to R15): new F-02.09 savings goals, F-17.13 Android quick add, F-19.14 visual redesign and F-19.15 motion and feedback; F-18.02 Hijri dates accepted for R2 (display only); F-19.10 icons accepted and moved to R1; bill photos split from EP-017 into EP-094 (F-12.01, F-12.02); EP-088 to EP-099 added |
| 1.4 | 2026-11-16 | PR #58 | EP-029 merged (Batch 6 PR B): F-16.19 Implemented |
| 1.4 | 2026-11-15 | PR #58, open | EP-029 built (Batch 6 PR B, open PR): F-16.19 Partial (open PR #58); app lock on web (hides the screen only) and Android |
| 1.4 | 2026-11-15 | PR #57 | EP-016 merged (Batch 6 PR A): F-08.01, F-08.07 and F-08.09 Implemented; F-06.01, F-06.03, F-08.03 and F-08.05 Partial (people roles in other modules, EP-087, EP-038); AT-08 passes on web and Android |
| 1.4 | 2026-11-15 | PR #57 | EP-016 built (Batch 6 PR A, open PR): F-06.01, F-06.03, F-08.01, F-08.03, F-08.05, F-08.07 and F-08.09 Partial (open PR #57); AT-08 passes on web and Android |
| 1.4 | 2026-11-15 | PR #57 | Batch 6 plan approved (EP-016, EP-029); ADR-028 accepted; write-off reporting settled (D8); EP-087 added. F-06.01 and F-06.06 Accepted, F-08.09 Accepted |
| 1.4 | 2026-11-15 | PR #56 | EP-025 manual passes and the real phone run postponed by the owner, no date set; EP-025 stays In progress. No status change |
| 1.4 | 2026-11-15 | PR #54 | EP-023 deferred until just before the first cloud project; EP-025 next. No status change |
| 1.4 | 2026-11-14 | PR #50 | Status update: EP-021 Done (PR B, sync triggers and S17 sync status). F-16.10 Implemented; AT-04 passes on web (Chromium, Firefox) and Android against the local stack |
| 1.4 | 2026-11-14 | PR #49 | Status update: EP-021 PR A (sync core) merged; EP-021 stays In progress. F-16.10 Partial; the same recurring occurrence from two devices is a replay (owner, 2026-11-14) |
| 1.4 | 2026-11-13 | PR #48 | Status update: EP-020 Done. F-16.09 Implemented; S17 delivered on web and Android |
| 1.4 | 2026-11-10 | PR #47 | Status update: EP-019 Done. F-16.08 Implemented. AT-04 in full moved from EP-020 to EP-021 |
| 1.4 | 2026-11-08 | PR #46 | Status update: EP-028 Done. F-16.15 Implemented |
| 1.4 | 2026-11-08 | PR #46, open | EP-028 in open PR #46: F-16.15 Partial (open PR #46). Owner approved native key derivation on Android (`react-native-quick-crypto`). Nothing new on `main` |
| 1.4 | 2026-11-08 | PR #45 | Status update: EP-027 Done. F-16.13 and F-16.17 Implemented |
| 1.4 | 2026-11-08 | PR #45, open | Owner decisions with the Batch 5 plan (D1 to D6), and EP-027 in open PR #45: F-16.13 and F-16.17 Partial (open PR #45). Nothing new on `main` |
| 1.4 | 2026-11-08 | PR #44 | Status update: EP-030, EP-024 and EP-031 Done (Batch 4); ADR-038 accepted. F-01.10, F-01.11, F-15.17, F-16.07, F-17.03, F-17.04, F-17.05, F-17.12 and F-19.02 Implemented; F-16.17 and F-16.18 stay Partial (export reminders in EP-027, cloud privacy with sync) |
| 1.4 | 2026-11-08 | PR #44, open | Owner decisions with the Batch 4 plan: date format leaves R1 (F-17.05, D6), EP-053 and its features move to R2 (F-15.16, F-19.12, D9), export rows and the reminder banner move to EP-027 (D8). Batch 4 in open PR #44: F-01.10, F-01.11, F-15.17, F-16.07, F-17.03 to F-17.05, F-17.12 and F-19.02 Partial (open PR #44); ADR-038 proposed. Nothing new on `main` |
| 1.3 | 2026-11-08 | PR #43 | Status update, with no requirement change: EP-049 to EP-052 Done (Batch 3). F-01.22, F-05.05, F-15.01, F-15.11, F-15.12, F-15.15 and F-15.19 Implemented; F-15.13, F-15.14 and F-15.18 stay Partial, as their remaining parts are R2 (EP-054 to EP-056). EP-053 evaluated, not built |
| 1.3 | 2026-11-07 | PR #42 | Status update, with no requirement change: EP-070 to EP-072 (R1 parts) Done, merged. F-17.11, F-19.01, F-19.03, F-19.05 and F-19.08 stay Partial, as their remaining parts are in EP-074, EP-021 and EP-022 |
| 1.3 | 2026-11-07 | PR #42, open | Status update, with no requirement change: Batch 2 (EP-070 to EP-072, R1 parts) In review; F-17.11, F-19.01, F-19.03, F-19.05 and F-19.08 stay Partial |
| 1.3 | 2026-11-07 | PR #41 | Status update, with no requirement change: F-04.01 to F-04.09 Implemented, EP-018 and EP-032 Done (Batch 1). F-04.10 stays Partial until sync |
| 1.3 | 2026-11-07 | PR #39, open | Status update, with no requirement change: F-04.01 to F-04.06 and F-04.10 Partial. EP-018 PR A builds rules, versions, occurrences, deterministic ids and catch-up, with no screens; D1 to D9 recorded |
| 1.3 | 2026-11-07 | PR #38 | Status update, with no requirement change: F-16.06 Implemented, EP-037 Done; every target met at 50,000 entries on the emulator and in browsers |
| 1.3 | 2026-11-07 | PR #37 | ADR-037 accepted, and owner decisions on EP-037's targets recorded. F-16.06 stays Partial |
| 1.3 | 2026-11-07 | PR #36 | Status update, with no requirement change: F-16.06 Partial. EP-037 PR A merged with its baseline; saves, S02 and S10 miss their targets at 50,000 entries, and scoped ledger loading is not started |
| 1.3 | 2026-11-06 | PR #27, open | Owner decisions: financial history blocks a wallet delete (F-01.01, EP-077), and no record moves to a wallet in another currency (F-01.13, EP-078). Neither is on `main` yet |
| 1.2 | 2026-11-06 | PR #27, open | Owner decision: a record in an archived wallet can move to an active wallet, with safeguards (F-01.14, EP-076). A move to another currency is rejected. EP-075 and EP-076 in one open PR; neither is on `main` yet |
| 1.1 | 2026-11-06 | PR #26 | Owner decision: a metadata edit on a record in an archived wallet is allowed (F-01.14, EP-076). EP-075 added for the Android S04 keyboard defect (F-19.05). Both come before EP-063. Nothing newly built |
| 1.0 | 2026-11-06 | PR #25 | Status update, with no requirement change: F-01.14 metadata edits and record links Implemented, EP-036 Done, migration 8 on `main` |
| 1.0 | 2026-11-05 | PR #24 | Status update, with no requirement change: F-19.09 Implemented, EP-069 Done; D7 and the error page recorded |
| 1.0 | 2026-11-05 | PR #23 | Status update, with no requirement change: F-01.15 capital movements Implemented, EP-035 Done, migration 7 on `main` |
| 1.0 | 2026-11-05 | Tag `catalog-baseline-v1.0` | Approved as the requirements baseline. ADR-035 accepted, EP-036 decisions recorded, Project Progress Dashboard and report header added, 7 priorities aligned |
| 0.2 | 2026-11-05 | `649b58c` (PR #21) | Draft: Design System and UI/UX module, 184 features |
| 0.1 | 2026-11-05 | PR #21, first commits | Draft: 171 features |

## Traceability

Generated from the repository each time the catalog is built.

<!-- generated:traceability -->

| Compared against | Items | Not referenced by any feature |
|---|---:|---|
| Backlog items | 119 | EP-085, EP-079, EP-080, EP-081, EP-082, EP-083, EP-100, EP-101, EP-102, EP-104, EP-105, EP-106, EP-107, EP-108, EP-109, EP-110, EP-111, EP-112, EP-113, EP-103, EP-114, EP-115, EP-116, EP-118 |
| ADRs | 54 | ADR-036, ADR-037, ADR-046, ADR-047, ADR-048, ADR-049, ADR-050, ADR-051 |
| Screens S01 to S27 | 27 | None |
| Acceptance tests AT-01 to AT-10 | 10 | None |
| Stored data models | 37 | appLock.ts, asset.ts, attachment.ts, cloudLink.ts, dashboardPreferences.ts, debt.ts, debtSchedule.ts, event.ts, goal.ts, holding.ts, household.ts, memberBudget.ts, merchant.ts, paymentCard.ts, product.ts, profileSettings.ts, receipt.ts, recurring.ts, refund.ts, reminder.ts, tag.ts, transactionGroup.ts, walletDetails.ts |
| Test files | 377 | apps/mobile/e2e/asset-dashboard.yaml, apps/mobile/e2e/assets-ar.yaml, apps/mobile/e2e/assets-part2.yaml, apps/mobile/e2e/assets.yaml, apps/mobile/e2e/b1-text200.yaml, apps/mobile/e2e/b2-text200.yaml, apps/mobile/e2e/backup-restore.yaml, apps/mobile/e2e/batch10.yaml, apps/mobile/e2e/batch11-cards.yaml, apps/mobile/e2e/batch11-family-ar.yaml, apps/mobile/e2e/batch11-family.yaml, apps/mobile/e2e/budget-breakdown-ar.yaml, apps/mobile/e2e/budget-breakdown.yaml, apps/mobile/e2e/category-move-ar.yaml, apps/mobile/e2e/category-move.yaml, apps/mobile/e2e/category-search-ar.yaml, apps/mobile/e2e/category-search.yaml, apps/mobile/e2e/category-tree-ar.yaml, apps/mobile/e2e/category-tree.yaml, apps/mobile/e2e/cloud-sync.yaml, apps/mobile/e2e/conflict-review.yaml, apps/mobile/e2e/contacts-import.yaml, apps/mobile/e2e/design-review-094.yaml, apps/mobile/e2e/design-review-2a.yaml, apps/mobile/e2e/design-review-2b.yaml, apps/mobile/e2e/design-review-2c.yaml, apps/mobile/e2e/design-review-2d.yaml, apps/mobile/e2e/design-review-2e.yaml, apps/mobile/e2e/design-review-b1.yaml, apps/mobile/e2e/design-review-b2.yaml, apps/mobile/e2e/design-review.yaml, apps/mobile/e2e/ep057-debt-dashboard.yaml, apps/mobile/e2e/ep094-text200.yaml, apps/mobile/e2e/ep113-charge-return.yaml, apps/mobile/e2e/ep116-income-return.yaml, apps/mobile/e2e/event-price-overview.yaml, apps/mobile/e2e/events-ar.yaml, apps/mobile/e2e/events.yaml, apps/mobile/e2e/export-excel-ar.yaml, apps/mobile/e2e/export-excel.yaml, apps/mobile/e2e/export-import.yaml, apps/mobile/e2e/financed-asset.yaml, apps/mobile/e2e/goals-ar.yaml, apps/mobile/e2e/goals.yaml, apps/mobile/e2e/hijri-ar.yaml, apps/mobile/e2e/hijri.yaml, apps/mobile/e2e/home-b8-ar.yaml, apps/mobile/e2e/home-b8.yaml, apps/mobile/e2e/home-text200.yaml, apps/mobile/e2e/installments-ar.yaml, apps/mobile/e2e/installments-more.yaml, apps/mobile/e2e/installments-text130.yaml, apps/mobile/e2e/installments.yaml, apps/mobile/e2e/investments.yaml, apps/mobile/e2e/merchants-ar.yaml, apps/mobile/e2e/merchants.yaml, apps/mobile/e2e/pay-card.yaml, apps/mobile/e2e/photos.yaml, apps/mobile/e2e/preferred-dashboard.yaml, apps/mobile/e2e/quick-add-ar.yaml, apps/mobile/e2e/quick-add.yaml, apps/mobile/e2e/receipts.yaml, apps/mobile/e2e/recurring-ar.yaml, apps/mobile/e2e/recurring.yaml, apps/mobile/e2e/refunds-ar.yaml, apps/mobile/e2e/refunds.yaml, apps/mobile/e2e/reminders-ar.yaml, apps/mobile/e2e/reminders-fire.yaml, apps/mobile/e2e/reminders.yaml, apps/mobile/e2e/restore-repeat.yaml, apps/mobile/e2e/s04-arabic.yaml, apps/mobile/e2e/s04-keyboard.yaml, apps/mobile/e2e/s04-text200.yaml, apps/mobile/e2e/settings.yaml, apps/mobile/e2e/split-ar.yaml, apps/mobile/e2e/split.yaml, apps/mobile/e2e/tags.yaml, apps/mobile/e2e/transaction-date-audit-ar.yaml, apps/mobile/e2e/transaction-date-audit.yaml, apps/mobile/e2e/transactions-archived-wallet.yaml, apps/mobile/e2e/transactions-text200.yaml, apps/mobile/e2e/wallet-history-and-currency.yaml, apps/mobile/e2e/wallets-credit-ar.yaml, apps/mobile/e2e/wallets-credit.yaml, apps/mobile/test/assetDashboard.test.tsx, apps/mobile/test/assets.test.tsx, apps/mobile/test/benchmarkRoute.test.tsx, apps/mobile/test/conflicts.test.tsx, apps/mobile/test/contactImport.test.tsx, apps/mobile/test/designGalleryRoute.test.tsx, apps/mobile/test/eventPriceOverview.test.tsx, apps/mobile/test/events.test.tsx, apps/mobile/test/goals.test.tsx, apps/mobile/test/installmentAsset.test.tsx, apps/mobile/test/investments.test.tsx, apps/mobile/test/merchants.test.tsx, apps/mobile/test/motion.test.tsx, apps/mobile/test/netWorth.test.tsx, apps/mobile/test/newRecordForms.test.tsx, apps/mobile/test/newerVersion.test.tsx, apps/mobile/test/photos.test.tsx, apps/mobile/test/quickAdd.test.tsx, apps/mobile/test/receipts.test.tsx, apps/mobile/test/recurring.test.tsx, apps/mobile/test/refunds.test.tsx, apps/mobile/test/reminders.test.tsx, apps/mobile/test/replacing.test.tsx, apps/mobile/test/screenKeyboard.test.tsx, apps/mobile/test/selectors.test.tsx, apps/mobile/test/settings.test.tsx, apps/mobile/test/sync.test.tsx, apps/mobile/test/unsavedLinks.test.tsx, apps/mobile/test/uxStates.test.tsx, apps/web/test/add-layout.spec.ts, apps/web/test/asset-dashboard-shots.spec.ts, apps/web/test/asset-dashboard.spec.ts, apps/web/test/assets-part2-shots.spec.ts, apps/web/test/assets-part2.spec.ts, apps/web/test/assets-shots.spec.ts, apps/web/test/assets.spec.ts, apps/web/test/backup.spec.ts, apps/web/test/batch1-layout.spec.ts, apps/web/test/batch10-shots.spec.ts, apps/web/test/batch10.spec.ts, apps/web/test/batch11-shots.spec.ts, apps/web/test/batch11.spec.ts, apps/web/test/batch15-shots.spec.ts, apps/web/test/chargeReturns.spec.ts, apps/web/test/dashboard-filters.spec.ts, apps/web/test/data.spec.ts, apps/web/test/debtDashboard.spec.ts, apps/web/test/design-components.spec.ts, apps/web/test/design-review.spec.ts, apps/web/test/event-price-dashboards.spec.ts, apps/web/test/events.spec.ts, apps/web/test/financed-assets.spec.ts, apps/web/test/goals.spec.ts, apps/web/test/hijri.spec.ts, apps/web/test/home-batch8.spec.ts, apps/web/test/home-layout.spec.ts, apps/web/test/incomeReturns.spec.ts, apps/web/test/installments.spec.ts, apps/web/test/investments-shots.spec.ts, apps/web/test/investments.spec.ts, apps/web/test/merchants-shots.spec.ts, apps/web/test/merchants.spec.ts, apps/web/test/motion.spec.ts, apps/web/test/new-record-forms.spec.ts, apps/web/test/offline-navigation-b2.spec.ts, apps/web/test/offline-navigation-c.spec.ts, apps/web/test/offline-navigation-debts.spec.ts, apps/web/test/offline-navigation.spec.ts, apps/web/test/pay-card.spec.ts, apps/web/test/photos.spec.ts, apps/web/test/preferred-dashboard.spec.ts, apps/web/test/pwa.spec.ts, apps/web/test/receipts-shots.spec.ts, apps/web/test/receipts.spec.ts, apps/web/test/record-identity-assets.spec.ts, apps/web/test/record-identity-b2.spec.ts, apps/web/test/record-identity-c.spec.ts, apps/web/test/record-identity-debts.spec.ts, apps/web/test/record-identity.spec.ts, apps/web/test/recurring.spec.ts, apps/web/test/refunds.spec.ts, apps/web/test/reminders.spec.ts, apps/web/test/save-consistency.spec.ts, apps/web/test/settings.spec.ts, apps/web/test/split-shots.spec.ts, apps/web/test/split.spec.ts, apps/web/test/tags.spec.ts, apps/web/test/transactions-layout.spec.ts, apps/web/test/ux-states.spec.ts, packages/application/test/account.test.ts, packages/application/test/adr048.test.ts, packages/application/test/adr048Import.test.ts, packages/application/test/allocations.test.ts, packages/application/test/assetDashboard.test.ts, packages/application/test/assets-part2.test.ts, packages/application/test/assets.test.ts, packages/application/test/backup.test.ts, packages/application/test/benchmark.test.ts, packages/application/test/categoryPicker.test.ts, packages/application/test/categoryReorganize.test.ts, packages/application/test/chargeReturns.test.ts, packages/application/test/contactImport.test.ts, packages/application/test/dashboardFilters.test.ts, packages/application/test/dataExchange.test.ts, packages/application/test/dayTotals.test.ts, packages/application/test/debtDashboard.test.ts, packages/application/test/debtSchedules.test.ts, packages/application/test/eventsPriceDashboards.test.ts, packages/application/test/family.test.ts, packages/application/test/financedAssets.test.ts, packages/application/test/financedPurchases.test.ts, packages/application/test/goals.test.ts, packages/application/test/holdings.test.ts, packages/application/test/homeBatch8.test.ts, packages/application/test/incomeTransactionReturns.test.ts, packages/application/test/installmentForms.test.ts, packages/application/test/investmentDashboard.test.ts, packages/application/test/investmentScreens.test.ts, packages/application/test/merchants.test.ts, packages/application/test/netWorth.test.ts, packages/application/test/payCard.test.ts, packages/application/test/photos.test.ts, packages/application/test/receiptScreens.test.ts, packages/application/test/receipts.test.ts, packages/application/test/recurring.test.ts, packages/application/test/recurringScreens.test.ts, packages/application/test/refunds.test.ts, packages/application/test/reminders.test.ts, packages/application/test/saveConsistency.test.ts, packages/application/test/settings.test.ts, packages/application/test/sync.test.ts, packages/application/test/tagsEvents.test.ts, packages/application/test/xlsx.test.ts, packages/contracts/test/allocations.test.ts, packages/contracts/test/recurring.test.ts, packages/contracts/test/tagsEvents.test.ts, packages/data-access/browser/benchmark.spec.ts, packages/data-access/test/financedScoped.test.ts, packages/data-access/test/heldOut.test.ts, packages/data-access/test/scopedCommit.test.ts, packages/data-access/test/supabase-account.test.ts, packages/domain/test/allocations.test.ts, packages/domain/test/assets-part2.test.ts, packages/domain/test/assets.test.ts, packages/domain/test/attribution.test.ts, packages/domain/test/cards.test.ts, packages/domain/test/dashboardPreferences.test.ts, packages/domain/test/dayTotals.test.ts, packages/domain/test/debtDashboard.test.ts, packages/domain/test/debtSchedules.test.ts, packages/domain/test/financedAssets.test.ts, packages/domain/test/financedPurchases.test.ts, packages/domain/test/financedReturns.test.ts, packages/domain/test/financialPosition.test.ts, packages/domain/test/goals.test.ts, packages/domain/test/holdings.test.ts, packages/domain/test/incomeReturns.test.ts, packages/domain/test/incomeTransactionReturns.test.ts, packages/domain/test/investmentPerformance.test.ts, packages/domain/test/investments.test.ts, packages/domain/test/merchants.test.ts, packages/domain/test/receipts.test.ts, packages/domain/test/recurrence.test.ts, packages/domain/test/refunds.test.ts, packages/domain/test/reminders.test.ts, packages/domain/test/sync.test.ts, packages/domain/test/tagsEvents.test.ts, packages/domain/test/wallets.test.ts, packages/sync/test/conflicts.supabase.test.ts, packages/sync/test/engine.test.ts, packages/sync/test/sync.supabase.test.ts, packages/sync/test/uploadRefused.test.ts, packages/ui/test/categoryAppearance.test.ts, packages/ui/test/conflicts.test.ts, packages/ui/test/hijri.test.ts, packages/ui/test/historyChips.test.ts, packages/ui/test/icons.test.ts, packages/ui/test/people.test.ts, packages/ui/test/recordAction.test.ts, packages/ui/test/recurring.test.ts, packages/ui/test/reminders.test.ts, packages/ui/test/tree.test.ts |

### Backlog items to features

| Backlog | Features |
|---|---|
| EP-001 | F-16.22 |
| EP-002 | F-01.06, F-16.22 |
| EP-003 | F-01.20 |
| EP-003a | F-16.01, F-16.02 |
| EP-004 | F-16.20, F-17.03, F-17.06, F-17.08, F-17.10, F-17.11, F-19.01, F-19.02, F-19.06, F-19.07, F-19.11 |
| EP-005 | F-16.01, F-16.02, F-16.03, F-16.04, F-16.17 |
| EP-006 | F-01.06, F-01.20 |
| EP-007 | F-01.01, F-02.01, F-02.02, F-16.04 |
| EP-008 | F-16.03, F-16.17, F-16.18, F-17.01, F-17.04 |
| EP-009 | F-01.01, F-01.02, F-01.03, F-01.04, F-01.05, F-01.06 |
| EP-010 | F-01.07, F-01.08, F-01.09, F-01.10, F-01.13, F-05.06, F-16.03 |
| EP-011 | F-01.12, F-17.09 |
| EP-012 | F-01.21, F-02.07, F-15.01, F-15.14, F-15.17, F-17.02 |
| EP-013 | F-02.05, F-02.06, F-02.08, F-15.05, F-15.17 |
| EP-014 | F-02.07, F-15.02, F-15.17 |
| EP-015 | F-02.01, F-02.03, F-02.04, F-02.07, F-03.01, F-03.02, F-03.03, F-03.04, F-03.05 |
| EP-016 | F-06.01, F-06.03, F-08.01, F-08.03, F-08.05, F-08.07, F-08.09 |
| EP-017 | F-07.10, F-12.01, F-12.02, F-12.03, F-12.05, F-12.06, F-12.07 |
| EP-018 | F-04.01, F-04.02, F-04.03, F-04.04, F-04.05, F-04.06, F-04.07, F-04.09, F-04.10, F-19.04 |
| EP-032 | F-04.08, F-04.09 |
| EP-033 | F-04.11, F-17.07 |
| EP-019 | F-04.10, F-12.07, F-16.08, F-16.22 |
| EP-020 | F-16.09 |
| EP-021 | F-04.10, F-16.10, F-19.08 |
| EP-022 | F-16.11, F-19.08 |
| EP-023 | F-16.12 |
| EP-024 | F-16.13, F-16.17, F-16.18, F-17.03, F-17.04, F-17.05, F-17.06, F-17.12, F-19.02, F-19.12 |
| EP-025 | F-16.21, F-17.10, F-19.06 |
| EP-085 | **None** |
| EP-086 | F-16.21 |
| EP-026 | F-16.15, F-16.21 |
| EP-027 | F-16.13, F-16.17 |
| EP-028 | F-16.15 |
| EP-029 | F-16.19 |
| EP-087 | F-06.03 |
| EP-030 | F-01.10, F-01.11 |
| EP-031 | F-15.17, F-16.07 |
| EP-034 | F-01.20, F-16.04, F-16.05 |
| EP-035 | F-01.15 |
| EP-036 | F-01.14, F-06.04, F-06.05 |
| EP-037 | F-16.06 |
| EP-038 | F-07.02, F-08.02, F-08.03, F-08.04, F-08.05, F-08.06, F-08.08 |
| EP-039 | F-10.01, F-10.02, F-10.03, F-10.04, F-10.05, F-11.01, F-11.02 |
| EP-040 | F-06.02, F-06.04, F-06.05, F-06.06, F-06.07 |
| EP-041 | F-05.01, F-05.02, F-05.03, F-05.04, F-05.06 |
| EP-042 | F-07.01, F-07.02, F-07.03, F-07.04, F-07.05, F-07.06, F-07.07, F-07.08, F-07.09, F-07.10 |
| EP-043 | F-01.04, F-09.01, F-09.02, F-09.03, F-09.04, F-09.05, F-09.06 |
| EP-044 | F-15.04 |
| EP-045 | F-11.03, F-11.04, F-11.05, F-14.01, F-14.02, F-14.03, F-14.04, F-14.05 |
| EP-046 | F-13.01, F-13.02, F-13.05, F-13.07 |
| EP-047 | F-13.04, F-13.05, F-13.07 |
| EP-048 | F-12.04, F-12.05 |
| EP-049 | F-01.19, F-01.21, F-01.22, F-05.06, F-15.11, F-15.19 |
| EP-050 | F-15.01, F-15.12, F-15.13, F-15.14, F-19.04, F-19.11 |
| EP-051 | F-01.04, F-05.05, F-15.01, F-15.18 |
| EP-052 | F-11.02, F-15.15, F-19.04 |
| EP-053 | F-15.16, F-19.12 |
| EP-054 | F-15.02 |
| EP-055 | F-15.05 |
| EP-056 | F-15.18 |
| EP-057 | F-08.06, F-15.07 |
| EP-058 | F-06.07, F-15.06 |
| EP-059 | F-07.06, F-15.03 |
| EP-060 | F-09.07, F-15.08 |
| EP-061 | F-10.02, F-10.04, F-10.05, F-15.09 |
| EP-062 | F-11.05, F-14.03, F-14.04, F-15.10 |
| EP-063 | F-01.16, F-01.17, F-01.18, F-01.19, F-02.06 |
| EP-064 | F-01.03, F-05.05 |
| EP-065 | F-03.06 |
| EP-066 | F-16.14 |
| EP-067 | F-16.16 |
| EP-068 | F-13.03, F-13.06, F-13.07 |
| EP-069 | F-17.11, F-19.07, F-19.09 |
| EP-070 | F-19.01, F-19.03, F-19.04, F-19.13 |
| EP-071 | F-19.08 |
| EP-072 | F-17.11, F-19.05 |
| EP-073 | F-19.10 |
| EP-074 | F-19.03, F-19.05, F-19.08 |
| EP-075 | F-19.05 |
| EP-076 | F-01.14 |
| EP-077 | F-01.01 |
| EP-078 | F-01.13 |
| EP-079 | **None** |
| EP-080 | **None** |
| EP-081 | **None** |
| EP-082 | **None** |
| EP-083 | **None** |
| EP-084 | F-16.11 |
| EP-088 | F-17.06, F-19.01, F-19.10, F-19.14 |
| EP-089 | F-19.14 |
| EP-090 | F-19.14 |
| EP-091 | F-19.14 |
| EP-092 | F-19.14 |
| EP-093 | F-19.14 |
| EP-098 | F-19.14 |
| EP-099 | F-19.15 |
| EP-094 | F-12.01, F-12.02 |
| EP-095 | F-02.09 |
| EP-096 | F-18.02 |
| EP-097 | F-17.13 |
| EP-100 | **None** |
| EP-101 | **None** |
| EP-102 | **None** |
| EP-104 | **None** |
| EP-105 | **None** |
| EP-106 | **None** |
| EP-107 | **None** |
| EP-108 | **None** |
| EP-109 | **None** |
| EP-110 | **None** |
| EP-111 | **None** |
| EP-112 | **None** |
| EP-113 | **None** |
| EP-103 | **None** |
| EP-114 | **None** |
| EP-115 | **None** |
| EP-116 | **None** |
| EP-117 | F-07.02 |
| EP-118 | **None** |

### ADRs to features

| ADR | Features |
|---|---|
| ADR-001 | F-01.01, F-01.06, F-01.07, F-01.10, F-01.11, F-01.16, F-09.03, F-09.06, F-14.05, F-17.04 |
| ADR-002 | F-01.01, F-01.02, F-01.05, F-01.07, F-01.08, F-01.13, F-01.20, F-01.21, F-17.05 |
| ADR-003 | F-01.09, F-01.18 |
| ADR-004 | F-01.15, F-08.01, F-08.05, F-08.07, F-08.09 |
| ADR-005 | F-01.07, F-18.02 |
| ADR-006 | F-01.16, F-01.19, F-02.05, F-02.06, F-02.08, F-06.06, F-10.02, F-17.05 |
| ADR-007 | F-01.13, F-01.20, F-04.10, F-16.03, F-16.08, F-16.09, F-16.10, F-16.11, F-19.08 |
| ADR-008 | F-12.07, F-13.07, F-16.01, F-16.02, F-16.08, F-16.09, F-16.12, F-16.15, F-16.18, F-17.01 |
| ADR-009 | F-16.22 |
| ADR-010 | F-16.02, F-16.07, F-16.17, F-16.21 |
| ADR-011 | F-16.20, F-17.01, F-19.07 |
| ADR-012 | F-15.13, F-17.06, F-17.10, F-19.01, F-19.02, F-19.06, F-19.10, F-19.14 |
| ADR-013 | F-16.20, F-17.03, F-17.11, F-19.07 |
| ADR-014 | F-16.22 |
| ADR-015 | F-15.17, F-16.03, F-16.22 |
| ADR-016 | F-04.01, F-04.02, F-04.03, F-04.04, F-04.05, F-04.06, F-04.07, F-04.08, F-04.09, F-04.10 |
| ADR-017 | F-02.01, F-02.02, F-02.03, F-02.04, F-02.05, F-02.07, F-02.08, F-03.01, F-03.03, F-17.09 |
| ADR-018 | F-01.04, F-01.12, F-01.20, F-16.04, F-16.05, F-16.08, F-16.10, F-16.13, F-16.15 |
| ADR-019 | F-01.15, F-07.01, F-07.02, F-07.04, F-07.08, F-08.01, F-09.01 |
| ADR-020 | F-01.14, F-05.02, F-06.02, F-06.04, F-07.04, F-10.01, F-10.03, F-11.01, F-11.03, F-13.04, F-16.10, F-16.11 |
| ADR-021 | F-01.03, F-04.03, F-07.02, F-08.02, F-08.03, F-08.04, F-08.05, F-08.07, F-08.08, F-15.07 |
| ADR-022 | F-12.04, F-12.05, F-15.19 |
| ADR-023 | F-07.01, F-07.02, F-07.03, F-07.07, F-07.08, F-09.01, F-09.03, F-09.04, F-09.05, F-09.06, F-15.03, F-15.04, F-15.08 |
| ADR-024 | F-01.02, F-01.03, F-01.04, F-01.19, F-01.21, F-01.22, F-05.03, F-05.05, F-05.06, F-06.07, F-10.03, F-11.02, F-11.05, F-15.01, F-15.02, F-15.03, F-15.04, F-15.05, F-15.06, F-15.07, F-15.08, F-15.09, F-15.10, F-15.11, F-15.12, F-15.13, F-15.14, F-15.15, F-15.16, F-15.17, F-15.18, F-15.19, F-16.06, F-17.08, F-17.11, F-19.04, F-19.05, F-19.11, F-19.12 |
| ADR-025 | F-01.16, F-01.17, F-01.18, F-01.19, F-01.22, F-02.06, F-15.19, F-16.11 |
| ADR-026 | F-01.03, F-01.04, F-05.03, F-05.05, F-09.06, F-15.18 |
| ADR-027 | F-04.09, F-04.10, F-04.11, F-16.08 |
| ADR-028 | F-01.14, F-06.01, F-06.02, F-06.03, F-06.04, F-06.05, F-06.06, F-06.07, F-10.04 |
| ADR-029 | F-07.01, F-07.03, F-07.05, F-07.06, F-07.09, F-07.10 |
| ADR-030 | F-08.04, F-08.05, F-08.06, F-17.07 |
| ADR-031 | F-09.02, F-09.07 |
| ADR-032 | F-05.01, F-05.02, F-05.03, F-05.04, F-05.06 |
| ADR-033 | F-07.10, F-11.03, F-11.04, F-11.05, F-12.01, F-12.02, F-12.03, F-12.06, F-12.07, F-14.01, F-14.02, F-14.03, F-14.04, F-14.05 |
| ADR-034 | F-13.01, F-13.02, F-13.03, F-13.04, F-13.05, F-13.06, F-13.07 |
| ADR-035 | F-19.01, F-19.03, F-19.04, F-19.05, F-19.06, F-19.08, F-19.09, F-19.10, F-19.11, F-19.13, F-19.14 |
| ADR-036 | **None** |
| ADR-037 | **None** |
| ADR-038 | F-01.11 |
| ADR-039 | F-16.11 |
| ADR-040 | F-19.14 |
| ADR-041 | F-02.09 |
| ADR-042 | F-12.01, F-12.02, F-12.07 |
| ADR-043 | F-04.11 |
| ADR-044 | F-16.16 |
| ADR-045 | F-10.01, F-10.02, F-10.03, F-10.04, F-10.05, F-11.01, F-11.02 |
| ADR-046 | **None** |
| ADR-047 | **None** |
| ADR-048 | **None** |
| ADR-049 | **None** |
| ADR-050 | **None** |
| ADR-051 | **None** |
| ADR-052 | F-12.03, F-12.05, F-12.06 |
| ADR-053 | F-11.03, F-11.04, F-11.05, F-14.01, F-14.02, F-14.03, F-14.04, F-14.05 |
| ADR-054 | F-07.02 |

### Screens to features

| Screen | Features |
|---|---|
| S01 | F-16.17, F-17.01, F-17.04 |
| S02 | F-01.19, F-01.21, F-02.07, F-05.05, F-13.06, F-15.01, F-15.13, F-15.14, F-15.16, F-15.17, F-15.18, F-15.19, F-17.02, F-19.05, F-19.09, F-19.12 |
| S03 | F-01.12, F-01.16, F-01.17, F-11.02, F-11.05, F-15.14, F-15.15 |
| S04 | F-01.07, F-01.08, F-01.09, F-01.10, F-01.13, F-01.14, F-02.01, F-03.02, F-03.03, F-04.09, F-05.02, F-05.06, F-06.03, F-07.04, F-10.03, F-11.01, F-11.03, F-12.01, F-12.04, F-13.01, F-13.03, F-13.04, F-13.05, F-17.13, F-19.05, F-19.09 |
| S05 | F-01.07, F-01.09, F-01.10, F-01.13, F-01.14, F-01.16, F-01.17, F-01.18, F-04.09, F-08.08, F-12.05 |
| S06 | F-01.01, F-01.02, F-01.03, F-01.11, F-01.21, F-05.05 |
| S07 | F-01.01, F-01.02, F-01.03, F-01.04, F-01.05, F-01.12, F-01.14, F-01.15, F-01.16, F-01.17, F-05.01, F-05.02, F-05.03, F-05.04 |
| S08 | F-01.19, F-02.05, F-02.06, F-02.08, F-15.05, F-15.17, F-15.19 |
| S09 | F-02.05, F-02.08, F-06.06 |
| S10 | F-01.19, F-02.07, F-12.04, F-13.06, F-15.02, F-15.15, F-15.17, F-15.19, F-19.09 |
| S11 | F-02.01, F-02.03, F-02.04, F-19.09 |
| S12 | F-03.03, F-03.04, F-03.05, F-03.06, F-04.09 |
| S13 | F-03.01, F-03.04, F-19.09 |
| S14 | F-06.01, F-06.02, F-06.03 |
| S15 | F-04.11, F-08.01, F-08.02, F-08.03, F-08.04, F-08.05, F-08.06, F-08.07, F-08.08, F-08.09 |
| S16 | F-01.11, F-04.11, F-13.07, F-16.13, F-16.14, F-16.15, F-16.16, F-16.17, F-16.18, F-16.19, F-17.03, F-17.04, F-17.05, F-17.12, F-19.02, F-19.12 |
| S17 | F-16.08, F-16.09 |
| S18 | F-07.10, F-12.01, F-12.02, F-12.03, F-12.06, F-12.07, F-13.01, F-13.02 |
| S19 | F-06.03, F-11.02, F-15.15, F-17.09 |
| S20 | F-04.01, F-04.02, F-04.03, F-04.04, F-04.05, F-04.06, F-04.07, F-04.08, F-04.09, F-04.11 |
| S21 | F-08.02, F-08.03, F-08.04, F-08.06, F-15.07 |
| S22 | F-06.02, F-06.06, F-06.07, F-15.06 |
| S23 | F-07.01, F-07.02, F-07.03, F-07.04, F-07.05, F-07.06, F-07.07, F-07.08, F-07.09, F-07.10, F-15.03 |
| S24 | F-09.01, F-09.02, F-09.03, F-09.04, F-09.05, F-09.06, F-09.07, F-15.08 |
| S25 | F-10.01, F-10.02, F-10.03, F-10.04, F-10.05, F-15.09 |
| S26 | F-11.03, F-11.04, F-11.05, F-14.01, F-14.02, F-14.03, F-14.04, F-14.05, F-15.10 |
| S27 | F-07.03, F-07.07, F-09.04, F-09.06, F-15.04 |

### Acceptance tests to features

| Test | Features |
|---|---|
| AT-01 | F-01.07, F-16.21 |
| AT-02 | F-01.09 |
| AT-03 | F-04.10, F-16.11 |
| AT-04 | F-16.09 |
| AT-05 | F-02.05, F-15.05 |
| AT-06 | F-01.08 |
| AT-07 | F-01.10, F-01.11 |
| AT-08 | F-08.01, F-08.05 |
| AT-09 | F-16.13, F-16.20, F-17.03 |
| AT-10 | F-16.03, F-16.09, F-16.18, F-16.21 |

### Stored data models to features

| Model | Features |
|---|---|
| appLock.ts | **None** |
| asset.ts | **None** |
| attachment.ts | **None** |
| budget.ts | F-02.05 |
| category.ts | F-02.01 |
| cloudLink.ts | **None** |
| dashboardPreferences.ts | **None** |
| debt.ts | **None** |
| debtSchedule.ts | **None** |
| event.ts | **None** |
| exchangeRate.ts | F-01.11 |
| goal.ts | **None** |
| holding.ts | **None** |
| household.ts | **None** |
| ledgerEntry.ts | F-01.05, F-01.20 |
| memberBudget.ts | **None** |
| merchant.ts | **None** |
| movement.ts | F-01.15 |
| occurrence.ts (Date fields shared by transactions, transfers and movements) | **None** |
| paymentCard.ts | **None** |
| person.ts | F-06.01 |
| product.ts | **None** |
| profile.ts | F-17.01 |
| profileSettings.ts | **None** |
| receipt.ts | **None** |
| recordLink.ts | F-01.14 |
| recordRevision.ts | F-01.14 |
| recurring.ts | **None** |
| refund.ts | **None** |
| reminder.ts | **None** |
| tag.ts | **None** |
| template.ts | F-03.01 |
| transaction.ts | F-01.07 |
| transactionGroup.ts | **None** |
| transfer.ts | F-01.09 |
| wallet.ts | F-01.01, F-01.02, F-01.04 |
| walletDetails.ts | **None** |

### Test files to features

| Test file | Features |
|---|---|
| `apps/admin/test/admin.spec.ts` | F-16.12 |
| `apps/mobile/e2e/app-lock.yaml` | F-16.19 |
| `apps/mobile/e2e/asset-dashboard.yaml` | **None** |
| `apps/mobile/e2e/assets-ar.yaml` | **None** |
| `apps/mobile/e2e/assets-part2.yaml` | **None** |
| `apps/mobile/e2e/assets.yaml` | **None** |
| `apps/mobile/e2e/b1-text200.yaml` | **None** |
| `apps/mobile/e2e/b2-text200.yaml` | **None** |
| `apps/mobile/e2e/backup-restore.yaml` | **None** |
| `apps/mobile/e2e/batch10.yaml` | **None** |
| `apps/mobile/e2e/batch11-cards.yaml` | **None** |
| `apps/mobile/e2e/batch11-family-ar.yaml` | **None** |
| `apps/mobile/e2e/batch11-family.yaml` | **None** |
| `apps/mobile/e2e/budget-breakdown-ar.yaml` | **None** |
| `apps/mobile/e2e/budget-breakdown.yaml` | **None** |
| `apps/mobile/e2e/budgets-at05.yaml` | F-02.05 |
| `apps/mobile/e2e/categories-templates.yaml` | F-02.03 |
| `apps/mobile/e2e/category-move-ar.yaml` | **None** |
| `apps/mobile/e2e/category-move.yaml` | **None** |
| `apps/mobile/e2e/category-search-ar.yaml` | **None** |
| `apps/mobile/e2e/category-search.yaml` | **None** |
| `apps/mobile/e2e/category-tree-ar.yaml` | **None** |
| `apps/mobile/e2e/category-tree.yaml` | **None** |
| `apps/mobile/e2e/cloud-disabled-at10.yaml` | F-16.09 |
| `apps/mobile/e2e/cloud-signin.yaml` | F-16.09 |
| `apps/mobile/e2e/cloud-sync.yaml` | **None** |
| `apps/mobile/e2e/conflict-review.yaml` | **None** |
| `apps/mobile/e2e/contacts-import.yaml` | **None** |
| `apps/mobile/e2e/dashboard.yaml` | F-15.01, F-15.17 |
| `apps/mobile/e2e/debts-at08.yaml` | F-08.01 |
| `apps/mobile/e2e/design-review-094.yaml` | **None** |
| `apps/mobile/e2e/design-review-2a.yaml` | **None** |
| `apps/mobile/e2e/design-review-2b.yaml` | **None** |
| `apps/mobile/e2e/design-review-2c.yaml` | **None** |
| `apps/mobile/e2e/design-review-2d.yaml` | **None** |
| `apps/mobile/e2e/design-review-2e.yaml` | **None** |
| `apps/mobile/e2e/design-review-b1.yaml` | **None** |
| `apps/mobile/e2e/design-review-b2.yaml` | **None** |
| `apps/mobile/e2e/design-review.yaml` | **None** |
| `apps/mobile/e2e/ep057-debt-dashboard.yaml` | **None** |
| `apps/mobile/e2e/ep094-text200.yaml` | **None** |
| `apps/mobile/e2e/ep113-charge-return.yaml` | **None** |
| `apps/mobile/e2e/ep116-income-return.yaml` | **None** |
| `apps/mobile/e2e/event-price-overview.yaml` | **None** |
| `apps/mobile/e2e/events-ar.yaml` | **None** |
| `apps/mobile/e2e/events.yaml` | **None** |
| `apps/mobile/e2e/export-excel-ar.yaml` | **None** |
| `apps/mobile/e2e/export-excel.yaml` | **None** |
| `apps/mobile/e2e/export-import.yaml` | **None** |
| `apps/mobile/e2e/financed-asset.yaml` | **None** |
| `apps/mobile/e2e/font-scale-200.yaml` | F-17.10 |
| `apps/mobile/e2e/goals-ar.yaml` | **None** |
| `apps/mobile/e2e/goals.yaml` | **None** |
| `apps/mobile/e2e/hijri-ar.yaml` | **None** |
| `apps/mobile/e2e/hijri.yaml` | **None** |
| `apps/mobile/e2e/history.yaml` | F-01.12 |
| `apps/mobile/e2e/home-b8-ar.yaml` | **None** |
| `apps/mobile/e2e/home-b8.yaml` | **None** |
| `apps/mobile/e2e/home-text200.yaml` | **None** |
| `apps/mobile/e2e/indicators-ar.yaml` | F-15.01 |
| `apps/mobile/e2e/indicators.yaml` | F-15.01 |
| `apps/mobile/e2e/installments-ar.yaml` | **None** |
| `apps/mobile/e2e/installments-more.yaml` | **None** |
| `apps/mobile/e2e/installments-text130.yaml` | **None** |
| `apps/mobile/e2e/installments.yaml` | **None** |
| `apps/mobile/e2e/investments.yaml` | **None** |
| `apps/mobile/e2e/layout-long-amounts.yaml` | F-19.09 |
| `apps/mobile/e2e/merchants-ar.yaml` | **None** |
| `apps/mobile/e2e/merchants.yaml` | **None** |
| `apps/mobile/e2e/onboarding-arabic.yaml` | F-16.20 |
| `apps/mobile/e2e/onboarding-offline.yaml` | F-16.03 |
| `apps/mobile/e2e/pay-card.yaml` | **None** |
| `apps/mobile/e2e/photos.yaml` | **None** |
| `apps/mobile/e2e/preferred-dashboard.yaml` | **None** |
| `apps/mobile/e2e/quick-add-ar.yaml` | **None** |
| `apps/mobile/e2e/quick-add.yaml` | **None** |
| `apps/mobile/e2e/receipts.yaml` | **None** |
| `apps/mobile/e2e/recurring-ar.yaml` | **None** |
| `apps/mobile/e2e/recurring.yaml` | **None** |
| `apps/mobile/e2e/refunds-ar.yaml` | **None** |
| `apps/mobile/e2e/refunds.yaml` | **None** |
| `apps/mobile/e2e/reminders-ar.yaml` | **None** |
| `apps/mobile/e2e/reminders-fire.yaml` | **None** |
| `apps/mobile/e2e/reminders.yaml` | **None** |
| `apps/mobile/e2e/restore-repeat.yaml` | **None** |
| `apps/mobile/e2e/s04-arabic.yaml` | **None** |
| `apps/mobile/e2e/s04-keyboard.yaml` | **None** |
| `apps/mobile/e2e/s04-text200.yaml` | **None** |
| `apps/mobile/e2e/settings.yaml` | **None** |
| `apps/mobile/e2e/split-ar.yaml` | **None** |
| `apps/mobile/e2e/split.yaml` | **None** |
| `apps/mobile/e2e/statistics.yaml` | F-15.02 |
| `apps/mobile/e2e/tags.yaml` | **None** |
| `apps/mobile/e2e/transaction-date-audit-ar.yaml` | **None** |
| `apps/mobile/e2e/transaction-date-audit.yaml` | **None** |
| `apps/mobile/e2e/transactions-archived-wallet.yaml` | **None** |
| `apps/mobile/e2e/transactions-at01.yaml` | F-01.07 |
| `apps/mobile/e2e/transactions-at02.yaml` | F-01.09 |
| `apps/mobile/e2e/transactions-at06.yaml` | F-01.08 |
| `apps/mobile/e2e/transactions-chaos.yaml` | F-01.13 |
| `apps/mobile/e2e/transactions-metadata.yaml` | F-01.14 |
| `apps/mobile/e2e/transactions-text200.yaml` | **None** |
| `apps/mobile/e2e/wallet-history-and-currency.yaml` | **None** |
| `apps/mobile/e2e/wallets-credit-ar.yaml` | **None** |
| `apps/mobile/e2e/wallets-credit.yaml` | **None** |
| `apps/mobile/e2e/wallets.yaml` | F-01.01 |
| `apps/mobile/test/amountText.test.tsx` | F-01.06 |
| `apps/mobile/test/appLock.test.tsx` | F-16.19 |
| `apps/mobile/test/assetDashboard.test.tsx` | **None** |
| `apps/mobile/test/assets.test.tsx` | **None** |
| `apps/mobile/test/benchmarkRoute.test.tsx` | **None** |
| `apps/mobile/test/bottomBar.test.tsx` | F-17.08 |
| `apps/mobile/test/budgets.test.tsx` | F-02.05 |
| `apps/mobile/test/categories.test.tsx` | F-02.03 |
| `apps/mobile/test/conflicts.test.tsx` | **None** |
| `apps/mobile/test/contactImport.test.tsx` | **None** |
| `apps/mobile/test/designGalleryRoute.test.tsx` | **None** |
| `apps/mobile/test/direction.test.tsx` | F-16.20 |
| `apps/mobile/test/eventPriceOverview.test.tsx` | **None** |
| `apps/mobile/test/events.test.tsx` | **None** |
| `apps/mobile/test/goals.test.tsx` | **None** |
| `apps/mobile/test/history.test.tsx` | F-01.12 |
| `apps/mobile/test/installmentAsset.test.tsx` | **None** |
| `apps/mobile/test/investments.test.tsx` | **None** |
| `apps/mobile/test/languageSwitch.test.tsx` | F-17.03 |
| `apps/mobile/test/merchants.test.tsx` | **None** |
| `apps/mobile/test/motion.test.tsx` | **None** |
| `apps/mobile/test/netWorth.test.tsx` | **None** |
| `apps/mobile/test/newRecordForms.test.tsx` | **None** |
| `apps/mobile/test/newerVersion.test.tsx` | **None** |
| `apps/mobile/test/onboarding.test.tsx` | F-17.01 |
| `apps/mobile/test/photos.test.tsx` | **None** |
| `apps/mobile/test/quickAdd.test.tsx` | **None** |
| `apps/mobile/test/receipts.test.tsx` | **None** |
| `apps/mobile/test/recurring.test.tsx` | **None** |
| `apps/mobile/test/refunds.test.tsx` | **None** |
| `apps/mobile/test/reminders.test.tsx` | **None** |
| `apps/mobile/test/replacing.test.tsx` | **None** |
| `apps/mobile/test/screenKeyboard.test.tsx` | **None** |
| `apps/mobile/test/screens.test.tsx` | F-17.08 |
| `apps/mobile/test/selectors.test.tsx` | **None** |
| `apps/mobile/test/settings.test.tsx` | **None** |
| `apps/mobile/test/statistics.test.tsx` | F-15.02 |
| `apps/mobile/test/sync.test.tsx` | **None** |
| `apps/mobile/test/templates.test.tsx` | F-03.04 |
| `apps/mobile/test/transactions.test.tsx` | F-01.07 |
| `apps/mobile/test/unsavedLinks.test.tsx` | **None** |
| `apps/mobile/test/uxStates.test.tsx` | **None** |
| `apps/mobile/test/wallets.test.tsx` | F-01.01 |
| `apps/web/test/a11y.spec.ts` | F-17.10 |
| `apps/web/test/add-layout.spec.ts` | **None** |
| `apps/web/test/app-lock.spec.ts` | F-16.19 |
| `apps/web/test/asset-dashboard-shots.spec.ts` | **None** |
| `apps/web/test/asset-dashboard.spec.ts` | **None** |
| `apps/web/test/assets-part2-shots.spec.ts` | **None** |
| `apps/web/test/assets-part2.spec.ts` | **None** |
| `apps/web/test/assets-shots.spec.ts` | **None** |
| `apps/web/test/assets.spec.ts` | **None** |
| `apps/web/test/backup.spec.ts` | **None** |
| `apps/web/test/batch1-layout.spec.ts` | **None** |
| `apps/web/test/batch10-shots.spec.ts` | **None** |
| `apps/web/test/batch10.spec.ts` | **None** |
| `apps/web/test/batch11-shots.spec.ts` | **None** |
| `apps/web/test/batch11.spec.ts` | **None** |
| `apps/web/test/batch15-shots.spec.ts` | **None** |
| `apps/web/test/budgets.spec.ts` | F-02.05 |
| `apps/web/test/categories.spec.ts` | F-02.01, F-02.03, F-17.10 |
| `apps/web/test/chargeReturns.spec.ts` | **None** |
| `apps/web/test/dashboard-filters.spec.ts` | **None** |
| `apps/web/test/dashboard.spec.ts` | F-15.01, F-17.02 |
| `apps/web/test/data.spec.ts` | **None** |
| `apps/web/test/debtDashboard.spec.ts` | **None** |
| `apps/web/test/debts.spec.ts` | F-08.01 |
| `apps/web/test/design-components.spec.ts` | **None** |
| `apps/web/test/design-review.spec.ts` | **None** |
| `apps/web/test/event-price-dashboards.spec.ts` | **None** |
| `apps/web/test/events.spec.ts` | **None** |
| `apps/web/test/financed-assets.spec.ts` | **None** |
| `apps/web/test/goals.spec.ts` | **None** |
| `apps/web/test/hijri.spec.ts` | **None** |
| `apps/web/test/history.spec.ts` | F-01.12, F-17.09 |
| `apps/web/test/home-batch8.spec.ts` | **None** |
| `apps/web/test/home-layout.spec.ts` | **None** |
| `apps/web/test/incomeReturns.spec.ts` | **None** |
| `apps/web/test/indicators.spec.ts` | F-05.05, F-15.01, F-15.15, F-15.18, F-15.19 |
| `apps/web/test/installments.spec.ts` | **None** |
| `apps/web/test/investments-shots.spec.ts` | **None** |
| `apps/web/test/investments.spec.ts` | **None** |
| `apps/web/test/layout.spec.ts` | F-19.09 |
| `apps/web/test/merchants-shots.spec.ts` | **None** |
| `apps/web/test/merchants.spec.ts` | **None** |
| `apps/web/test/motion.spec.ts` | **None** |
| `apps/web/test/new-record-forms.spec.ts` | **None** |
| `apps/web/test/offline-navigation-b2.spec.ts` | **None** |
| `apps/web/test/offline-navigation-c.spec.ts` | **None** |
| `apps/web/test/offline-navigation-debts.spec.ts` | **None** |
| `apps/web/test/offline-navigation.spec.ts` | **None** |
| `apps/web/test/onboarding.spec.ts` | F-16.03, F-17.01 |
| `apps/web/test/pay-card.spec.ts` | **None** |
| `apps/web/test/photos.spec.ts` | **None** |
| `apps/web/test/preferred-dashboard.spec.ts` | **None** |
| `apps/web/test/pwa.spec.ts` | **None** |
| `apps/web/test/receipts-shots.spec.ts` | **None** |
| `apps/web/test/receipts.spec.ts` | **None** |
| `apps/web/test/record-identity-assets.spec.ts` | **None** |
| `apps/web/test/record-identity-b2.spec.ts` | **None** |
| `apps/web/test/record-identity-c.spec.ts` | **None** |
| `apps/web/test/record-identity-debts.spec.ts` | **None** |
| `apps/web/test/record-identity.spec.ts` | **None** |
| `apps/web/test/recurring.spec.ts` | **None** |
| `apps/web/test/refunds.spec.ts` | **None** |
| `apps/web/test/reminders.spec.ts` | **None** |
| `apps/web/test/save-consistency.spec.ts` | **None** |
| `apps/web/test/settings.spec.ts` | **None** |
| `apps/web/test/shell.spec.ts` | F-17.08, F-17.11, F-19.02 |
| `apps/web/test/split-shots.spec.ts` | **None** |
| `apps/web/test/split.spec.ts` | **None** |
| `apps/web/test/statistics.spec.ts` | F-15.02 |
| `apps/web/test/sync.spec.ts` | F-16.09 |
| `apps/web/test/tags.spec.ts` | **None** |
| `apps/web/test/templates.spec.ts` | F-03.02, F-03.03, F-17.10 |
| `apps/web/test/transactions-layout.spec.ts` | **None** |
| `apps/web/test/transactions.spec.ts` | F-01.10, F-01.13 |
| `apps/web/test/ux-states.spec.ts` | **None** |
| `apps/web/test/wallets.spec.ts` | F-01.01 |
| `packages/application/test/account.test.ts` | **None** |
| `packages/application/test/adr048.test.ts` | **None** |
| `packages/application/test/adr048Import.test.ts` | **None** |
| `packages/application/test/allocations.test.ts` | **None** |
| `packages/application/test/analytics.test.ts` | F-15.11 |
| `packages/application/test/appLock.test.ts` | F-16.19 |
| `packages/application/test/archivedWallets.test.ts` | F-01.14 |
| `packages/application/test/assetDashboard.test.ts` | **None** |
| `packages/application/test/assets-part2.test.ts` | **None** |
| `packages/application/test/assets.test.ts` | **None** |
| `packages/application/test/backup.test.ts` | **None** |
| `packages/application/test/benchmark.test.ts` | **None** |
| `packages/application/test/budgets.test.ts` | F-02.05 |
| `packages/application/test/categories.test.ts` | F-02.02, F-02.04 |
| `packages/application/test/categoryPicker.test.ts` | **None** |
| `packages/application/test/categoryReorganize.test.ts` | **None** |
| `packages/application/test/chargeReturns.test.ts` | **None** |
| `packages/application/test/compatibility.test.ts` | F-16.05 |
| `packages/application/test/contactImport.test.ts` | **None** |
| `packages/application/test/dashboard.test.ts` | F-01.21 |
| `packages/application/test/dashboardFilters.test.ts` | **None** |
| `packages/application/test/dataExchange.test.ts` | **None** |
| `packages/application/test/dayTotals.test.ts` | **None** |
| `packages/application/test/debtDashboard.test.ts` | **None** |
| `packages/application/test/debtSchedules.test.ts` | **None** |
| `packages/application/test/debts.test.ts` | F-08.01 |
| `packages/application/test/eventsPriceDashboards.test.ts` | **None** |
| `packages/application/test/family.test.ts` | **None** |
| `packages/application/test/financedAssets.test.ts` | **None** |
| `packages/application/test/financedPurchases.test.ts` | **None** |
| `packages/application/test/goals.test.ts` | **None** |
| `packages/application/test/history.test.ts` | F-01.12 |
| `packages/application/test/holdings.test.ts` | **None** |
| `packages/application/test/homeBatch8.test.ts` | **None** |
| `packages/application/test/incomeTransactionReturns.test.ts` | **None** |
| `packages/application/test/installmentForms.test.ts` | **None** |
| `packages/application/test/investmentDashboard.test.ts` | **None** |
| `packages/application/test/investmentScreens.test.ts` | **None** |
| `packages/application/test/merchants.test.ts` | **None** |
| `packages/application/test/metadataEdits.test.ts` | F-01.14 |
| `packages/application/test/movements.test.ts` | F-01.15 |
| `packages/application/test/netWorth.test.ts` | **None** |
| `packages/application/test/onboarding.test.ts` | F-17.01 |
| `packages/application/test/payCard.test.ts` | **None** |
| `packages/application/test/photos.test.ts` | **None** |
| `packages/application/test/rates.test.ts` | F-01.11 |
| `packages/application/test/receiptScreens.test.ts` | **None** |
| `packages/application/test/receipts.test.ts` | **None** |
| `packages/application/test/recurring.test.ts` | **None** |
| `packages/application/test/recurringScreens.test.ts` | **None** |
| `packages/application/test/refunds.test.ts` | **None** |
| `packages/application/test/reminders.test.ts` | **None** |
| `packages/application/test/saveConsistency.test.ts` | **None** |
| `packages/application/test/settings.test.ts` | **None** |
| `packages/application/test/statistics.test.ts` | F-15.02 |
| `packages/application/test/sync.test.ts` | **None** |
| `packages/application/test/tagsEvents.test.ts` | **None** |
| `packages/application/test/templates.test.ts` | F-03.01, F-03.02, F-03.03, F-03.04, F-03.05 |
| `packages/application/test/transactions.test.ts` | F-01.07, F-01.08 |
| `packages/application/test/walletHistoryAndCurrency.test.ts` | F-01.01, F-01.13 |
| `packages/application/test/wallets.test.ts` | F-01.01, F-01.05 |
| `packages/application/test/widgets.test.ts` | F-15.12, F-15.18 |
| `packages/application/test/xlsx.test.ts` | **None** |
| `packages/config/test/boundaries.test.ts` | F-16.22 |
| `packages/config/test/index.test.ts` | F-16.22 |
| `packages/contracts/test/allocations.test.ts` | **None** |
| `packages/contracts/test/compatibility.test.ts` | F-16.05 |
| `packages/contracts/test/contracts.test.ts` | F-01.20 |
| `packages/contracts/test/history.test.ts` | F-17.09 |
| `packages/contracts/test/recurring.test.ts` | **None** |
| `packages/contracts/test/tagsEvents.test.ts` | **None** |
| `packages/data-access/browser/benchmark.spec.ts` | **None** |
| `packages/data-access/browser/conformance.spec.ts` | F-16.02 |
| `packages/data-access/test/core.test.ts` | F-16.03 |
| `packages/data-access/test/financedScoped.test.ts` | **None** |
| `packages/data-access/test/heldOut.test.ts` | **None** |
| `packages/data-access/test/scopedCommit.test.ts` | **None** |
| `packages/data-access/test/sqlite.test.ts` | F-01.20, F-16.01, F-16.04 |
| `packages/data-access/test/supabase-account.test.ts` | **None** |
| `packages/data-access/test/supabase-rls.test.ts` | F-16.08 |
| `packages/domain/test/allocations.test.ts` | **None** |
| `packages/domain/test/analytics.test.ts` | F-01.22, F-15.11 |
| `packages/domain/test/annotate.test.ts` | F-01.14 |
| `packages/domain/test/assets-part2.test.ts` | **None** |
| `packages/domain/test/assets.test.ts` | **None** |
| `packages/domain/test/attribution.test.ts` | **None** |
| `packages/domain/test/budgets.test.ts` | F-02.05, F-02.06, F-02.08 |
| `packages/domain/test/cards.test.ts` | **None** |
| `packages/domain/test/categories.test.ts` | F-02.01, F-02.04, F-02.07 |
| `packages/domain/test/compatibility.test.ts` | F-16.05 |
| `packages/domain/test/dashboard.test.ts` | F-01.21, F-15.01 |
| `packages/domain/test/dashboardPreferences.test.ts` | **None** |
| `packages/domain/test/dayTotals.test.ts` | **None** |
| `packages/domain/test/debtDashboard.test.ts` | **None** |
| `packages/domain/test/debtSchedules.test.ts` | **None** |
| `packages/domain/test/debts.test.ts` | F-08.01 |
| `packages/domain/test/financedAssets.test.ts` | **None** |
| `packages/domain/test/financedPurchases.test.ts` | **None** |
| `packages/domain/test/financedReturns.test.ts` | **None** |
| `packages/domain/test/financialPosition.test.ts` | **None** |
| `packages/domain/test/fx.test.ts` | F-01.11 |
| `packages/domain/test/goals.test.ts` | **None** |
| `packages/domain/test/history.test.ts` | F-01.09, F-01.12, F-17.09 |
| `packages/domain/test/holdings.test.ts` | **None** |
| `packages/domain/test/incomeReturns.test.ts` | **None** |
| `packages/domain/test/incomeTransactionReturns.test.ts` | **None** |
| `packages/domain/test/investmentPerformance.test.ts` | **None** |
| `packages/domain/test/investments.test.ts` | **None** |
| `packages/domain/test/ledger.test.ts` | F-01.08, F-01.10 |
| `packages/domain/test/ledgerInvariants.test.ts` | F-01.20 |
| `packages/domain/test/merchants.test.ts` | **None** |
| `packages/domain/test/money.test.ts` | F-01.06 |
| `packages/domain/test/movements.test.ts` | F-01.15 |
| `packages/domain/test/rate.test.ts` | F-01.10 |
| `packages/domain/test/receipts.test.ts` | **None** |
| `packages/domain/test/recordLinks.test.ts` | F-01.14 |
| `packages/domain/test/recurrence.test.ts` | **None** |
| `packages/domain/test/refunds.test.ts` | **None** |
| `packages/domain/test/reminders.test.ts` | **None** |
| `packages/domain/test/statistics.test.ts` | F-02.07, F-15.02 |
| `packages/domain/test/sync.test.ts` | **None** |
| `packages/domain/test/tagsEvents.test.ts` | **None** |
| `packages/domain/test/time.test.ts` | F-01.07 |
| `packages/domain/test/uuidV5.test.ts` | F-01.14 |
| `packages/domain/test/wallets.test.ts` | **None** |
| `packages/sync/test/accountRefused.test.ts` | F-16.12 |
| `packages/sync/test/admin.supabase.test.ts` | F-16.12 |
| `packages/sync/test/conflicts.supabase.test.ts` | **None** |
| `packages/sync/test/engine.test.ts` | **None** |
| `packages/sync/test/pushHandler.test.ts` | F-16.10 |
| `packages/sync/test/sync.supabase.test.ts` | **None** |
| `packages/sync/test/uploadRefused.test.ts` | **None** |
| `packages/ui/test/amount.test.ts` | F-01.06, F-19.04 |
| `packages/ui/test/categoryAppearance.test.ts` | **None** |
| `packages/ui/test/conflicts.test.ts` | **None** |
| `packages/ui/test/currencies.test.ts` | F-01.06 |
| `packages/ui/test/hijri.test.ts` | **None** |
| `packages/ui/test/historyChips.test.ts` | **None** |
| `packages/ui/test/icons.test.ts` | **None** |
| `packages/ui/test/locale.test.ts` | F-16.20 |
| `packages/ui/test/messages.test.ts` | F-16.20 |
| `packages/ui/test/navigation.test.ts` | F-17.08 |
| `packages/ui/test/people.test.ts` | **None** |
| `packages/ui/test/recordAction.test.ts` | **None** |
| `packages/ui/test/recurring.test.ts` | **None** |
| `packages/ui/test/reminders.test.ts` | **None** |
| `packages/ui/test/tokens.test.ts` | F-17.06, F-19.01, F-19.06 |
| `packages/ui/test/tree.test.ts` | **None** |
| `spikes/portable-core/browser/probes.spec.ts` | F-16.22 |
| `spikes/portable-core/test/probes.test.ts` | F-16.22 |
| `spikes/rtl-amounts/browser/rtl.spec.ts` | F-16.20 |
| `spikes/web-storage/browser/storage.spec.ts` | F-16.02 |

<!-- /generated:traceability -->
