# Expense Planner - implementation backlog (v1.1, 2026-10-25)

Statuses: Not started / In progress / Blocked / In review / Done. Releases: R1 first release, R2 follow-up. Dependencies are hard gates. ADR-001 to ADR-028, ADR-035 to ADR-038 and ADR-040 are accepted and ADR-029 to ADR-034 and ADR-039 are proposed; see DECISIONS.md. The R1 order is in docs/product/EXPENSE-PLANNER-MASTER-FEATURE-CATALOG.md.


## Foundation

- [x] **EP-001** (P0, R1) Initialize pnpm/Turborepo TypeScript workspace. Dependencies: none. **Done when:** Monorepo installs, lint/typecheck/test commands run in CI. **Status:** Done (CI passed on GitHub, run 41496490179).
- [x] **EP-002** (P0, R1) Set up shared domain and Zod contracts. Dependencies: EP-001. **Done when:** Pure domain package compiles independently of UI and cloud SDKs. **Status:** Done (PR #3 merged 2026-11-02).
- [x] **EP-003** (P0, R1) Define ADRs and resolve financial policy blockers. Dependencies: EP-001. **Done when:** ADR-001 to ADR-008 accepted and filed in docs/adr; decision log covers balances, debt, FX, sync conflicts and privacy. **Status:** Done (ADR-001 to ADR-008 accepted 2026-10-25; see DECISIONS.md).
- [x] **EP-003a** (P0, R1) Technical spikes: SQLite encryption, IndexedDB persistence/eviction in browser matrix, domain package in Hermes/Node/browser/Deno, Arabic numeral and RTL amount rendering. Dependencies: EP-001. **Done when:** Written go/no-go per item; failures reopen ADR-008 or the web launch decision. **Status:** Done (PR #2 merged 2026-11-02; report docs/spikes/EP-003a.md; iOS not tested).

## Design

- [x] **EP-004** (P0, R1) Implement design tokens, navigation and bilingual RTL/LTR. Dependencies: EP-001. **Done when:** Arabic and English layouts work on mobile and web. **Status:** Done (PR #7 merged 2026-11-03).

## Storage

- [x] **EP-005** (P0, R1) Implement local SQLite mobile and IndexedDB web adapters. Dependencies: EP-002,EP-003,EP-003a. **Done when:** CRUD works offline on mobile and web; web adapter requests persistent storage and shows export reminders. **Status:** Done (PR #5 merged 2026-11-02; reminder banner ships with the web screens per DECISIONS.md).

## Finance

- [x] **EP-006** (P0, R1) Implement currency-safe ledger and wallet posting engine. Dependencies: EP-002,EP-003. **Done when:** Unit tests verify income, expense, transfers, reversals and idempotency. **Status:** Done (PR #4 merged 2026-11-02).
- [x] **EP-007** (P0, R1) Create wallet and category repositories with migrations including localized AR/EN default category seed. Dependencies: EP-005,EP-006. **Done when:** Wallet/category CRUD persists and migrations preserve data. **Status:** Done (PR #6 merged 2026-11-02).

## Screens

- [x] **EP-008** (P0, R1) S01 onboarding and local profile. Dependencies: EP-004,EP-005. **Done when:** Local-only onboarding requires no network or login. **Status:** Done (PR #8 merged 2026-11-03).
- [x] **EP-009** (P0, R1) S06-S07 wallet list and wallet detail with balance adjustment and opening-balance change flow. Dependencies: EP-004,EP-007. **Done when:** Balances reconcile to posted ledger entries. **Status:** Done (PR #9 merged 2026-11-04).
- [x] **EP-010** (P0, R1) S04-S05 transaction editor and details. Dependencies: EP-006,EP-009. **Done when:** AT-01 and AT-02 pass offline. **Status:** Done (PR #10 merged 2026-11-04; iOS not tested; opening the web app offline needs EP-031).
- [x] **EP-011** (P0, R1) S03 transaction history, search and filters S19. Dependencies: EP-010. **Done when:** Pagination, date filters and empty states verified. **Status:** Done (PR #12 merged 2026-11-04; iOS not tested).
- [x] **EP-012** (P0, R1) S02 home dashboard and balance overview. Dependencies: EP-010. **Done when:** Aggregates reconcile with ledger for chosen time range. **Status:** Done (PR #14 merged 2026-11-04; iOS not tested).

## Budgets

- [x] **EP-013** (P0, R1) S08-S09 budgets and category spending. Dependencies: EP-010,EP-003. **Done when:** AT-05 passes and budget periods follow approved policy. **Status:** Done (PR #15 merged 2026-11-04; iOS not tested).

## Reports

- [x] **EP-014** (P0, R1) S10 statistics, priorities and trends. Dependencies: EP-012,EP-013. **Done when:** Daily/monthly summaries reconcile with transaction queries. **Status:** Done (PR #16 merged 2026-11-04; iOS not tested; CSV export in EP-027).

## Convenience

- [x] **EP-015** (P0, R1) S11 categories and S12-S13 transaction templates, with Save as template on S04, Add from template, duplicate, search, sort and type filter (DECISIONS.md, 2026-11-04), and the two-level category hierarchy (ADR-017). Dependencies: EP-010. **Done when:** Template prefill never posts without confirmation. **Status:** Done (PR #13 merged 2026-11-04; iOS not tested).

## Contacts

- [x] **EP-016** (P1, R2) S14 contacts/groups and S15 debt ledger, using capital movements (ADR-019) and interest and principal rules (ADR-021); one shared `people` entity (ADR-028); partial repayment. Dependencies: EP-010,EP-003,EP-035,EP-036. **Done when:** AT-08 partial settlement works without double counting. **Status:** Done (PR #57 merged 2026-11-15, Batch 6 PR A; plan D1 to D14: docs/architecture/batch-6-plan.md; iOS not tested). AT-08 passes on web (Chromium, Firefox, WebKit) and Android.

## Attachments

- [ ] **EP-017** (P1, R2) S18 receipts with manually entered line items, building on EP-094's photos (split 2026-11-15, R6); asset attachments, quantities, unit prices and duplicate receipt warnings (ADR-033). Dependencies: EP-010,EP-036,EP-048,EP-094. **Done when:** A confirmed receipt matches its payment's total; safe deletion supported.

## Recurrence

- [x] **EP-018** (P1, R1) S20 recurring transaction rules per ADR-016: recurrence engine, rule storage and migration, automatic and confirm-first modes, catch-up on app open, S20 list and detail with pause, resume, skip, stop, duplicate and history; deterministic generated postings and an optional source template (ADR-027). Comes before EP-019. Dependencies: EP-010,EP-003,EP-011,EP-012,EP-015,EP-036. **Done when:** Recurrence generation idempotent across retries; pending occurrences never affect balances or reports until confirmed. **Status:** Done (PR #39 and PR #41 merged 2026-11-07; iOS not tested).
- [x] **EP-032** (P1, R1) Upcoming transactions view (7 and 30 days, custom range, overdue pending, expected income and expenses) and "Make recurring" from S04, S05 and templates. Dependencies: EP-018. **Done when:** Upcoming totals match the rules' scheduled occurrences and never count as actual transactions. **Status:** Done (PR #41 merged 2026-11-07; iOS not tested).
- [ ] **EP-033** (P2, R2) Recurring reminders (local notifications) and calendar view; pause a rule until a date (ADR-027); the reminder engine is shared with debts (EP-038). Dependencies: EP-032,EP-031. **Done when:** Reminders fire offline on mobile and on installed web apps; no reminder for skipped, paused or stopped occurrences.

## Cloud

- [x] **EP-019** (P0, R1) Supabase schema, migrations and RLS policies, including movements and record links; includes refunds, recurring rules, rule versions and occurrences (ADR-025, ADR-027). Dependencies: EP-007,EP-003,EP-003a,EP-034,EP-035,EP-036,EP-037,EP-018,EP-063. **Done when:** Tenant isolation and migration tests pass. **Status:** Done (PR #47 merged 2026-11-10; local Supabase stack only, no cloud project).
- [x] **EP-020** (P0, R1) S17 opt-in authentication and local-to-cloud linking. Dependencies: EP-019,EP-005. **Done when:** AT-10 and the opt-in part of AT-04 pass without forced sign-in (AT-04 in full moved to EP-021, DECISIONS.md 2026-11-10). **Status:** Done (PR #48 merged 2026-11-13; local Supabase stack only, no cloud project; iOS not tested).

## Sync

- [x] **EP-021** (P0, R1) Build durable sync queue, cursors and idempotent push/pull, including the ADR-018 holding table and minimum-format check, and sync classes for financial, category, metadata and link records (ADR-020); includes refunds, recurring rules and occurrences (ADR-025, ADR-027). Dependencies: EP-019,EP-020,EP-049. **Done when:** AT-04 passes; offline retries converge with no duplicate ledger postings; an older client keeps correct balances and loses nothing when it receives newer data, and its reports say when they are incomplete. **Status:** Done (PR #49 and PR #50 merged 2026-11-14; local Supabase stack only, no cloud project; iOS not tested).
- [x] **EP-022** (P0, R1) Implement financial and category conflict review and resolution (ADR-007, ADR-020). Dependencies: EP-021,EP-003. **Done when:** AT-03 detects conflicts without silent financial overwrite; a conflicting category change asks the user and leaves balances unchanged; dashboards treat conflicted records as those rules say. **Status:** Done (PR #52 and PR #53 merged 2026-11-15; local Supabase stack only, no cloud project; iOS not tested).

## Admin

- [ ] **EP-023** (P2, R1) Build protected Next.js admin portal and audit logging. Dependencies: EP-019. **Done when:** Roles enforced server-side; no unrestricted user financial access. **Status:** Not started; deferred until just before the first cloud project (DECISIONS.md, 2026-11-15). Draft plan, not approved: docs/architecture/ep-023-plan.md.

## Settings

- [x] **EP-024** (P0, R1) S16 settings, currencies, privacy and export; optional manual theme choice (ADR-012). Dependencies: EP-004,EP-012,EP-030. **Done when:** AT-07 and AT-09 pass; data export validated; export reminders for web users. **Status:** Done (PR #44 merged 2026-11-08; iOS not tested). Export rows, "data export validated" and the reminder banner moved to EP-027 (DECISIONS.md, 2026-11-08, D8).

## Quality

- [ ] **EP-025** (P0, R1) Cross-platform E2E, security and accessibility suite; WCAG 2.2 AA audit with TalkBack, VoiceOver, keyboard and 200% text on each platform (docs/design/UI-UX-GUIDELINES.md). Dependencies: EP-012,EP-013,EP-021,EP-024,EP-027,EP-028,EP-031,EP-051,EP-052,EP-018,EP-030,EP-032,EP-063,EP-064,EP-069,EP-071,EP-072. **Done when:** AT-01 through AT-10 tested on supported platforms. **Status:** In progress (plan approved 2026-11-15, D1 to D10: web and Android; iOS and real Safari move to EP-086; AT-08 to EP-016, domain level only in R1). PR A merged (PR #55, 2026-11-15). PR B waits for the owner's manual passes (docs/ep-025/manual-checklist.md) and the Xiaomi run, postponed by the owner on 2026-11-15 with no date set; both happen before release.
- [ ] **EP-086** (P0, R1, before any iOS release) iOS and real Safari verification (EP-025, D1): iOS build, the full Maestro suite, VoiceOver, and the web app in real Safari, on a borrowed or rented Mac (paid services only with the owner's approval). Dependencies: EP-025. **Done when:** The EP-025 acceptance matrix passes on iOS and real Safari; the VoiceOver pass is recorded in the accessibility audit. **Status:** Not started. R1 may ship on Android and web first.

## Release

- [ ] **EP-026** (P2, R1) Observability, recovery drill and store/web release readiness (backup itself is EP-028). Dependencies: EP-025. **Done when:** Release checklist, recovery drill and rollback plan approved.

## Settings

- [x] **EP-027** (P0, R1) CSV export and import with preview and duplicate handling (FR-013); the S16 export rows, the web export reminder banner and "Export first" before Reset data (moved from EP-024, D8). Dependencies: EP-010,EP-035,EP-036,EP-018,EP-063,EP-024. **Done when:** Round-trip export/import preserves ledger; duplicates previewed before commit; data export validated; export reminders for web users. **Status:** Done (PR #45 merged 2026-11-08; iOS not tested).
- [x] **EP-028** (P0, R1) Local encrypted backup and restore (moved out of EP-026), with a versioned file format (ADR-018). Dependencies: EP-005,EP-003a,EP-034,EP-035,EP-036,EP-018,EP-063. **Done when:** Backup restores on a clean install across platforms; passphrase loss warning shown at creation; an older app refuses a newer backup. **Status:** Done (PR #46 merged 2026-11-08; iOS not tested).
- [x] **EP-029** (P2, R2) App lock with PIN and biometrics. Dependencies: EP-004,EP-005. **Done when:** Auto-lock works; no data visible when locked. **Status:** Done (PR #58 merged 2026-11-16, Batch 6 PR B; plan D11 to D14: docs/architecture/batch-6-plan.md; iOS not tested). On web the lock hides the screen only.
- [ ] **EP-087** (P2, R2) Import people from the phone's address book after permission (FR-011, S14; Batch 6 plan, D3); needs `expo-contacts` (dependency approval). Dependencies: EP-016. **Done when:** Denying permission never blocks adding a person manually; only the chosen contacts are imported; nothing is uploaded unless the user has turned on sync.

## Finance

- [x] **EP-030** (P1, R1) Manual exchange-rate table and cross-currency transfer UI. Dependencies: EP-006,EP-009. **Done when:** AT-07 passes; stored rate immutable. **Note:** cross-currency transfers entered as two amounts ship with EP-010 (DECISIONS.md, 2026-11-04); EP-030 adds the rate table, entering a rate instead of a destination amount, and combined estimates. **Status:** Done (PR #44 merged 2026-11-08; ADR-038 accepted; iOS not tested).

## Web

- [x] **EP-031** (P0, R1) Web PWA: manifest, offline service worker and install prompt. Dependencies: EP-004. **Done when:** after one online visit the web app loads and works offline in the ADR-010 browsers; it can be installed (Chromium) or added to the Home Screen (iOS Safari); an app update never leaves an old tab writing to a newer database. **Status:** Done (PR #44 merged 2026-11-08; offline opening, updates and install tested automatically in Chromium only; Firefox, real Safari and iOS not tested).

## Architecture foundation (approved 2026-11-05; before cloud sync)

- [x] **EP-034** (P0, R1) Forward compatibility of stored data (ADR-018): safe handling of unknown entry types and kinds, unknown fields kept on write, read-only newer records, refusal of newer databases, data format number and schema change guard. Dependencies: EP-005,EP-006. **Done when:** A fixture with newer-format entries keeps balances correct and hides nothing from the wallet history; a save keeps unknown fields; existing behaviour is unchanged; no database migration. **Status:** Done (PR #18 merged 2026-11-05; iOS not tested).
- [x] **EP-035** (P0, R1) Capital movements (ADR-019): `movements` table, ledger entry types and commands, wallet history and "in use" support, with no module screens. Dependencies: EP-034. **Done when:** A movement changes the balance by its amount and never changes income, expense, budgets or category totals, including after revise, void and duplicate retry; existing ledger rows are unchanged by the migration. **Status:** Done (PR #23 merged 2026-11-05; iOS not tested; no module screens yet).
- [x] **EP-036** (P0, R1) Metadata edits and record links (ADR-020): annotate commands, S04 saves category and metadata changes without posting, `record_links`, deterministic ids and `origin`; `record_links` holds percentage or fixed-amount shares (ADR-028); family screens stay in EP-040. Dependencies: EP-034. **Done when:** Changing a category, note or priority adds no ledger entries; OFFLINE-CHAOS-1 still passes; links are idempotent across retries. **Status:** Done (PR #25 merged 2026-11-06; iOS not tested; no link or module screens yet).
- [x] **EP-037** (P0, R1) Indexed lookups and performance baseline: lookup by index in both adapters, benchmark at 10,000 and 50,000 entries, and scoped ledger loading if the targets are missed. Scope: saves (including the extra stored-record read and parse EP-034 added to SQLite writes), S02, S08 and S10 first load, filtering and drill-down, repeated refresh, and indexed against full-table lookups. Dependencies: EP-035,EP-036,EP-063. **Done when:** Results are recorded against the blueprint targets (save at most 500 ms p95, dashboard at most 2 s p95), on a named device or labelled emulator-only; balances match the full ledger; no stored summary is added without evidence and its own plan. **Status:** Done (PRs #36, #37 and #38 merged 2026-11-07; iOS not tested. Every target is met at 10,000 and 50,000 entries on Android, emulator-only, and in Chromium, Firefox and WebKit. See docs/ep-037/results.md; a real phone test comes before release).

## Future modules (approved for planning 2026-11-05; not started, none to be implemented until separately planned)

- [ ] **EP-038** (P1, R2) Loans, installment schedules and the correction workflow for financed purchases (ADR-021); early and partial repayment, schedule adjustments, debt reminders, overdue notices and financing charges (ADR-030). Dependencies: EP-016,EP-018,EP-033. **Done when:** Lifetime expenses equal cash paid plus principal outstanding, including after a correction; a purchase with active repayments cannot be voided or changed directly; principal never goes negative; schedules never post by themselves.
- [ ] **EP-039** (P1, R2) Tags, events and trips, with event budgets; spending by participant and category, budget versus actual, event history (ADR-033). Dependencies: EP-036,EP-037. **Done when:** Event and tag totals reconcile with transaction queries; event budgets never join "total budgeted".
- [ ] **EP-040** (P1, R2) Family members and transaction attribution; people profiles, percentage and amount shares, member budgets, spending analytics, attribution to assets and events (ADR-028). Dependencies: EP-016,EP-036. **Done when:** Attribution shares total exactly 100% and person totals reconcile with transaction totals.
- [ ] **EP-041** (P1, R2) Debit cards and credit card terms linked to wallets; manual only, no bank connection; bank account metadata, debit card link, credit limit, billing cycle, statement and due dates, outstanding liability; non-sensitive metadata only (ADR-032). Dependencies: EP-036. **Done when:** A card adds no balance of its own; at most the last four digits are stored.
- [ ] **EP-042** (P2, R2) Assets: acquisition, ownership share, running costs, valuation, depreciation, disposal and loss (ADR-019, ADR-023); rental and other asset income, profitability, photos and attachments, named co-owners, damage (ADR-029). Dependencies: EP-035,EP-036,EP-017. **Done when:** Purchase and sale change wallets through movements only; valuation changes post nothing.
- [ ] **EP-043** (P2, R2) Gold and foreign-currency portfolios with manual prices and weighted-average cost, one cost currency per holding (ADR-023); gold karat and weight, partial sales, realized and unrealized gains (ADR-031). Dependencies: EP-035,EP-030. **Done when:** Cost and realized gain match worked examples exactly, including partial sales and purchases in another currency; a missing rate blocks a trade; trades never count as income or expense.
- [ ] **EP-044** (P2, R2) Net worth view (ADR-023), as the Net Worth dashboard (S27) on the dashboard framework. Dependencies: EP-016,EP-042,EP-043,EP-050. **Done when:** Each asset, holding, debt and wallet counts exactly once; a wallet flagged as an investment is not also counted as a holding.
- [ ] **EP-045** (P2, R2) Merchants, products, price history and ratings (ADR-020); merchant notes and spending history, lowest price, price trends, unit normalization (ADR-033). Dependencies: EP-017,EP-037. **Done when:** Price comparisons are per currency and unit, with no inferred conversion.
- [ ] **EP-046** (P2, R2) Receipt text extraction: spike, then feature; merchant and product extraction (ADR-034). Dependencies: EP-017,EP-048, legal review, provider approval. **Done when:** Extracted data is only a draft until the user confirms it.
- [ ] **EP-047** (P2, R2) Voice and chat transaction drafts; privacy and provider controls (ADR-034). Dependencies: EP-036, legal review, provider approval. **Done when:** Drafts open S04 and never post without confirmation; manual entry works offline without them.
- [ ] **EP-048** (P1, R2) Transaction groups and category allocations (ADR-022). Dependencies: EP-036,EP-013,EP-014. **Done when:** Allocations sum exactly to the payment, one ledger entry is posted per payment, and category totals and budgets count each line once.

## Dashboard foundation for R1 (approved in principle 2026-11-05; see docs/architecture/dashboard-architecture.md; ADR-024 accepted)

- [x] **EP-049** (P1, R1) Shared analytics core: cash-flow classes, shared terms, consistency invariants and one data loader. The only visible change is an "incomplete report" warning when a report leaves out records the app cannot fully read (ADR-022); refund cash-flow rule and the INV-D14 credit card repayment test (ADR-025); D7: the S10 monthly average must not crash near the largest supported amounts. Dependencies: EP-035,EP-036,EP-037,EP-063. **Done when:** Every ledger entry falls in exactly one class and the classes sum to closing minus opening; S02, S08 and S10 otherwise show the same figures as before; the warning appears in English and Arabic for a fixture with newer records; benchmarks are rerun against EP-037. **Status:** Done (PR #43 merged 2026-11-08; iOS not tested).
- [x] **EP-050** (P1, R1) Dashboard framework: dashboard and widget registries, data contracts, reusable KPI cards, charts and tables taken from today's screens, and drill-down. S02 moves onto them with no redesign; uses the EP-070 components. Dependencies: EP-049,EP-070. **Done when:** Existing S02 tests pass unchanged on web and mobile; a widget with no data is not shown. **Status:** Done (PR #43 merged 2026-11-08; iOS not tested).
- [x] **EP-051** (P1, R1) Main dashboard indicators from existing data: wallet balances (available cash, total wallet holdings and credit liabilities), monthly income and expenses, operating savings, net cash flow and budget utilization; wallet classification fields (ADR-026). Dependencies: EP-050,EP-013. **Done when:** Each indicator reconciles with its source screen in English and Arabic, on web and mobile; no placeholder amount appears. **Status:** Done (PR #43 merged 2026-11-08; iOS not tested; `isInvestment` waits for EP-043).
- [x] **EP-052** (P1, R1) Shared filter engine for S03, S10 and dashboards, starting with today's facets and currency. Dependencies: EP-049,EP-037. **Done when:** Existing history links and filters still work; main categories include their subcategories; filter benchmarks are rerun against EP-037. **Status:** Done (PR #43 merged 2026-11-08; iOS not tested).
- [ ] **EP-053** (P2, R2, after EP-021; moved from R1 on 2026-11-08, D9) Dashboard preferences: widget visibility and order, preferred dashboard, default period and currencies, per form factor; stored locally and synced when EP-021 allows. Dependencies: EP-050. **Done when:** Preferences survive a restart offline; unknown widget ids are kept, not dropped; two devices cannot create duplicate records. **Status:** Not started; evaluated in Batch 3 (PR #43, docs/batch-3/verification.md); the owner moved it to R2, after EP-021, on 2026-11-08.

## Future dashboards (R2; none to be implemented before its module)

- [ ] **EP-054** (P2, R2) Income & Expense dashboard: S10 on the framework. Dependencies: EP-050,EP-052. **Done when:** Totals reconcile with S03 for the same filters.
- [ ] **EP-055** (P2, R2) Budget dashboard: S08 on the framework. Dependencies: EP-050. **Done when:** AT-05 still passes; nested budgets are never added twice.
- [ ] **EP-056** (P1, R2) Commitments widgets on the main dashboard: upcoming recurring and overdue first, then outstanding debts and upcoming installments as their modules arrive. Dependencies: EP-050,EP-032. **Done when:** Each widget appears only when its data exists (EP-016, EP-038); upcoming amounts never count as actual spending.
- [ ] **EP-057** (P1, R2) Debt & Installment dashboard (S21). Dependencies: EP-050,EP-016,EP-038. **Done when:** Expenses, cash payments and obligations are shown apart and satisfy the ADR-021 invariants.
- [ ] **EP-058** (P2, R2) Family Spending dashboard (S22). Dependencies: EP-040,EP-050,EP-052. **Done when:** Person totals reconcile with transaction totals, with shares counted once.
- [ ] **EP-059** (P2, R2) Assets dashboard (S23). Dependencies: EP-042,EP-050. **Done when:** Values use the attributable share; running costs stay expenses; valuation changes are not cash.
- [ ] **EP-060** (P2, R2) Investment dashboard (S24); investment performance history (ADR-031). Dependencies: EP-043,EP-050. **Done when:** Cost basis matches ADR-023's worked examples; manual prices are labelled as estimates; value is hidden when a needed rate is missing.
- [ ] **EP-061** (P2, R2) Events & Trips dashboard (S25). Dependencies: EP-039,EP-050,EP-052. **Done when:** Event totals reconcile with linked transactions, and an expense in two events does not inflate total spending.
- [ ] **EP-062** (P2, R2) Merchant and Product Price Analytics dashboard (S26). Dependencies: EP-045,EP-050. **Done when:** Comparisons stay per currency and unit, with no inferred conversion.

## Added by the feature verification (2026-11-05)

- [x] **EP-063** (P0, R1) Refunds per ADR-025: linked, unlinked and transfer-fee refunds, full and partial, across currencies; gross, refund and net figures in reports and budgets; S03, S05 and S07 rows. Dependencies: EP-035,EP-036. **Done when:** Full, partial and several refunds keep balances equal to the ledger; budgets and reports match worked examples across months and currencies, including negative net expenses; an excessive or duplicate refund is rejected; voiding a refund restores every figure; income never changes. **Status:** Done (PR #34 merged 2026-11-06; iOS not tested).
- [x] **EP-064** (P0, R1) Credit wallet display per ADR-026: "Amount owed" instead of the negative-balance warning, and the S06 total labelled, on web and mobile. Dependencies: EP-009. **Done when:** A credit wallet below zero shows the amount owed with no warning; other wallets still warn; no stored value changes; English and Arabic tested. **Status:** Done (PR #35 merged 2026-11-06; iOS not tested).
- [ ] **EP-065** (P2, R2) Template archive and favourites for quick access. Dependencies: EP-015. **Done when:** An archived template is hidden from S04 and can be restored; favourites sort first; no transaction changes.
- [ ] **EP-066** (P2, R2) Excel export, as well as CSV (needs dependency approval). Dependencies: EP-027. **Done when:** An exported workbook matches the CSV export figure for figure; export stays local.
- [ ] **EP-067** (P2, R2) Automatic encrypted backup to the user's own Google Drive or iCloud (needs its own ADR, privacy review and sign-in approval). Dependencies: EP-028. **Done when:** Backups are encrypted before leaving the device; a restore matches the source; turning it off stops uploads; no data reaches our servers.
- [ ] **EP-068** (P2, R2) AI category suggestions and factual spending insights, with no advice (ADR-034). Dependencies: EP-046,EP-047,EP-049. **Done when:** A suggestion can always be changed; every figure in an insight matches its source dashboard; no insight gives personalized investment advice.

## Added by the UI audit (2026-11-05)

- [x] **EP-069** (P0, R1) UI defect fixes D1, D2, D3, D4 and D6 on web and mobile, with automated layout guards; no redesign, and no ledger or schema change (docs/architecture/ep-069-plan.md). Dependencies: EP-004,EP-035. **Done when:** No amount exceeds its container and no page scrolls sideways at 320, 375, 400, 800, 1024 and 1280 px, in English and Arabic, with large and negative amounts and SAR, KWD and JPY; selected, focused, disabled and error states are visibly distinct; no screen or backlog id is shown; before and after screenshots and a defect-to-test mapping are in the PR. **Status:** Done (PR #24 merged 2026-11-05; iOS, real Safari and screen readers not tested).
- [x] **EP-070** (P1, R1) Design system, R1 part per ADR-035: `link` and `disabled` tokens, category colours in contrast tests, `SegmentedControl`, link and button, `Field` and `Card` on web, `AmountText` container rule and written contracts; no new UI framework and no redesign. Dependencies: EP-069. **Done when:** Each listed component exists on web; existing screen tests pass unchanged; the category palette passes contrast tests. **Status:** Done, R1 part (PR #42 merged 2026-11-07; iOS not tested).
- [x] **EP-071** (P1, R1) UX states, R1 part: Retry on screen errors, replacing `window.confirm`, focus on errors; offline, sync and conflict states are built inside EP-021 and EP-022; a translated error page instead of the framework default. Dependencies: EP-070. **Done when:** Screen errors offer Retry, no screen uses `window.confirm`, and focus reaches the first error, in English and Arabic. **Status:** Done, R1 part (PR #42 merged 2026-11-07; iOS not tested).
- [x] **EP-072** (P1, R1) Responsive, R1 part: tablet and desktop widths stay usable; a wide dashboard grid is optional and nonblocking. Dependencies: EP-070. **Done when:** No sideways scroll at any tested width, in both languages. **Status:** Done, R1 part (PR #42 merged 2026-11-07; iOS not tested).
- [x] **EP-073** (P1, R1) One icon set for navigation, actions and built-in categories (needs dependency approval). Built as part of EP-088 (2026-11-15). Dependencies: EP-070. **Done when:** Icons have labels or spoken names, pass contrast and mirror correctly on all platforms. **Status:** Done inside EP-088 (PR #60 merged 2026-11-16): Lucide, one icon-name model in `packages/ui`, navigation icons on web and Android; category icons on screens come with Phase 2.
- [ ] **EP-074** (P2, R2) Design system completion: migrating every screen to shared components, `CurrencyInput`, `WalletCard`, `TransactionRow`, `CategoryPicker`, mobile picker sheet, table, bottom sheet, success feedback, several errors at once, mobile tablet layouts. Items may be taken earlier where they cost little. Dependencies: EP-070. **Done when:** Existing screen tests pass unchanged, and no screen duplicates a shared component.

## Added after EP-036 (2026-11-06)

- [x] **EP-075** (P1, R1) S04 on Android: with the keyboard open, the field being typed in stays visible and Save can be reached; no redesign and no ledger or schema change. Dependencies: EP-010. **Done when:** With the keyboard open on a phone-sized emulator, the note field stays visible while typing and Save can be reached without closing the keyboard, in English and Arabic; existing Maestro flows pass. **Status:** Done (PR #27 merged 2026-11-06; iOS not tested).
- [x] **EP-076** (P1, R1) S04 allows a category, note or priority edit on a record in an archived wallet; a ledger field change there stays rejected (ADR-020). Dependencies: EP-036. **Done when:** On web and Android such an edit saves, shows Edited and adds no ledger entries; a ledger field change on the same record is still rejected, with a clear message. **Status:** Done (PR #27 merged 2026-11-06; iOS not tested); a move to an active wallet in the same currency stays allowed (DECISIONS.md, 2026-11-06).
- [x] **EP-077** (P1, R1) A wallet with financial history can only be archived, not deleted, even when its records have moved away; web and mobile. Dependencies: EP-007,EP-010. **Done when:** A wallet whose only transaction moved out, archived or not, and one with reversed or transferred records cannot be deleted and keeps its history; a wallet with only OPENING and ADJUSTMENT entries still can. **Status:** Done (PR #27 merged 2026-11-06; iOS not tested).
- [x] **EP-078** (P1, R1) No record moves to a wallet in another currency, active or archived; no automatic conversion. Dependencies: EP-010. **Done when:** Such a move is rejected before anything is written, with a clear message in English and Arabic; same-currency moves and retries reconcile with the ledger. **Status:** Done (PR #27 merged 2026-11-06; iOS not tested).

## Added by the category and date review (2026-11-06)

- [x] **EP-079** (P1, R1) S04 and S05 use one "Transaction date" label; Created, Updated and sync information move into a collapsible Audit information section on S05; Edited stays visible. No schema change. Dependencies: EP-010. **Done when:** Date and time are kept; past dates work; audit values are unchanged and shown in the section, in English and Arabic on web and Android. **Status:** Done (PR #29 merged 2026-11-06; iOS not tested).
- [x] **EP-080** (P1, R1) Category discoverability: S04 category search and selected path; S11 subcategory counts, visible Add subcategory, groups open by default; Android S10 shows amounts on the main category itself. Dependencies: EP-015. **Done when:** Search finds both levels in English and Arabic; the S10 breakdown adds up to its total; a lightweight search only, not the EP-074 CategoryPicker. **Status:** Done (PR #28 merged 2026-11-06; iOS not tested).
- [x] **EP-081** (P1, R1) Starter subcategories for new profiles only, and built-in categories can be reorganized with confirmation (ADR-036). Dependencies: EP-015,EP-080. **Done when:** Seeding is idempotent; existing profiles are unchanged; a move keeps category ids and ledger entries and recalculates reports and budgets. **Status:** Done (PR #30 merged 2026-11-06; iOS not tested).
- [x] **EP-082** (P1, R1) S08 subcategory breakdown, including amounts on the main category itself. Dependencies: EP-013. **Done when:** A budget's spent amount equals direct plus subcategory spending, with no double counting; budget calculations are unchanged. **Status:** Done (PR #31 merged 2026-11-06; iOS not tested).

## Added by the S11 review (2026-11-06)

- [x] **EP-083** (P1, R1) S11 compact tree on web and Android: expandable rows, indented subcategories, a three-dot menu on each row, no card borders; a UI change only, with no dependency, schema or ledger change. Dependencies: EP-080,EP-081. **Done when:** Groups start closed and search opens matches; every existing action stays available by its existing rules; targets are at least 44 dp; English and Arabic layouts mirror correctly; category data and reports are unchanged. **Status:** Done (PR #32 merged 2026-11-06; iOS not tested).

## Added with the EP-022 plan (2026-11-14)

- [x] **EP-084** (P1, R1) Refund annotate (ADR-039, proposed): a note edit on a refund, or a category edit on an unlinked refund, posts nothing; built with EP-022, in its PR A. Dependencies: EP-063,EP-036. **Done when:** such an edit adds no ledger entries, shows Edited and syncs as a metadata change; an amount, wallet or date change still reverses and reposts; earlier reversal entries stay. **Status:** Done (PR #52 merged 2026-11-14, with EP-022 PR A; ADR-039 proposed; iOS not tested).

## Redesign and new features (approved 2026-11-15, R1 to R15; docs/architecture/roadmap-draft-2026-11-15.md)

The redesign changes how screens look and where things sit; it removes no feature and changes no data, balance, sync or report. Every redesign PR passes the look-and-feel gate (R14): before and after screenshots in English and Arabic, light and dark, phone and desktop, and the owner's approval of how it looks.

- [x] **EP-088** (P1, R1) Redesign foundation: style guide and mockups in two or three directions first (no app code), ADR-040; then new tokens, one icon set (takes over EP-073), one font with Arabic and Latin, and shared components (icon badge, hero card, wallet card, transaction row, progress bar, bottom sheet, toast) on web and Android. Dependencies: EP-070,EP-029. **Done when:** The owner has approved a style guide and a direction; the components exist on web and Android with contracts in DESIGN-SYSTEM.md; contrast tests pass in both themes; icons have spoken names and mirror in Arabic; existing screens are unchanged. **Status:** Done (PR #60 merged 2026-11-16; Phase 1 of the Premium Fintech spec, docs/design/PREMIUM_FINTECH_IMPLEMENTATION_PLAN.md: navy and gold tokens, Readex Pro, Lucide icons, 12 shared components on web and Android, restyled navigation and buttons; every screen takes the new palette and font, layouts change from Phase 2; ADR-040 proposed; iOS not tested).
- [ ] **EP-089** (P1, R1) Home (S02) redesign: a balance card, wallet cards, latest transactions, budgets this month, then the existing indicators. Dependencies: EP-088. **Done when:** Every figure equals today's S02 figure for the same data; a widget with no data is not shown; Getting started still works. **Status:** In progress: merged in PR #64 (Phase 2C, 2026-11-17); Done once the full web E2E run (Firefox, WebKit) and Maestro suite deferred by the owner to PR 2D pass (CI's Chromium suite passed); iOS not tested.
- [ ] **EP-090** (P1, R1) Add transaction (S04) redesign: a large amount first, a grid of category icons where a main category opens its subcategories, wallet and date in view, other fields under "More details". Dependencies: EP-088. **Done when:** Every field of today's S04 can still be set; saved records are identical to today's; AT-01, AT-02 and AT-06 pass; an expense with a category takes at most 4 taps after the amount.
- [ ] **EP-091** (P1, R1) Tabs become Home, Transactions, Add, Budgets, More (R4); transaction rows with icon, category, note and a signed, coloured amount (S03). Dependencies: EP-088. **Done when:** Filters, search, day totals and drill-downs work as today; every existing route still opens; wallets stay reachable as a full list.
- [ ] **EP-092** (P1, R1) Charts on S02 and S10: a donut by category and trend bars, drawn as SVG with no chart library (R5). Dependencies: EP-088,EP-089. **Done when:** Each chart's numbers equal the table beside it; every chart has a text alternative; no chart mixes currencies. **Status:** In progress: Home charts merged in PR #64; S10 charts to come.
- [ ] **EP-093** (P1, R1) Settings (S16) as a grouped list with sub-pages; budgets (S08) with clearer progress and "left to spend"; empty states with one action; the Android button label wrap. Dependencies: EP-088. **Done when:** Every setting is still reachable; AT-05 passes; no screen scrolls sideways at the tested widths.
- [ ] **EP-098** (P1, R1) Remaining screens to the new look (R13): S01, S06, S07, S09, S11, S12, S13, S14, S15, S17 with its review list, S20 and the lock screen. Dependencies: EP-088. **Done when:** Every screen in docs/design/SCREEN-INVENTORY.md uses the shared components; each screen's existing tests pass with updated selectors; no feature or field is lost.
- [ ] **EP-099** (P1, R1) Motion and feedback (R15): transitions, pressed states, bars and charts that fill, a "Saved" message, a shake on a wrong PIN, 150 to 250 ms. Dependencies: EP-088. **Done when:** Every animation is off under reduced motion; no animation delays a save or a navigation.
- [ ] **EP-094** (P1, R2) Bill photos on a transaction (split from EP-017, R6): attach from the camera or gallery (Android) or a file or the camera (web), stored on the device (R8); view, zoom and remove on S05; in backups (format 3, R7), never in CSV. Needs camera, image picker and resizer dependencies (approval). Dependencies: EP-010,EP-036,EP-028. **Done when:** Photos are added and viewed offline; removing a photo or its transaction leaves no orphan file; balances and reports never change; a backup restores the photos.
- [ ] **EP-095** (P1, R2) Savings goals (R9; ADR-041 with its plan): name, target amount and currency, optional date; progress from chosen wallets' balances or amounts set aside by hand; never posts. Dependencies: EP-009,EP-021. **Done when:** Progress equals the chosen wallets' balances or the set-aside total; deleting a goal changes no balance; goals sync like other settings records.
- [ ] **EP-096** (P2, R2) Hijri dates, display only, beside the Gregorian date, as a setting (R10). Dependencies: EP-024. **Done when:** Every date shown can show its Hijri date in English and Arabic; stored dates, filters and monthly reports are unchanged.
- [ ] **EP-097** (P2, R2) Android quick add: an app shortcut and a home-screen widget that open S04 (R11, after the redesign). Dependencies: EP-090,EP-029. **Done when:** Both open S04 offline; with the app lock on, the PIN comes first and the widget shows no balance.

## First agent prompt

> Read AGENTS.md, docs/adr/, DECISIONS.md and the master blueprint. Implement EP-001 only, then EP-003a, reporting commands run and actual results.
