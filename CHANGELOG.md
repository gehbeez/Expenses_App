# Changelog

## Unreleased
- EP-010 Done: PR #10 merged.
- Decisions: templates and recurring transactions (DECISIONS.md, 2026-11-04). EP-015 extended (Save as template, Add from template, duplicate, search, sort, type filter); EP-018 moves to P1, R1 per ADR-016 (accepted); new EP-032 (Upcoming view, Make recurring) and EP-033 (reminders and calendar, R2).
- EP-010 In review: S04 transaction editor and S05 transaction detail on web and mobile. Transactions gain a priority (migration 4); notes are limited to 2,000 characters. TransactionRepository records, revises and voids transactions and transfers (with the ADR-003 fee); transfers between currencies take two amounts and store a derived rate (EP-010 decision). Application use cases open the editor (create, edit, duplicate dated now), save, show details and void. Retries are safe (one key per form, the first record returned on a replay); an untouched new entry is dated at the save instant. Mobile adds @react-native-community/datetimepicker. Web screens keep working offline within a session (route prefetch); the page title is translated. AT-01, AT-02 and OFFLINE-CHAOS-1 (offline part) pass on web and Android.
- EP-009 Done: PR #9 merged.
- EP-009 In review: S06 wallet list and S07 wallet detail on web and mobile. Opening-balance corrections (`wallet.correctOpening`, ADJUSTMENT entries with an adjustment kind; ADR-002 unchanged). Wallet use cases in `application` (overview with per-currency totals, detail with history and running balance, create, edit, adjust, correct opening, archive, delete/restore, reorder). Retries are safe in time: wallet commands check the idempotency key before applying. Conflicts are reported, never overwritten.
- EP-008 Done: PR #8 merged.
- EP-008 In review: S01 onboarding and local profile on web and mobile. New `@expense-planner/application` (ADR-014) with startApp, createLocalProfile, createFirstWallet and changeLanguage, change events and TanStack Query (ADR-015). Profile name and migration 3 (SQLite and IndexedDB); ProfileRepository creates the profile and default categories atomically. Mobile: SQLCipher database per profile with its key in Keystore, app registry, allowBackup false, reanimated/worklets excluded. Web: registry in localStorage, IndexedDB per profile, one-time storage notice and persistence request. Found on Android and fixed: Hermes has no Intl.DisplayNames (currency names now bundled); Android TextInput ignores writingDirection (LTR mark); Arabic negative example isolated; release builds could ship stale JavaScript.
- EP-004 Done: PR #7 merged.
- EP-004 In review: `@expense-planner/ui` (design tokens with WCAG AA contrast tests, en/ar locales with Western digits, typed EN/AR message catalog, the single amount formatter, navigation model S01–S20), `apps/web` (Next.js 16.4.3 static export: bottom bar / sidebar, light and dark themes, RTL/LTR, temporary language switch on More) and `apps/mobile` (Expo Router: bottom bar, themes, RTL via I18nManager with a confirmed restart). ADR-012 and ADR-013 accepted.
- EP-007 Done: PR #6 merged.
- EP-007 In review: WalletRepository and CategoryRepository, wallet/category schema v2 (type, icon, color, sortOrder, seedKey) with SQLite and IndexedDB migrations that keep v1 data, 21 built-in categories in English and Arabic, soft wallet delete that leaves totals (`walletTotals`), and wallet restore (`listDeleted`, `restore`).
- EP-005 Done: PR #5 merged.
- EP-005 In review: `@expense-planner/data-access` with the LocalStore interface, LedgerStore (atomic, revision-guarded persistence of the EP-006 engine), UUID v7 IDs, SQLite adapter (schema v1, migration runner, immutable ledger entries, SQLCipher expo driver) and IndexedDB adapter (Dexie, persistent-storage request, export reminder policy). Shared conformance suite passes on Node, Chromium, Firefox, WebKit and Android.
- EP-006 Done: PR #4 merged.
- EP-006 In review: pure ledger posting engine (`applyLedgerCommand`) with OPENING, ADJUSTMENT, POSTING and REVERSAL entries, two-leg transfers with linked fees, idempotent replay and version checks; ledger command schemas in contracts. Error codes aligned with blueprint §35 (`VALIDATION_ERROR`, `IDEMPOTENCY_REPLAY`, ...).
- EP-002 Done: PR #3 merged.
- EP-002 In review: `@expense-planner/contracts` (Zod 4.6.7 schemas, ISO 4217 table from the official SIX list of 2026-09-17, command envelope, error codes) and `@expense-planner/domain` (checked money arithmetic, rates, amount parsing, local dates; Clock and IdGenerator ports). Domain boundary rule extended with the EP-003a bans.
- EP-003a Done: PR #2 merged.
- EP-003a In review: technical spikes with a go/no-go report (docs/spikes/EP-003a.md). SQLCipher on Android, IndexedDB on Chromium/Firefox/WebKit, domain probes on six runtimes, RTL amount rendering on web and Android: all GO, with conditions.
- ADR-010 accepted: web browser support matrix.
- ADR-011 accepted: English default language; Western digits on Arabic screens.
- EP-001 Done: CI passed on GitHub (run 41496490179).
- EP-003 Done: ADR-001 to ADR-008 accepted and filed in docs/adr; decision log in DECISIONS.md.
- EP-001: pnpm/Turborepo TypeScript workspace with format, lint, typecheck and test tasks; GitHub Actions CI.
- EP-001: `@expense-planner/config` with shared ESLint config and the ADR-009 domain dependency-boundary rule.
- ADR-009 accepted: workspace package set.
