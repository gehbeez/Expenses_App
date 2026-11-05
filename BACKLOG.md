# Expense Planner - implementation backlog (v1.1, 2026-10-25)

Statuses: Not started / In progress / Blocked / In review / Done. Releases: R1 first release, R2 follow-up. Dependencies are hard gates. ADR-001 to ADR-008 are accepted; see DECISIONS.md.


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

- [ ] **EP-016** (P1, R2) S14 contacts/groups and S15 debt ledger, using capital movements (ADR-019) and interest and principal rules (ADR-021). Dependencies: EP-010,EP-003,EP-035,EP-036. **Done when:** AT-08 partial settlement works without double counting.

## Attachments

- [ ] **EP-017** (P1, R2) S18 local receipt attachments and viewer, with manually entered receipts and line items. Dependencies: EP-010,EP-036,EP-048. **Done when:** Offline capture/view and safe deletion supported; a confirmed receipt matches its payment's total.

## Recurrence

- [ ] **EP-018** (P1, R1) S20 recurring transaction rules per ADR-016: recurrence engine, rule storage and migration, automatic and confirm-first modes, catch-up on app open, S20 list and detail with pause, resume, skip, stop, duplicate and history. Dependencies: EP-010,EP-003,EP-011,EP-012,EP-015,EP-036. **Done when:** Recurrence generation idempotent across retries; pending occurrences never affect balances or reports until confirmed.
- [ ] **EP-032** (P1, R1) Upcoming transactions view (7 and 30 days, custom range, overdue pending, expected income and expenses) and "Make recurring" from S04, S05 and templates. Dependencies: EP-018. **Done when:** Upcoming totals match the rules' scheduled occurrences and never count as actual transactions.
- [ ] **EP-033** (P2, R2) Recurring reminders (local notifications) and calendar view. Dependencies: EP-032,EP-031. **Done when:** Reminders fire offline on mobile and on installed web apps; no reminder for skipped, paused or stopped occurrences.

## Cloud

- [ ] **EP-019** (P0, R1) Supabase schema, migrations and RLS policies, including movements and record links. Dependencies: EP-007,EP-003,EP-003a,EP-034,EP-035,EP-036,EP-037. **Done when:** Tenant isolation and migration tests pass.
- [ ] **EP-020** (P0, R1) S17 opt-in authentication and local-to-cloud linking. Dependencies: EP-019,EP-005. **Done when:** AT-04 and AT-10 pass without forced sign-in.

## Sync

- [ ] **EP-021** (P0, R1) Build durable sync queue, cursors and idempotent push/pull, including the ADR-018 holding table and minimum-format check, and sync classes for financial, category, metadata and link records (ADR-020). Dependencies: EP-019,EP-020. **Done when:** Offline retries converge with no duplicate ledger postings; an older client keeps correct balances and loses nothing when it receives newer data.
- [ ] **EP-022** (P0, R1) Implement financial and category conflict review and resolution (ADR-007, ADR-020). Dependencies: EP-021,EP-003. **Done when:** AT-03 detects conflicts without silent financial overwrite; a conflicting category change asks the user and leaves balances unchanged.

## Admin

- [ ] **EP-023** (P2, R1) Build protected Next.js admin portal and audit logging. Dependencies: EP-019. **Done when:** Roles enforced server-side; no unrestricted user financial access.

## Settings

- [ ] **EP-024** (P0, R1) S16 settings, currencies, privacy and export. Dependencies: EP-004,EP-012. **Done when:** AT-07 and AT-09 pass; data export validated; export reminders for web users.

## Quality

- [ ] **EP-025** (P0, R1) Cross-platform E2E, security and accessibility suite. Dependencies: EP-012,EP-013,EP-021,EP-024,EP-027,EP-028,EP-031. **Done when:** AT-01 through AT-10 tested on supported platforms.

## Release

- [ ] **EP-026** (P2, R1) Backup/restore, observability and store/web release readiness. Dependencies: EP-025. **Done when:** Release checklist, recovery drill and rollback plan approved.

## Settings

- [ ] **EP-027** (P0, R1) CSV export and import with preview and duplicate handling (FR-013). Dependencies: EP-010,EP-035,EP-036. **Done when:** Round-trip export/import preserves ledger; duplicates previewed before commit.
- [ ] **EP-028** (P0, R1) Local encrypted backup and restore (moved out of EP-026), with a versioned file format (ADR-018). Dependencies: EP-005,EP-003a,EP-034,EP-035,EP-036. **Done when:** Backup restores on a clean install across platforms; passphrase loss warning shown at creation; an older app refuses a newer backup.
- [ ] **EP-029** (P2, R2) App lock with PIN and biometrics. Dependencies: EP-004,EP-005. **Done when:** Auto-lock works; no data visible when locked.

## Finance

