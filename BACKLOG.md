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

- [ ] **EP-014** (P0, R1) S10 statistics, priorities and trends. Dependencies: EP-012,EP-013. **Done when:** Daily/monthly summaries reconcile with transaction queries. **Status:** In review (S10 on web and Android: rankings, averages over covered days, trends by day/week/month, filters; totals reconcile with S03 for the same filters; offline in Playwright on Chromium, Firefox and WebKit and in Maestro on the Android emulator in airplane mode; screenshot in docs/ep-014; CSV export waits for EP-027; iOS not tested).

## Convenience

- [x] **EP-015** (P0, R1) S11 categories and S12-S13 transaction templates, with Save as template on S04, Add from template, duplicate, search, sort and type filter (DECISIONS.md, 2026-11-04), and the two-level category hierarchy (ADR-017). Dependencies: EP-010. **Done when:** Template prefill never posts without confirmation. **Status:** Done (PR #13 merged 2026-11-04; iOS not tested).

## Contacts

- [ ] **EP-016** (P1, R2) S14 contacts/groups and S15 debt ledger. Dependencies: EP-010,EP-003. **Done when:** AT-08 partial settlement works without double counting.

## Attachments

- [ ] **EP-017** (P1, R2) S18 local receipt attachments and viewer. Dependencies: EP-010. **Done when:** Offline capture/view and safe deletion supported.

## Recurrence

- [ ] **EP-018** (P1, R1) S20 recurring transaction rules per ADR-016: recurrence engine, rule storage and migration, automatic and confirm-first modes, catch-up on app open, S20 list and detail with pause, resume, skip, stop, duplicate and history. Dependencies: EP-010,EP-003,EP-011,EP-012,EP-015. **Done when:** Recurrence generation idempotent across retries; pending occurrences never affect balances or reports until confirmed.
- [ ] **EP-032** (P1, R1) Upcoming transactions view (7 and 30 days, custom range, overdue pending, expected income and expenses) and "Make recurring" from S04, S05 and templates. Dependencies: EP-018. **Done when:** Upcoming totals match the rules' scheduled occurrences and never count as actual transactions.
- [ ] **EP-033** (P2, R2) Recurring reminders (local notifications) and calendar view. Dependencies: EP-032,EP-031. **Done when:** Reminders fire offline on mobile and on installed web apps; no reminder for skipped, paused or stopped occurrences.

## Cloud

- [ ] **EP-019** (P0, R1) Supabase schema, migrations and RLS policies. Dependencies: EP-007,EP-003,EP-003a. **Done when:** Tenant isolation and migration tests pass.
- [ ] **EP-020** (P0, R1) S17 opt-in authentication and local-to-cloud linking. Dependencies: EP-019,EP-005. **Done when:** AT-04 and AT-10 pass without forced sign-in.

## Sync

- [ ] **EP-021** (P0, R1) Build durable sync queue, cursors and idempotent push/pull. Dependencies: EP-019,EP-020. **Done when:** Offline retries converge with no duplicate ledger postings.
- [ ] **EP-022** (P0, R1) Implement financial conflict review and resolution. Dependencies: EP-021,EP-003. **Done when:** AT-03 detects conflicts without silent financial overwrite.

## Admin

- [ ] **EP-023** (P2, R1) Build protected Next.js admin portal and audit logging. Dependencies: EP-019. **Done when:** Roles enforced server-side; no unrestricted user financial access.

## Settings

- [ ] **EP-024** (P0, R1) S16 settings, currencies, privacy and export. Dependencies: EP-004,EP-012. **Done when:** AT-07 and AT-09 pass; data export validated; export reminders for web users.

## Quality

- [ ] **EP-025** (P0, R1) Cross-platform E2E, security and accessibility suite. Dependencies: EP-012,EP-013,EP-021,EP-024,EP-027,EP-028,EP-031. **Done when:** AT-01 through AT-10 tested on supported platforms.

## Release

- [ ] **EP-026** (P2, R1) Backup/restore, observability and store/web release readiness. Dependencies: EP-025. **Done when:** Release checklist, recovery drill and rollback plan approved.

## Settings

- [ ] **EP-027** (P0, R1) CSV export and import with preview and duplicate handling (FR-013). Dependencies: EP-010. **Done when:** Round-trip export/import preserves ledger; duplicates previewed before commit.
- [ ] **EP-028** (P0, R1) Local encrypted backup and restore (moved out of EP-026). Dependencies: EP-005,EP-003a. **Done when:** Backup restores on a clean install across platforms; passphrase loss warning shown at creation.
- [ ] **EP-029** (P2, R2) App lock with PIN and biometrics. Dependencies: EP-004,EP-005. **Done when:** Auto-lock works; no data visible when locked.

## Finance

- [ ] **EP-030** (P1, R1) Manual exchange-rate table and cross-currency transfer UI. Dependencies: EP-006,EP-009. **Done when:** AT-07 passes; stored rate immutable. **Note:** cross-currency transfers entered as two amounts ship with EP-010 (DECISIONS.md, 2026-11-04); EP-030 adds the rate table, entering a rate instead of a destination amount, and combined estimates.

## Web

- [ ] **EP-031** (P0, R1) Web PWA: manifest, offline service worker and install prompt. Dependencies: EP-004. **Done when:** after one online visit the web app loads and works offline in the ADR-010 browsers; it can be installed (Chromium) or added to the Home Screen (iOS Safari); an app update never leaves an old tab writing to a newer database.

## First agent prompt

> Read AGENTS.md, docs/adr/, DECISIONS.md and the master blueprint. Implement EP-001 only, then EP-003a, reporting commands run and actual results.