- [ ] **EP-030** (P1, R1) Manual exchange-rate table and cross-currency transfer UI. Dependencies: EP-006,EP-009. **Done when:** AT-07 passes; stored rate immutable. **Note:** cross-currency transfers entered as two amounts ship with EP-010 (DECISIONS.md, 2026-11-04); EP-030 adds the rate table, entering a rate instead of a destination amount, and combined estimates.

## Web

- [ ] **EP-031** (P0, R1) Web PWA: manifest, offline service worker and install prompt. Dependencies: EP-004. **Done when:** after one online visit the web app loads and works offline in the ADR-010 browsers; it can be installed (Chromium) or added to the Home Screen (iOS Safari); an app update never leaves an old tab writing to a newer database.

## Architecture foundation (approved 2026-11-05; before cloud sync)

- [ ] **EP-034** (P0, R1) Forward compatibility of stored data (ADR-018): safe handling of unknown entry types and kinds, unknown fields kept on write, read-only newer records, refusal of newer databases, data format number and schema change guard. Dependencies: EP-005,EP-006. **Done when:** A fixture with newer-format entries keeps balances correct and hides nothing from the wallet history; a save keeps unknown fields; existing behaviour is unchanged; no database migration. **Status:** In review.
- [ ] **EP-035** (P0, R1) Capital movements (ADR-019): `movements` table, ledger entry types and commands, wallet history and "in use" support, with no module screens. Dependencies: EP-034. **Done when:** A movement changes the balance by its amount and never changes income, expense, budgets or category totals, including after revise, void and duplicate retry; existing ledger rows are unchanged by the migration.
- [ ] **EP-036** (P0, R1) Metadata edits and record links (ADR-020): annotate commands, S04 saves category and metadata changes without posting, `record_links`, deterministic ids and `origin`. Dependencies: EP-034. **Done when:** Changing a category, note or priority adds no ledger entries; OFFLINE-CHAOS-1 still passes; links are idempotent across retries.
- [ ] **EP-037** (P0, R1) Indexed lookups and performance baseline: lookup by index in both adapters, benchmark at 10,000 and 50,000 entries, and scoped ledger loading if the targets are missed. Dependencies: EP-035,EP-036. **Done when:** Results are recorded against the blueprint targets (save at most 500 ms p95, dashboard at most 2 s p95), on a named device or labelled emulator-only; balances match the full ledger.

## Future modules (approved for planning 2026-11-05; not started, none to be implemented until separately planned)

- [ ] **EP-038** (P1, R2) Loans and installment schedules (ADR-021). Dependencies: EP-016,EP-018. **Done when:** Lifetime expenses equal cash paid plus principal outstanding; schedules never post by themselves.
- [ ] **EP-039** (P1, R2) Tags, events and trips, with event budgets. Dependencies: EP-036,EP-037. **Done when:** Event and tag totals reconcile with transaction queries; event budgets never join "total budgeted".
- [ ] **EP-040** (P1, R2) Family members and transaction attribution. Dependencies: EP-016,EP-036. **Done when:** Attribution shares total exactly 100% and person totals reconcile with transaction totals.
- [ ] **EP-041** (P1, R2) Debit cards and credit card terms linked to wallets; manual only, no bank connection. Dependencies: EP-036. **Done when:** A card adds no balance of its own; at most the last four digits are stored.
- [ ] **EP-042** (P2, R2) Assets: acquisition, ownership share, running costs, valuation, depreciation, disposal and loss (ADR-019, ADR-023). Dependencies: EP-035,EP-036. **Done when:** Purchase and sale change wallets through movements only; valuation changes post nothing.
- [ ] **EP-043** (P2, R2) Gold and foreign-currency portfolios with manual prices and weighted-average cost (ADR-023). Dependencies: EP-035,EP-030. **Done when:** Cost and realized gain match worked examples exactly; trades never count as income or expense.
- [ ] **EP-044** (P2, R2) Net worth view (ADR-023). Dependencies: EP-016,EP-042,EP-043. **Done when:** Each asset, holding, debt and wallet counts exactly once.
- [ ] **EP-045** (P2, R2) Merchants, products, price history and ratings (ADR-020). Dependencies: EP-017,EP-037. **Done when:** Price comparisons are per currency and unit, with no inferred conversion.
- [ ] **EP-046** (P2, R2) Receipt text extraction: spike, then feature. Dependencies: EP-017,EP-048, legal review, provider approval. **Done when:** Extracted data is only a draft until the user confirms it.
- [ ] **EP-047** (P2, R2) Voice and chat transaction drafts. Dependencies: EP-036, legal review, provider approval. **Done when:** Drafts open S04 and never post without confirmation; manual entry works offline without them.
- [ ] **EP-048** (P1, R2) Transaction groups and category allocations (ADR-022). Dependencies: EP-036,EP-013,EP-014. **Done when:** Allocations sum exactly to the payment, one ledger entry is posted per payment, and category totals and budgets count each line once.

## First agent prompt

> Read AGENTS.md, docs/adr/, DECISIONS.md and the master blueprint. Implement EP-001 only, then EP-003a, reporting commands run and actual results.
