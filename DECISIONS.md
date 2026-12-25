# Expense Planner decision log (2026-10-25)

## Release questions
- Cloud sync ships in the first release: YES. EP-019 to EP-022 and EP-024 are promoted to P0.
- Web app in the first release: YES, with a persistent-storage request and export reminders (EP-005, EP-024). Spike EP-003a must pass; a failure reopens this decision.

## ADRs
All eight accepted as written in docs/adr/: ADR-001, ADR-002, ADR-003, ADR-004, ADR-005, ADR-006, ADR-007, ADR-008.
- ADR-009 (workspace package set) accepted 2026-10-26: domain, contracts, data-access, sync, ui, test-fixtures, config; domain imports only types from contracts.
- ADR-010 (web browser support matrix) accepted 2026-11-02: latest two versions of Chrome, Edge, Firefox and Safari, plus iOS Safari and Android Chrome.

## EP-003a spike decisions (2026-11-02)
- Mobile spikes run on an Android emulator. iOS is accepted as not tested for the EP-003a spikes (no Mac available).
- ADR-011 (default language and digits) accepted 2026-11-02: English is the default language; Arabic screens use Western digits (0123).

## EP-005 storage decisions (product owner, 2026-11-02)
- Web export reminders: when persistent storage is not granted, a reminder is due after 30 days without an export or 50 new transactions since the last export; when it is granted, every 90 days.
- EP-005 delivers the storage-health check and reminder policy; the banner ships with the first web screens (EP-024 lists web export reminders).
- New record IDs are UUID v7 (time-ordered).
- One local database per local profile. Web multi-tab safety uses a commit-time check with reload on conflict, not a single writer tab.

## EP-007 wallet and category decisions (product owner, 2026-11-03)
- Default categories: the 16 expense and 5 income categories listed in the EP-007 plan, with English and Arabic labels; "Fees & charges" is the ADR-003 fee category. No refunds category while the refund workflow is open.
- A wallet can be deleted only when it has no transactions or transfers (its own OPENING and ADJUSTMENT entries do not count); otherwise it can only be archived.
- Deleting is never physical: the wallet is tombstoned, hidden, and its balance is excluded from all totals. Its ledger entries stay, as they are immutable.
- A deleted wallet can be restored: it becomes visible again at the end of the list, its balance counts in totals again, and it accepts postings unless it was archived. Voided transactions still count as use, so such a wallet can only be archived.
- Built-in categories store a seed key and show the label for the current language until the user renames them.

## EP-004 design decisions (product owner, 2026-11-03)
- ADR-012 (visual style and themes) and ADR-013 (changing language and direction) accepted.
- Translations use a small typed message catalog in `packages/ui` (no i18n library). Plural strings wait until a screen needs them; Hermes lacks `Intl.PluralRules`, so that screen raises the polyfill question.
- System fonts only in R1.
- Until S16 ships (EP-024), a temporary language switch sits on the More screen.
- New dependencies approved for EP-004: Next.js and react-dom (web); expo-router and its peers (mobile); React Native Testing Library, jest-expo and Jest (mobile tests); @axe-core/playwright (web accessibility checks).

## Architecture decisions (product owner, 2026-11-03)
- ADR-014 (application package for use cases) accepted: adds `packages/application` to the ADR-009 package set. Use cases live there, behind ports that data-access implements; the package is created with EP-008 (onboarding is its first use case; approved 2026-11-03).
- ADR-015 (client state and live local queries) accepted: commit change events from application, TanStack Query as the read cache (`networkMode: 'always'`, no optimistic ledger writes), sync outside React. `@tanstack/react-query` approved as a dependency, pinned in EP-008.

## Web storage decisions (product owner, 2026-11-03)
- The web app requests persistent storage once, at the end of onboarding (S01, EP-008), not on first page load (Firefox shows a permission prompt). The result feeds the EP-005 storage-health check and export reminder policy.
- New backlog item EP-031 (P0, R1): web PWA with manifest, offline service worker and install prompt. Installation makes a persistence grant more likely in Chromium and exempts iOS Home Screen apps from Safari's 7-day storage deletion. EP-025 now depends on it.
- No permanent web storage banner. EP-008 (S01, web only) shows a one-time notice that data lives only in this browser and can be erased (clearing browsing data, private windows, low storage), with "export regularly or turn on sync". It covers private windows without detecting them (ADR-010). S16 (EP-024) repeats it with the storage status: persistence granted or not, last export date. Conditional export reminders (EP-005 policy) stay as decided.

## Balance exclusion and FX display (product owner, 2026-11-03)
- ADR-002, ADR-006 and ADR-001 stay as accepted.
- Reporting rule for ADR-002: an entry counts in reports and budgets when `in_reports` is true AND (`affects_balance` is true OR the global setting includes balance-excluded entries, default include). Applies from EP-010 and EP-013.
- S04 (EP-010): turning on "exclude from balance" shows a hint that the transaction still counts in budgets and reports, with a link to the setting.
- FX labels: transfers show the recorded rate and its date, e.g. "Rate 3.75, recorded on 3 Nov 2026" (EP-030); combined multi-currency totals show "Estimate at your rate of 3.75 (set 3 Nov 2026)" (EP-012).

## Debt settlement display (product owner, 2026-11-03)
- ADR-004 stays as accepted: a repayment posts DEBT_REPAYMENT_OUT/IN with report_class NONE; it is never an expense or income, and never a transfer.
- EP-016: before posting, the settlement screen states the wallet effect, that it is not counted as income or expense, and the remaining debt, e.g. "Pay 200 SAR to <contact> from Cash. Cash balance goes down by 200 SAR. This isn't counted as an expense. Remaining debt: 300 SAR."

## Getting started (product owner, 2026-11-03)
- EP-008 (S01): onboarding ends by offering to create the first wallet (name such as "Cash", default currency, optional opening balance as an OPENING entry per ADR-002). The step can be skipped.
- EP-012 (S02): while there is no data, the dashboard shows a "Getting started" checklist instead of charts and totals: 1. Create a wallet (S07), 2. Log your first expense (S04), 3. Set a monthly budget (S09, optional); on web also 4. Export a backup. No "add categories" step, as defaults are seeded (EP-007).
- Each step's completion is derived from data (a non-deleted wallet exists; a posted, non-voided transaction exists; an active budget exists; an export was made), never stored as a flag. Only "checklist dismissed" is stored, as a setting. The checklist disappears when all steps are done or it is dismissed.

## Acceptance scenario OFFLINE-CHAOS-1 and test tooling (product owner, 2026-11-03)
- Offline part (EP-010, Android and web; Phase 2 exit gate): offline from the start, create a wallet with an opening balance, add 5 expenses, edit 2, void 1, force-close, reopen offline. Expected: ledger holds exactly 1 OPENING, 5 original postings, 3 REVERSAL (2 edits + 1 void) and 2 replacement postings; history shows 4 active and 1 voided transaction; balance = opening minus the 4 active (edited) amounts and equals the sum of ledger entries.
- Sync part (EP-021 done-when): reconnect and sync, plus the failure cases: app killed mid-push, network dropped mid-push, replay of an already-applied push (server answers IDEMPOTENCY_REPLAY, posts nothing), a second sync sends nothing, a second device pulls and matches entries and balances. The server's entry IDs and count equal the local ones after every retry.
- Full scenario on all supported platforms in EP-025. On web, reopening offline depends on EP-031.
- Mobile E2E uses Maestro (approved; pinned when first used in EP-010) against release builds.
- Sync and RLS tests run against the local Supabase stack (CLI in Docker), never a cloud project.

## EP-008 decisions (product owner, 2026-11-03)
- Android `allowBackup` is false: the database key lives in Keystore and is not backed up, so a restored database could not be decrypted. Backups are EP-028.
- `react-native-reanimated` and `react-native-worklets` (optional peers of expo-router) are excluded from Android autolinking until a screen needs them.
- New dependencies approved: `expo-secure-store` and `expo-crypto` (mobile), `@tanstack/react-query` (both apps), Maestro CLI (installed with its official installer into ~/.maestro).
- The profile gets an optional name (1-80 characters or null). The device-level app registry holds the device ID, active profile ID and the startup language; the profile's locale is the source of truth.

## EP-009 decisions (product owner, 2026-11-04)
- Opening-balance changes (ADR-002): ADJUSTMENT entries carry an adjustment kind, `reconcile` (the user enters the real balance) or `openingCorrection` (the user changes the opening balance). Entries without the field count as `reconcile`. A new `wallet.correctOpening` command posts the difference dated at the wallet's opening date; the opening balance shown is the OPENING entry plus its corrections.
- S06 shows one total per currency; the combined estimate in the base currency comes with EP-030 (manual rates).
- Wallets are reordered with Move up / Move down buttons (accessible, no drag library).
- Negative balances follow ADR-002: always allowed, with a visible warning; no per-wallet setting.

## EP-010 decisions (product owner, 2026-11-04)
- Deleting a transaction voids it (ADR-002: REVERSAL entries, the record stays as voided) after a confirmation dialog. No undo in R1.
- Mobile date and time use `@react-native-community/datetimepicker` (approved new dependency); web uses the browser's `datetime-local` input.
- Category is required for income and expenses and must match the type.
- Transfers between wallets in different currencies: the user enters the amount leaving the source wallet and the amount arriving in the destination wallet; both are authoritative (ADR-001). The rate is derived as destination / source in major units, rounded half away from zero to 6 decimal places, stored with the transfer and only displayed. This moves the cross-currency transfer form from EP-030 into EP-010; EP-030 keeps the manual rate table, entering a rate instead of a destination amount (AT-07), and combined estimates.
- The optional transfer fee (ADR-003) ships with EP-010: a linked expense in "Fees & charges" from the source wallet, in the source currency.

## Templates and recurring transactions (product owner, 2026-11-04)
Feature request "Transaction Templates and Recurring Transaction Management", reviewed against the blueprint (S12, S13, S20, FR-005, AC-04).
- D1: templates first (EP-015, extended); recurring transactions move from R2 to R1 at P1 (EP-018), after EP-011 and EP-012 so generated entries appear in history and on the dashboard.
- D2–D7: recorded in ADR-016 (accepted 2026-11-04): posting mode per rule, confirm-first by default; all missed occurrences posted on the next app open, dated on their scheduled dates, with a summary and a cap of 50 per rule (then confirm-first); a missing month day falls on the last day of the month; occurrences dated on their scheduled local date at 09:00 in the rule's zone; deterministic occurrence ids from (rule id, scheduled date); rule versions with an effective date for "future only" edits.
- D8: payee/merchant and tags are deferred; contacts (EP-016) serve as the payee. Tags need a separate decision.
- D9: an "Upcoming" view (7/30 days, overdue, expected income and expenses) ships as EP-032; reminders and a calendar view ship later as EP-033, after EP-031 (web notifications need the service worker) and with a new mobile dependency (expo-notifications) to approve then.
- EP-015 adds to S12/S13: "Save as template" on S04, "Add from template", duplicate a template, search, sort (recent use or name) and a type filter. Using a template never posts by itself and defaults to today's date.
- Recurring transfers between currencies are confirm-first only; the arriving amount is entered at confirmation.
- Sync of templates, rules and occurrences, and conflicts between devices, are designed now (deterministic ids) and built in EP-021/EP-022.

## Category hierarchy, dashboard and templates (product owner, 2026-11-04)
- ADR-017 (category hierarchy) accepted: two levels, one category id per transaction, roll-up totals without double counting, budget aggregation, archive and sync rules. Custom categories keep one name; the 21 built-in categories stay main categories; a subcategory may move to another main category with a warning.
- Order: EP-015 (hierarchy, S11, then templates) before EP-012.
- EP-012: "This week" starts on Sunday (a setting in S16 later). The web "Export a backup" checklist step waits until export exists (EP-027).
- A category in use can only be archived in R1; moving its transactions to another category is a later item.

## Budgets and statistics (product owner, 2026-11-04)
- EP-013 follows ADR-006: calendar-month budgets, no rollover, no wallet scope, one or more expense categories (subcategories included, ADR-017). A category is listed directly in only one active budget; a main-category budget plus a subcategory budget is allowed with a warning, and "total budgeted" skips a budget nested inside another's main categories. Status: on track below 80%, approaching from 80%, exceeded from 100% (thresholds become a setting in EP-024).
- Editing a budget's limit applies to past months too (no limit history in R1).
- EP-014: monthly average counts a partial month by its share of days; periods before the first entry or after today are not counted. CSV export of statistics waits for EP-027.

## Architecture foundation and future modules (product owner, 2026-11-05)
Reviewed the Architecture Readiness Assessment for asset, receipt, price, investment, card, family, debt, AI entry, event and tag modules. ADR-018 is accepted. ADR-019 to ADR-023 are approved in principle and stay proposed until a review of conflicts with accepted ADRs and of their migration implications is done. Accepted ADRs are not edited.
- Implementation order: EP-034; dashboard assessment (documents only); EP-035 and EP-036 after their plans are reviewed; EP-037; cloud sync; advanced modules; specialized dashboards alongside their modules.
- Capital movements stay visible in cash-flow reporting even though they are excluded from income and expense (ADR-019).
- Tags, family attribution, events, merchants, notes and attachments never cause ledger reversals or reposting (ADR-020).
- ADR-021 recognition: an ordinary expense financed through installments is recognized in full on the purchase date; installments reduce the liability; interest and financing charges are expenses. Capital assets are capital movements instead. Dashboards keep expenses, cash payments and outstanding obligations apart.
- A dashboard architecture (ten dashboards, indicators, framework, filters, reconciliation rules) is to be assessed and proposed, not implemented, before EP-035. Specialized dashboards ship only with their modules.
- Foundation before cloud sync: EP-034, EP-035, EP-036 and EP-037 approved. Advanced modules are not implemented yet.
- Asset and investment purchases are capital movements, separate from ordinary income and expenses (ADR-019).
- Installment purchases, principal repayments and interest are tracked separately. Expense recognition and budget treatment are documented in ADR-021 before implementation.
- Receipts across several categories use a transaction-group and allocation model that keeps one user-visible payment with several category allocations (ADR-022, superseding ADR-017 in part).
- Assets store the full value and an ownership percentage; the user's share is calculated (ADR-023).
- Merchant and Tag are separate entities (ADR-020). This replaces the deferral in D8 (2026-11-04).
- Category and metadata changes never reverse or repost ledger entries; conflicting category changes require resolution (ADR-020, superseding ADR-002 and ADR-007 in part).
- Gold starts with manually entered prices and weighted-average cost (ADR-023).
- Loan interest is an expense; principal repayments are debt settlements (ADR-021).

## Review of ADR-019 to ADR-023 and dashboards (product owner, 2026-11-05)
ADR-019 to ADR-024 hold these decisions and were accepted by the owner on 2026-11-05, replacing their earlier "approved in principle" status. EP-034 is approved and merged (PR #18).
- Financed purchases (ADR-021): direct amount changes and voids are blocked while repayments are active. Corrections use a confirmed, atomic command that keeps the audit history, shows the links between purchase, debt and repayments, and never lets principal go negative.
- Holdings in other currencies (ADR-023): one cost currency per holding; the original amount and currency are kept, with an explicit rate and date when conversion is needed. A missing rate is never inferred. Cost stays separate from market value, with realized and unrealized gains and partial sales. Manual rates and prices first; automatic pricing may be considered later.
- Older apps and allocated receipts (ADR-022): read-only; balances stay correct; records are never lost or silently left out, as reports show they may be incomplete and ask the user to update. The warning ships in EP-049, before sync.
- Savings (ADR-024): the primary metric is operating savings (operating income minus operating expenses). Net cash flow, investment contributions, asset acquisitions, debt principal repayments, available cash and net worth stay separate, with shared definitions on every platform.
- R1 scope: EP-049 to EP-052, subject to the assessment in docs/architecture/dashboard-architecture.md. EP-053 is evaluated after them and joins R1 only if low risk, not delaying sync, and passing its tests. No specialized dashboards in R1.
- Screen ids: S01 to S20 stay; new dashboards use S21 onward (docs/architecture/screen-inventory.md).
- Balances, per currency unless an explicit rate is available, with labels that name each figure:
  - Available cash: active cash and bank wallets, and active `other` wallets only when explicitly classified as accessible; excludes credit, investment, archived and deleted wallets and restricted or unavailable balances. Until that classification exists, `other` wallets are left out, never inferred.
  - Total wallet holdings: active and archived wallets, showing available funds, restricted funds, investment positions and liabilities distinctly, with no credit limits added and investment wallets counted once.
  - Net worth: owned assets and financial holdings minus outstanding liabilities, with no double-counting between wallets, investments, assets and debts.
- The wallet refresh race gets a separate small fix before EP-035: no conflicting actions while wallet data refreshes, and stale records refresh before consequential actions. Version checks stay; a conflict shows a clear message with a reload; a failed action changes no balance or status; web and mobile behave alike.
- EP-037 also measures the SQLite read and parse EP-034 added to saves, plus dashboard load, filtering, drill-down, refresh and indexed against full-table lookups. No stored summaries or caches without evidence.

- `includeInAvailableCash` is the planned classification for `other` wallets. It is decided in the EP-051 plan after reviewing compatibility and sync, as an optional field on the wallet record whose absence means "not included". Being optional, it needs no migration or rewrite of existing records (ADR-018). No field is added before that review.
- Web export reminder (EP-035): movements count. The counter counts unique financial records (transactions, transfers and movements), not ledger postings, and reversals and retries do not add to it. A transfer and its fee count once. The stored count is not recalculated for historical data.
- S07 history (EP-035): movements show descriptive labels in English and Arabic, such as Asset purchase, Asset sale, Loan received, Loan repayment, Investment purchase and Investment sale, with no link until their modules exist.
- Order: PR #19; wallet refresh race fix in its own PR; EP-035; EP-036 plan; EP-037; dashboard foundation; sync. Implementation PRs are merged only with explicit owner approval.

## Feature verification decisions (product owner, 2026-11-05)
Sections 1 to 18 were verified against the code. The full record is the Master Feature Catalog (docs/product/), a draft until the owner approves it as the requirements baseline.
- **Refunds (ADR-025, EP-063, P0, R1).** Linked, unlinked and transfer-fee refunds; never income. Net expenses may be negative: gross, refunds and net are shown apart, displayed budget utilization stops at 0%, and amounts are not altered. An unlinked refund needs wallet, category, amount and date, and can be linked later without posting. A transfer cannot be voided while active fee refunds exist, except through a confirmed atomic reversal. Not to be implemented until its plan is approved.
- **Credit wallets (ADR-026, EP-064).** A negative credit wallet shows "Amount owed", not a warning. `isRestricted` and `isInvestment` join `includeInAvailableCash` as optional wallet fields.
- **Recurring before sync (ADR-027).** EP-018 comes before EP-019, and recurring rules, versions and occurrences are in the first cloud schema. Generated postings derive their idempotency key and ledger entry ids from the occurrence id. A rule may hold a `sourceTemplateId` but copies its defaults.
- **People and shares (ADR-028, proposed).** One `people` entity with contextual roles. `record_links` holds percentage or fixed-amount shares from EP-036, with family screens in R2.
- **AI insights (ADR-034, proposed).** Factual summaries only: no personalized investment advice, and AI never posts by itself.
- **Scope added to R2,** in existing items where possible: asset income, profitability, photos, named co-owners and damage; early repayment, schedule adjustments, debt reminders and overdue notices; gold karat, weight and performance history; bank metadata, card terms and limits (non-sensitive metadata only); member budgets and amount shares; event participants and history; merchant notes; duplicate receipt warnings; AI category suggestions; price trends, lowest prices and unit normalization.
- **Older requests:** Excel export (EP-066), automatic backup to the user's own Google Drive or iCloud (EP-067) and pause until a date (EP-033) are approved for R2. Small-business or project workspaces (from the 2026-10-25 SRS) stay Proposed, pending decision, Future, with no backlog item.
- **R1 order:** EP-035; EP-064; EP-036; EP-063; EP-037; EP-018; EP-032; EP-049; EP-050 and EP-052; EP-051; evaluate EP-053; EP-030, EP-024, EP-027, EP-028, EP-031; EP-019 to EP-022; EP-023; EP-025; EP-026. Items keep their stated dependencies.
- **Releases.** The repository's approved releases stand, and AI and product features stay R2 (P2), not Future. Differences from the owner's suggested grouping are flagged in the catalog.
- **Technical Specification v1.1** is not in the repository, its history, or the project folder. ADR-001 to ADR-009 cite it as their source but state their decisions in full, and later documents supersede it, so it is recorded as a missing reference and blocks nothing. It is not to be reconstructed. The owner may supply it.
- **Shareable catalog:** Markdown, HTML and PDF in the PR, plus a private claude.ai page. GitHub Pages is not used.

## Design system and UI audit (product owner request, 2026-11-05)
The owner asked for a Design System and UI/UX module and four documents (docs/design/). No application code changes, and no redesign. ADR-035 is proposed: tokens stay in `packages/ui`; one component contract, built natively on each platform; no new UI framework; automated layout guards; no accessibility compliance claimed without an audit.
- The audit found web defects, measured in Chromium: amounts overflow tiles on S02 and S10, the selected option is invisible on S01, S04, S11 and S13, pages scroll sideways at 400 px, some links ignore tokens, and developer ids show on More and placeholders.
- **EP-069 is approved as a high-priority R1 task,** immediately after EP-035, subject to EP-035's verification and merge and any critical financial correctness dependency. It covers D1, D2, D3, D4 and D6, in its own PR, with before and after screenshots, regression tests and a defect-to-test mapping. It stays separate from financial-domain changes. Passing axe is not proof of accessibility.
- **Work before sync is limited to essential R1 needs** (EP-070 to EP-072, with the rest in EP-074, R2). No new UI framework, no wholesale redesign. No sync item depends on a design item. The classification is in docs/design/UI-UX-GAP-ANALYSIS.md.
- **ADR-035 is approved in principle** and stays Proposed until the owner accepts its text.
- **PR #21 merging does not approve the catalog as the requirements baseline,** which is a separate decision. The private review page stays private, and shows its version and commit.
- **Future application-code PRs merge only with the owner's approval.**
- R1 order: EP-035; EP-069; EP-064; EP-036; EP-063; EP-037; EP-018; EP-032; EP-049; EP-070 R1 part; EP-050 and EP-052; EP-051; evaluate EP-053; EP-030, EP-024, EP-027, EP-028, EP-031; EP-019 to EP-022; EP-023; EP-025; EP-026. The R1 parts of EP-071 and EP-072 run alongside, and do not hold up sync.

## Full approval and living catalog (product owner, 2026-11-05)
- **ADR-035 accepted.**
- **EP-069 plan approved.** It follows EP-035, in a separate PR, merged only with the owner's approval. Testing covers Chromium, Firefox, WebKit and Android, Arabic and English, narrow screens, and large positive and negative amounts.
- **EP-036 decisions approved:** a validated, extensible registry of link types; a save with no changes does nothing (no ledger entry, reversal, version or timestamp change, or audit event); genuine metadata edits show "Edited", repost nothing, and update category reports and budgets. Modification history is kept in an append-only `record_revisions` table, added in EP-036 (OD-40), with no effect on money.
- **Master Feature Catalog approved as requirements baseline v1.0,** 184 features, after final consistency verification. It does not mark anything as built, and does not accept open decisions or the rules in proposed ADR-028 to ADR-034. Draft 0.2 is kept in docs/product/archive/.
- **Living catalog, mandatory.** Whenever a feature is added, implemented, modified, tested, merged, deferred, removed or reclassified, or an ADR affects it, update the catalog (Markdown, with HTML and PDF generated from it), traceability, backlog and roadmap, ADR and decision records, screen inventory, design documents and test status, in the same PR where practical. Implemented means merged with required tests passed. Distinguish local branch, open PR and `main`. Record the commit and date, and keep totals consistent.
- **Review page.** https://claude.ai/artifact/K8uyT73aX99953a7wH4k67 stays private and is the owner's main review interface. It does not update by itself: it is republished by hand after relevant merges and shows its source commit. No public publishing without approval.
- **Project Progress Dashboard** added to the report, from repository evidence and with no estimated percentages.
- **Approved sequence, replacing earlier orders:** EP-035; EP-069; EP-036; EP-063; EP-064; EP-037; EP-018 and EP-032; EP-049 to EP-052; remaining R1 and cloud sync, by validated dependencies; R2. Reassess when dependencies or critical defects require it.

## EP-036 implementation notes (2026-11-06)
Choices made within the approved plan; the owner reviews them with the PR.
- A mixed edit also adds a `record_revisions` row with its earlier category and metadata values, because "each genuine change adds one row" (OD-40) would otherwise lose them. A ledger-only edit adds none.
- S04 keeps the stored time when the date field is untouched. The form holds minutes only, so without this every save of a record dated to the second would look like a ledger change.
- Repeating a save finds its change already there and commits nothing, or replays its idempotency key. A stale form whose values equal the current record is treated as nothing to save, not a conflict.
- `transaction.annotate` checks a new category in the repository (exists, active, same kind). A record's existing category is not rechecked, so a note can change after its category is archived.
- `origin` is on transactions only, as ADR-020 says. Transfers and their fees have none.
- S04 still rejects a note edit on a record in an archived wallet, as it did before, even though an annotate posts nothing. The owner decided on 2026-11-06 to allow it; see below.

## After EP-036 (product owner, 2026-11-06)
- EP-036 merged knowing that 2 of 3 full web E2E runs each had one Firefox failure, in different tests, with the cause not established (docs/ep-036/verification.md). If they recur, run the full suite on `main` to compare.
- A category, note or priority edit is allowed on a record in an archived wallet, because it posts nothing. A ledger field change there stays rejected. Built in EP-076.
- The Android S04 keyboard defect gets its own R1 item, EP-075. It predates EP-036.
- Order: EP-075 and EP-076 come before EP-063, in separate PRs, each with an approved plan. The rest of the approved sequence is unchanged.

## EP-075 and EP-076 (product owner, 2026-11-06)
- Built in one PR, with UI tests for the happy path only. The rejections and the safeguards below are tested in the application tests.
- A record in an archived wallet can still move to an active wallet. The move uses the existing revise: the archived wallet receives only the reversal and accepts no new ordinary entries, and nothing else changes unless the form asks for it. A retry posts nothing more.

Choices made within that approval; the owner reviews them with the PR.
- A transfer with both wallets archived cannot move one side, as the replacement would still post to the other.
- The audit record of a move is the ledger: the original rows stay, with a REVERSAL in the old wallet, a replacement in the new one and a higher record version. A move with no category or metadata change adds no `record_revisions` row (OD-40 holds category and metadata values only).
- The rejection shows next to Save, not at the wallet field, which can be off screen.

## Wallet history and currency moves (product owner, 2026-11-06)
Approved before EP-063, as EP-077 and EP-078, added to PR #27.
- **Wallet deletion (EP-077).** Wallet use comes from financial history, not only from current records: original transactions, transfers, reversals and other ledger rows. A wallet with history can be archived, not deleted. Web and mobile share the rule through the repository.
- **Currency moves (EP-078).** No existing transaction moves directly to a wallet in another currency, whether the wallets are active or archived. The move is rejected before anything is written, with a localized message. No automatic conversion. To change currency, the user deletes the entry and adds a new one.

Choices made within that approval; the owner reviews them with the PR.
- A wallet's own OPENING and ADJUSTMENT entries still do not count as use, as decided for EP-007. An entry type from a newer app version does.
- The currency rule also covers both sides of a transfer and movements, in the application and as a domain check. A cross-currency transfer can still change wallet within the same two currencies.

## Transaction date and category review (product owner, 2026-11-06)
- EP-079 to EP-082 approved, in separate PRs, before EP-063, with EP-080 first.
- Date (EP-079): one "Transaction date" field keeping date and time; Created, Updated and sync move into a collapsible Audit information section on S05; Edited stays visible; no schema change.
- Starter subcategories (EP-081): under existing main categories, for new profiles only; existing profiles are never reset or changed. ADR-036 records this and is finalized before EP-081 is built.
- Built-in categories may become subcategories (EP-081): two levels and no cycles; ids, references and the ledger unchanged; confirmation when historical reports regroup.
- Parent-only transactions stay allowed (ADR-017). Subcategories stay optional.
- Category search is in R1 as a simple S04 search (EP-080), not the EP-074 CategoryPicker.
- For these items the Master Feature Catalog, its HTML and PDF and the review page are not updated, by the owner's instruction, to save tokens. The catalog lags until the owner asks for an update.

Choices made within that approval; the owner reviews them with the PR.
- The S04 path uses the separator already used elsewhere ("Transport › Parking"), and shows only when a subcategory is chosen.
- S11 search also matches a built-in category's name in the other language.
- The count reads "Subcategories: 3" to avoid plural rules (Hermes lacks `Intl.PluralRules`).

## Category move confirmation (product owner, 2026-11-06)
- A move asks for confirmation only when a transaction or a budget names the category; otherwise it saves at once (ADR-036).

Choices made within that approval; the owner reviews them with the PR.
- Voided transactions and archived budgets count as naming it. Templates do not.
- Mobile uses a native dialog, because a warning in the long form pushed Save off screen. Web shows the warning next to Save.

## EP-063 plan and core choices (product owner, 2026-11-06)
The plan in docs/architecture/ep-063-plan.md is approved: two PRs in turn. A refund is entered from a Refund choice on S04 or from S05, as a variant of S04. It defaults to the original's wallet, and any active wallet is allowed; a revise cannot change the wallet's currency. An expense cannot be dated after its earliest active refund. S02, S08 and S10 show Gross and Refunds lines only when refunds exist. S10 shows a negative category's amount but leaves it out of share bars. Only generated catalog counts are refreshed.

Choices made within that approval; the owner reviews them with the PR.
- The ledger never works out an amount from a rate. Across currencies it needs the applied amount, and stores any rate for display; the form computes the second amount (PR B), as with transfers.
- Refund dates compare by local date, so a refund on the original's day is allowed.
- A revise keeps the link as it is; only `refund.link` changes it. Nothing unlinks a refund.
- A rate within one currency is rejected.
- `refund.link` adds no `record_revisions` row, as that table covers transactions and transfers. The refund's version rises, but its earlier category is not kept. The owner confirmed this on 2026-11-06: the earlier category cannot be recovered after linking, and no shape change is made for it.
- A linked refund whose original is not available locally cannot count under a category. It can only happen with sync, and EP-049's incomplete-report warning covers it.- PR B: S05 also offers Refund on a transfer's fee, which ADR-025 allows. Refund form amounts are not prefilled; the refundable amount is shown.
- PR B: a refund's note or category edit reverses and reposts its entry, because ADR-025 provides only `refund.revise`, while ADR-020 says metadata edits repost nothing. Balances do not change. An unchanged save commits nothing. The owner confirmed on 2026-11-06 to leave this for now; changing it needs a refund annotate command, as its own small item.
- PR B: S03 gets a Refund type in S19. An expense figure on S02, S08 or S10 drills down to expenses and refunds once refunds exist, so the list reconciles with the net figure.
- PR B: S03 day totals show expenses and refunds apart, using applied amounts. A row shows the cash in the wallet's currency.
- PR B: across currencies the rate means original-currency units per one wallet-currency unit, as with transfers. Typed amounts win over a rate, and a typed rate is stored as typed.
- PR B: the link list offers the newest 100 eligible expenses, not a search.
- PR B: a profile with a refund but no expense still shows the S02 Getting started checklist, as its step reads transactions only. The owner confirmed this on 2026-11-06.
- PR B: on a phone narrower than 480 px, the four S04 type choices take two rows; the S04 visual baseline changed for this.

## S11 compact tree and EP-063 (product owner, 2026-11-06)
- EP-083 approved: S11 becomes a compact tree on web and Android, in its own PR. This changes EP-080's groups open by default: groups start closed, with the count on each row.
- Icons: an outline folder on main categories and `↳` on subcategories, or the user's chosen icon. No icon dependency (EP-073) and no change to stored data.
- A category with no subcategories shows `(0)` and no chevron. Rows stay at 44 dp or more, and the seed data does not change.
- The row menu holds Add subcategory, Edit, Move up, Move down, Move to, Archive or Restore, and Delete, by the existing rules. Move to opens the existing editor, with its ADR-036 confirmation.
- EP-063 plan approved: two PRs in turn, financial core and then screens. A refund is entered from a Refund choice on S04 or from S05, as a variant of S04. It defaults to the original's wallet, and any active wallet is allowed; a revise cannot change the wallet's currency. An expense cannot be dated after its earliest active refund. S02, S08 and S10 show Gross and Refunds lines only when refunds exist. S10 shows a negative category's amount but leaves it out of share bars. Only generated catalog counts are refreshed.

Choices made within that approval; the owner reviews them with the PR.
- The Android row menu is a native modal sheet; web uses a small panel at the row's inline end that closes on an outside click or Escape.
- Each action closes the menu, on Android as already on web.
- On Android the count sits just before the menu, not beside the name: a row name sized to its text lost its last word in Arabic ("السكن والإيجار"), on this emulator. Web keeps it beside the name.

## EP-064 credit wallets (product owner, 2026-11-06)
The plan is approved, with these rules that ADR-026 leaves open.
- A credit wallet at exactly zero shows the plain "Balance" label.
- Archived credit wallets count in the S06 "Amount owed" line, as S06 totals include them. Deleted wallets do not.
- "Amount owed" adds only credit wallets below zero, so one card's credit balance does not hide another's debt. A currency whose credit wallets owe nothing shows 0.00.

Choices made within that approval; the owner reviews them with the PR.
- Forms that take a credit wallet's balance (new wallet, Adjust balance, Change opening balance) add a hint: enter an amount owed as a negative number. Without it, typing the shown 300 would turn 300 owed into 300 of credit. Entry stays signed, and no stored value changes.
- S07 history rows and "balance after" stay signed, so they still add up to the ledger.

## EP-037 performance baseline (product owner, 2026-11-06)
The plan is approved: PR A adds the benchmark, indexed lookups and a baseline, then stops so the owner can review the numbers. Scoped ledger loading (PR B) follows only if a target is missed, with its own plan.
- **Reminder, real phone test before release.** EP-037's Android numbers are from an emulator, labelled emulator-only, and do not prove the blueprint targets. The owner will test on their Xiaomi "11 Pro" before release: raise this when EP-025 or EP-026 is planned. The exact model needs confirming in Settings, About phone: a Redmi Note 11 Pro is mid-range and a good check, while a Mi 11 Pro is a flagship, so passing on it would not prove the target. The benchmark build replaces any Expense Planner install on that phone.

Choices made within that approval; the owner reviews them with the PR.
- A wallet's "in use" check reads only its history entries, because every record posts entries in the same commit.
- Category "in use" stays a full scan, as an index needs a migration and this PR adds none.
- The benchmark seed lives in `packages/data-access/src/testing`, as `packages/test-fixtures` does not exist.
- The Android benchmark route is removed from normal bundles at build time, not only hidden at run time.

## EP-037 scoped loading (product owner, 2026-11-07)
PR #36 (PR A) merged. The plan for scoped loading is approved.
- ADR-037 (daily wallet totals) accepted, text included.
- The blueprint's targets apply to Android at 50,000 entries, on target hardware. Web and 10,000-entry figures are reported as extra evidence and do not block EP-037.
- Two PRs in turn, with a stop after each: PR B (daily totals and screen reads), then PR C (scoped saves).

Choices made within that approval; the owner reviews them with the PR.
- The migration only creates an empty table. The first read fills it, in one transaction, instead of the migration doing so as planned. A crash cannot leave partial totals, both adapters share one path, and a read also rebuilds totals that have fallen behind the ledger.
- The benchmark seed now puts about 90% of ordinary records in one wallet, the hard case. S07 and wallet lookups are not comparable with PR A.
- PR C: a save reads its records inside its commit transaction, so the reload on a stale ledger is no longer needed for saves. `LedgerStore.load` and `apply` stay for tests and the benchmark seed.
- PR C: a transfer's fee is found by the transfer's date, as S05 already does, because a posted fee always carries it (ADR-003).
- PR C: comparison with the full ledger is a test-only option, not run in the app.

## EP-018 recurring transactions (product owner, 2026-11-07)
The plan in docs/architecture/ep-018-plan.md is approved with decisions D1 to D9 as recommended: two PRs in turn, the financial core and then the S20 screens.
- D1: a skipped occurrence counts toward an occurrence count; dates inside a pause do not.
- D2: an occurrence is due once its scheduled date at its time (09:00 by default) has passed in the rule's zone.
- D3: an automatic occurrence that cannot post (wallet archived or deleted, category archived) waits as pending with a reason, and the user picks a replacement at confirmation.
- D4: stopping or deleting a rule cancels its pending occurrences; posted transactions are never touched.
- D5: an edit may change the schedule, which then counts from the edit date.
- D6: each rule has a time, 09:00 by default, editable.
- D7: a voided generated transaction keeps its occurrence posted; it is never generated again.
- D8: catch-up runs when the app opens or returns to the foreground, and every 5 minutes while open.
- D9: S02 shows a dismissible notice after a catch-up, linking to S20, which sits under More.

Choices made within that approval (PR A); the owner reviews them with the PR.
- An edit applies from today or a later date ("future only"); an earlier date is rejected.
- A pending occurrence holds no values: confirmation reads the version in force on its scheduled date, so an edit from a date also changes pending occurrences from that date.
- Resuming skips every date scheduled at or before the moment of resuming, so resuming at 15:00 does not generate that day's 09:00 occurrence.
- "Edit next occurrence" creates the next date early as pending, even on an automatic rule. A pending occurrence can be confirmed only once it is due.
- Confirmation may change the values and the date. The occurrence and its ids stay tied to the scheduled date.
- A rule for a transfer between currencies stores no arriving amount; it is entered at each confirmation.
- An occurrence count covers the whole rule, across versions.
- Duplicate starts today, or at the rule's own start if that is later, and keeps the title, mode and source template.
- A generated transfer has no `origin` (ADR-020 puts it on transactions only); its occurrence records what it posted.
- When the ledger rejects an automatic posting, the occurrence waits with the reason `rejected`.
- The first catch-up after a long absence creates every missed confirm-first occurrence at once: 20 daily rules after a year make 7,320 pending occurrences in about 4.4 s on Node (SQLite in memory); later catch-ups take about 5 ms.

## Batching and EP-018 PR B (product owner, 2026-11-07)
- Remaining R1 work runs in batches, one plan each, still approved before coding: 1) EP-018 PR B and EP-032; 2) EP-070 to EP-072; 3) EP-049 to EP-052, with EP-053 evaluated at the end; 4) EP-030, EP-024 and EP-031; 5) EP-027 and EP-028. Batches 1 to 4 are one PR each; batch 5 and sync (EP-019 to EP-022) keep one PR per item. EP-023, EP-025 and EP-026 stay on their own.
- Per batch: one full web E2E run plus the affected Maestro flows, one hands-on test by the owner at the end, and one catalog update at the merge.
- Batch 1 outline approved: S20 under More, the S02 notice in memory only, "Waiting for you" at the top of S20, an edit applying from today by default; Upcoming capped at 366 days, a transfer between currencies shown with its leaving amount only, no "Make recurring" on a refund.

Choices made within that approval; the owner reviews them with the PR.
- Upcoming is a tab of S20. Its expected totals include the overdue dates, and leave transfers out.
- Confirming on S04 keeps the scheduled time unless the date field is changed, and the rule's type cannot change. A wallet or category that is archived or deleted is left empty to be chosen, as with templates.
- A changed start date resets the weekday, day and month to the new date's, as choosing a frequency does.
- "Make recurring" on S04 hands the unsaved form to the editor in memory only; after a reload the editor starts empty. The rule's time is 09:00 by default, not the entry's time.
- An edit cannot change the rule's type.

## Batch 2 plan: EP-070 to EP-072 (product owner, 2026-11-07)
The plan in docs/architecture/batch-2-plan.md is approved with D1 to D4 as recommended, in one PR.
- D1: category colours keep their stored values; every swatch gets a 1 px outline in the text colour, which the contrast test checks.
- D2: Android confirmations keep `Alert.alert`.
- D3: the 720 px content column stays for R1; a wider layout comes with EP-050 or EP-074.
- D4: no success feedback in this batch.

## Batch 2 implementation notes (2026-11-07)
Choices made within that approval; the owner reviews them with the PR.
- `link` is #1A56C4 light and #8DB6FF dark; `disabled` is #757E8A light and #7D8794 dark, at least 3:1 on every surface. Disabled buttons, choices and menu items use it instead of opacity. Links move from the primary teal to `link` blue.
- `ConfirmDialog` is a native modal `<dialog>` with `role="alertdialog"`. The browser makes the page inert rather than wrapping Tab, so focus can leave only for the browser's own controls. Focus starts on Cancel.
- The two-step deletes that were already inline cards (S05, S07) stay as they are; only the 4 `window.confirm` calls changed.
- Focus on errors moves to the first field marked invalid after a failed save on S04, the refund form, S09, S13, S20 and the wallet forms. Android announces every alert (`AlertText`, `Field` and `ErrorText` errors, and `ScreenError`) when it appears.
- Android had 16 screen errors as well; all 16 get Retry.
- The new 24 px target check counts a checkbox together with its label, and skips links inside text (WCAG 2.5.8).
- The not-found test skips WebKit, which drops storage on a full page load here.

## Batch 3 plan: EP-049 to EP-052 (product owner, 2026-11-07)
The plan in docs/architecture/batch-3-plan.md is approved with D1 to D5 as recommended, in one PR; EP-053 is evaluated at the end, not built.
- D1: `includeInAvailableCash` (for `other` wallets) and `isRestricted` (cash, bank and `other`) are added now as optional wallet fields, absent meaning false, set on the S07 edit form. No migration and no `schemaVersion` change (ADR-018, ADR-026); they never post or change a balance. `isInvestment` waits for EP-043.
- D2: the new S02 indicators go below today's content: Balances (as of today), Savings (the S02 period), Budgets this month (current month).
- D3: the incomplete-report notice shows at the top of S02, S08 and S10 while such records exist, not dismissible; not on S03.
- D4: an S10 average outside the safe integer range shows "Too large to show"; totals are unchanged.
- D5: S19 gains a currency choice.

## Batch 3 implementation notes (2026-11-07)
Choices made within that approval; the owner reviews them with the PR.
- The incomplete-report count covers transactions and refunds from a newer app version, and transactions of a kind this app does not know. Ledger entries of an unknown source are not counted yet: balances already include them (ADR-018), and they can only arrive through sync, so the count for them comes with EP-021's holding table.
- The Budgets this month widget reads the current month on its own, so it shows the same figure as S08 whatever period S02 shows. When S02 already shows the current month, the data is read once.
- S02 keeps its "No income or expenses" text and "See transactions" link between the existing widgets and the new ones, so today's content is unchanged (D2).
- Net cash flow on S02 is the closing minus the opening balance for the period, so a wallet opened in the period counts its opening balance; the hint says it includes transfers and adjustments. Operating savings leaves them out (ADR-024).
- S19 shows the currency choice only when the profile has wallets in more than one currency, or a currency is already chosen. Drill-downs from S02, S08 and S10 carry their currency, so the list matches the figure.
- An `other` wallet left unclassified never counts as available cash; a restricted wallet stays in total wallet holdings and shows on its own Restricted line, only when one exists.

## Batch 4 plan: EP-030, EP-024 and EP-031 (product owner, 2026-11-08)
The plan in docs/architecture/batch-4-plan.md is approved with D1 to D9 as recommended, in one PR. ADR-038 (manual exchange-rate table) was proposed with it and accepted the same day.
- D1: one rate per currency pair, no history; editing replaces the value and its date; rates for an earlier base currency are kept and not used.
- D2: "Enter rate" on a transfer between currencies works out the arriving amount; the typed rate is saved as typed; the table also gives the opposite direction, rounded to 6 decimal places.
- D3: the combined estimate is on S06 only for now.
- D4: only the budget "approaching" threshold changes (50% to 95%, steps of 5, default 80%); "exceeded" stays at 100%.
- D5: start of week is Saturday, Sunday or Monday (default Sunday) and changes only S02's "This week".
- D6: date format is left out of R1; dates follow the language. The catalog version goes up.
- D7: Reset data erases this device's profile database, its key and the app registry, after a checkbox and a separate Erase; signing out never runs it; "Export first" comes with EP-027.
- D8: the S16 export rows, "data export validated" and the web export reminder banner move to EP-027.
- D9: EP-053 moves to R2, after EP-021.

## Batch 4 implementation notes (2026-11-08)
Choices made within that approval; the owner reviews them with the PR.
- Report settings are read on every report load, from the settings table, so S02, S03 day totals, S08 and S10 always agree. A change of setting, rate or base currency refreshes every screen.
- New rates are quoted in the base currency, dated today in the profile's time zone; "03.750" is saved as "3.75". At most 9 whole digits and 6 decimals.
- An edited transfer whose rate was typed keeps that rate in its form, so an unchanged save posts nothing. A transfer saved from two amounts opens with no typed rate.
- The S06 estimate converts each currency's total once and then adds; when a total is too large to add safely, no estimate is shown.
- The theme is a device choice, kept in the app registry with the startup language, not in the profile. Web applies it before the first paint; Android uses `Appearance.setColorScheme`.
- Reset data also clears the device id, so the next start is a new device. An Arabic layout restarts into English after a reset (ADR-013).
- The temporary language switch left More; the `LanguageSwitch` component on web was removed, and Android's now sits in S16.
- The S04 hint for "Exclude from balance" links to the setting.
- The web service worker is registered only in production builds. It caches every file of the build and answers same-origin requests from that cache, ignoring the query string. It never takes over by itself: "Reload" activates it and every open tab reloads.
- Playwright blocks service workers except in the PWA spec, so the other specs keep their routing. Playwright routes a worker's own requests only in Chromium, and its update check not at all, so the update test uses a real local server.
- Storage status on S16 reads the browser's answer without asking again; the request stays at the end of onboarding (2026-11-03).

## Batch 4 review (product owner, 2026-11-08)
- ADR-038 (manual exchange-rate table) accepted.
- The Batch 4 implementation notes are agreed, including: the theme is a device choice, not a profile setting; Reset data also clears the device id.

## Batch 5 plan: EP-027 and EP-028 (product owner, 2026-11-08)
The plan in docs/architecture/batch-5-plan.md is approved with D1 to D6 as recommended: two PRs, EP-027 first.
- D1: a CSV round trip into an empty profile gives the same wallets, live records, values and balances; voided records and earlier edits are exported, not re-imported. The backup is the exact copy.
- D2: missing wallets are created in the file's currency with their opening row; missing categories are created by path; both are listed in the preview.
- D3: statistics CSV (S10) stays out of R1.
- D4: new dependencies approved: `expo-file-system`, `expo-sharing`, `expo-document-picker` (Android); `@noble/ciphers`, `@noble/hashes` (both platforms).
- D5: backup format version 1 has no attachments; a later version adds them with EP-017 (OD-19).
- D6: a restore replaces all data on the device; it never merges.

## EP-027 implementation notes (2026-11-08)
Choices made within the Batch 5 approval; the owner reviews them with the PR.
- The web S02 step "Export a backup" is optional, like the budget step. As a required step it kept "Getting started" on screen, and the S02 figures hidden, until a first export. The export reminder covers a web user who never exports.
- An export is recorded when the file is made: on Android, cancelling the share sheet still counts as an export.
- A row whose original expense is missing (a refund) is reported by line after the import, and the other rows are imported.
- A duplicate imported anyway gets an id of its own, so it is a new record rather than a replay.
- Rows without a time are placed at 12:00 local time on their date.

## EP-028 key derivation (product owner, 2026-11-08)
- PBKDF2-SHA256 in pure JavaScript (`@noble/hashes`) took 38 s for 200,000 iterations on Hermes (Android emulator), to create or to open a backup. New backups use 600,000 iterations, and each platform derives the key natively: WebCrypto on web, and `react-native-quick-crypto` on Android. New Android dependencies approved: `react-native-quick-crypto` 1.1.8, with its peers `react-native-nitro-modules` 0.37.1 and `react-native-quick-base64` 3.0.1. On the emulator 600,000 iterations take about 0.3 s.
- This replaces "the same library on web and Android" in the Batch 5 plan: any correct PBKDF2 gives the same key, so a file opens on either platform. `@noble/ciphers` still does AES-256-GCM on both; `@noble/hashes` stays as the fallback.

Choices made within the Batch 5 approval; the owner reviews them with the PR.
- The file is JSON: a readable header (marker, format, `DATA_FORMAT`, each table's schema version, creation date, key derivation and its salt, and the cipher's nonce) authenticated with the encrypted body, so a changed header fails like a wrong passphrase. Its iteration count must be between 10,000 and 5,000,000, so a crafted file cannot hang the app.
- An older app refuses a newer file from its header, before asking for the key's work (ADR-018).
- Restoring writes every table in one transaction; a failure leaves the device as it was. Daily wallet totals are not in the file and are rebuilt on the first read (ADR-037).
- A backup of this device's profile replaces it in place; a backup of another profile is written as a new database, made active, and the old one is erased. The device id stays.
- S01 offers "Restore from a backup" on its first step, with no checkbox, as there is nothing to replace. S16 asks for the checkbox first (D6).
- Android saves the file to the app's cache and opens the share sheet, as the CSV export does.

## EP-019 and EP-020 plan (product owner, 2026-11-10)
The plan in docs/architecture/ep-019-plan.md (EP-019 revision 2 and EP-020, E1 to E6) is approved: one plan, two PRs in turn, local Supabase stack only.
- EP-019: financial tables are read-only for clients; writes come through the EP-021 push function (ADR-007). No physical deletes; a version trigger returns VERSION_CONFLICT; `server_seq` on every table; account deletion only through `purge_owner`.
- New dev dependencies approved: `supabase` CLI 3.0.0 and `@supabase/supabase-js` 2.119.0, pinned; the first `supabase start` may pull the Supabase Docker images.
- EP-020: email one-time code sign-in (E1); link cases A to D, with no merge of two different profiles in R1 (E2); sign-out keeps local data (E3); delete cloud data removes only the cloud rows and account (E4); session kept out of backups and exports (E5); no Supabase request before sign-in (E6). `@supabase/supabase-js` 2.119.0 approved as a runtime dependency of the apps and data-access.
- AT-04 in full moves to EP-021's done-when; EP-020 passes AT-10 and the opt-in part of AT-04.

## EP-020 decisions (product owner, 2026-11-12)
- S01 sign-in with an empty account signs out at once, with a message to set up the device and then link it in Settings, Cloud and sync.
- An adopted profile (case C or D) may have no categories until sync (EP-021). The app says the account's data hasn't arrived yet (S02, S04, S11) and blocks category creation until then, so no duplicate of a cloud category is made. Category-dependent records can't be made meanwhile; wallets and other local use keep working.
- Concurrent linking: the first profile committed for an account wins, enforced on the server (one active profile per account). The other device is told to choose again (case C or D); nothing is picked or overwritten silently.
- Replacing this device's data (case D) needs a completed and verified backup: the app makes the encrypted backup, reopens it and checks that it holds exactly the current data. A checkbox alone is not enough; a change after the backup needs a new one.
- Ownership is enforced on the server for linking, profile changes and cloud-data deletion, and tested on the local stack.
- Sync stays off until EP-021 is built and verified. Only "Link this device" uploads, and only the profile row.
- The More placeholder routes are removed, S17 being the last placeholder (approved 2026-11-12).

Choices made within that approval; the owner reviews them with the PR.
- The sign-in email carries the 6-digit code (`supabase/templates/sign-in-code.html`, English and Arabic), because the stack's default email had only a link. Production email and region stay with ADR-008's review.
- The link and session are kept in the profile's database under device-only `cloud.` keys, left out of backups, CSV and restores (E5). Before a profile exists (S01) the session is in memory only.
- The backup check compares a digest of records, ledger entries, revisions and processed commands; settings and export dates are left out, so making the backup does not invalidate it.
- On web the backup is downloaded and on Android it opens the share sheet; the app checks the file it made, but cannot check that the user kept it.
- Cloud configuration comes from `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `EXPO_PUBLIC_…`. Without them S17 says sign-in isn't available. The web build fails if a client file holds a service-role or secret key.
- Android test builds against the local stack allow plain HTTP to 10.0.2.2 only (`plugins/withLocalStackCleartext.js`), applied only when the URL is the local stack's.
- Local stack only: auth rate limits are raised so the tests can run; a cloud project sets its own.
- Chromium's local network access checks are turned off for the cloud E2E suite only (`CLOUD_E2E=1`), as the test origin is routed and the stack is on loopback.

## EP-021 plan (product owner, 2026-11-14)
The plan in docs/architecture/ep-021-plan.md is approved with D1 to D11 as recommended: two PRs in turn, the sync core (PR A) and then the S17 status screen and triggers (PR B), with a stop after PR A. Local Supabase stack only.
- D1: the server check runs in a Supabase Edge Function, `sync-push`, reusing `packages/domain` and `packages/contracts`. Network use approved: pulling the edge-runtime Docker image for the local stack.
- D2: commands made after linking are replayed on the server with the device's ids; history uploaded at linking is checked record by record.
- D3 and D4: every write, settings included, goes through `sync-push`, serialized per account under a lock; the direct settings write policies are removed.
- D5: a conflict is set aside, never applied or dropped; review screens are EP-022.
- D6: no device settings sync in R1. D10: nothing is purged in R1.
- D7 to D9: baseline upload in pages of 500, built-in categories matched by seed key, `ID_TAKEN`; sync on open, foreground, after a save, every 5 minutes and Sync now; minimum data format and a local holding table.

## EP-021 PR A implementation notes (2026-11-14)
Choices made within the approved plan; the owner reviews them with the PR.
- The outbox records each local transaction as one change: its records with their base versions, entries, revisions, and the ledger command with the ids it used. The recorder wraps the profile store, so every write path is covered without changing the repositories.
- Linking (case A or B) queues the baseline in the same transaction as the link, so every later change follows it. Case A leaves out the profile row, which the link uploads first. A baseline page counts a record together with its entries and revisions toward the 500 rows.
- The server stops at the first change it refuses; the device parks that change and sends the others that do not touch its records.
- The server reads balances as a sum over the account's entries on each push; there are no stored totals on the server.
- The field merge (D5) covers settings records. A metadata edit on a financial record (an annotate command) that meets a newer server version is parked for EP-022 instead of merged.
- Built-in categories need no seed-key matching in R1: no flow brings two profiles' categories together (E2: no merge; an adopted profile starts with none).
- Entries pulled with an unknown type or source are stored and count in balances; their dates are kept in `sync.unknownEntryDates`, which adds to EP-049's incomplete-report count.
- Two EP-019 tests and one EP-020 test wrote settings rows as a client. They now write through the service role, as `apply_push` does, and a new test checks that clients cannot write settings rows.


## EP-021 recurring occurrences on two devices (product owner, 2026-11-14)
- Two devices can generate the same recurring occurrence (ADR-027) before either syncs. When every row the second device sends is already on the server, the same in every field except when and on which device it was made (`createdAt`, `updatedAt`, `deviceId`), the change is a replay: nothing is written and the server keeps the first device's rows. Any other difference, such as the amount, is still kept for review (EP-022). Built in PR A.

Choices made within that approval; the owner reviews them with the PR.
- The rule is not limited to recurring rows: any change whose rows the account already holds in that sense is a replay. In practice only derived ids (ADR-027) can match.
- A row is compared at the latest version the same push brings it to, so an occurrence made pending and then posted on the second device matches the first device's posted row. A change more than one push behind its successor is still kept for review.
- On pull, a record at the same version that differs from the server's is replaced when no local change waits for it, so the second device takes the first device's rows. Ledger entries are never rewritten on a device, so its own copies of those entries keep their creation time and device id; ids, amounts and balances match.

## EP-021 PR B implementation notes (2026-11-14)
Choices made within the approved plan; the owner reviews them with the PR.
- When sync runs is decided by one `SyncController` in `packages/application`, shared by web and Android; the apps give it timers, foreground events and, on web, a Web Lock (`navigator.locks`, `ifAvailable`), so a tab that finds another tab syncing skips that run.
- A burst of saves gives one sync 2 s after the last save. While failures back off (5 s, 30 s, 2 min, 5 min), saves, opening the app and returning to it do not cut the wait short; Sync now does.
- A run that pulls rows refreshes every screen. A run that pulls nothing changes no screen.
- When the server says the session has ended, sync stops until the next sign-in, and S17 says to sign in again.
- S17 and sync share one auth client per profile: S17 hands its signed-in client to sync, and a stored session is opened once.
- Linking syncs at once, so the baseline goes up right after Link this device.
- S17 shows the sync card only while linked and signed in: last sync, waiting count, needs-review count (with a note that review comes in a later update), a pause or network message, and Sync now. Nothing else on S17 changed.
- The S17 texts that said sync comes later now describe sync. The Link this device text says the records are uploaded.
- The Android test plays the second device from the host with the service role, writing through `apply_push` as the function does (a wallet rename), and counts the server's entries.

## EP-025 PR A implementation notes (2026-11-15)
Choices made within the approved plan; the owner reviews them with the PR.
- AT-10 on Android: the emulator's `-tcpdump` capture (D4) stopped writing during the run and never showed the app's traffic, even a sign-in. The check reads the local stack's API gateway (Kong) access log for the time the flow ran instead; a sign-in right after is the positive control. Same result to prove, a different instrument.
- The Firefox refunds flake (`refunds.spec.ts`, 1 in 30 since EP-027) was the test clicking a history row while S03 replaced its cached list with the refetched one. The test now waits for the current list. The cached list shown during a refetch is ADR-015 behaviour, not changed.
- 200% text on web is checked at 320, 375, 640 and 1280 px, stricter than WCAG 1.4.4 (no width) and 1.4.10 (320 px at normal size). The three defects found at phone widths are fixed with CSS that changes nothing at normal sizes.
- Android large text: at font scale 1.3 or more the four S04 type choices take two rows; S03 and S07 amounts move below their labels when both do not fit.
- `sync-push` logs only the kind of an unexpected error, the call, its status and the database error code.
- The `pnpm audit --prod` advisories are all in Expo's command-line and test tooling, not in the app bundle or on the server; recorded, to revisit with an Expo upgrade (needs a dependency approval).
- The cloud E2E test for AT-03 now waits for the pulled records before cutting the second profile's network: the notice check it used also passes before the notice first shows.
- The Chromium CI job leaves out the visual baselines, which are made on the owner's machine.
- Fonts differ between machines, so the large-text fixes use container queries in em of the list's own text: rows stack and the S03 day heading stops sticking only when the text is large for the width. Checked locally at 200%, 220% and 240%.

## EP-025 manual passes postponed (product owner, 2026-11-15)
- The manual screen-reader passes (TalkBack, Orca with Firefox, the web app in Safari on the owner's iPhone) and the Xiaomi phone run are postponed, with no date set.
- EP-025 stays In progress: PR A is merged (PR #55); PR B (fixes from the passes, final audit documents, phone results) waits for them. Both happen before release, so EP-026 stays blocked by EP-025.

## Batch 6 plan: EP-016 and EP-029 (product owner, 2026-11-15)
The plan in docs/architecture/batch-6-plan.md is approved with D1 to D14 as recommended: two PRs in turn, EP-016 (PR A) and then EP-029 (PR B), with a stop after each.
- D1: ADR-028 accepted as written.
- D2: a person's phone number syncs with the rest once the user turns on sync, within the ADR-008 legal review.
- D3: no address-book import in this batch; new R2 item EP-087.
- D4: one group per person: Family, Relatives, Friends or a custom name; no group table.
- D5: a person on a transaction is a `withPerson` record link with no share, edited as metadata that posts nothing.
- D6: interest is optional on a payment and typed by the user; paid interest is an expense in "Fees & charges" by default, received interest is income in a category the user picks.
- D7: a payment uses a wallet in the debt's currency; no conversion.
- D8: a write-off closes the outstanding amount with no wallet effect, never counts as income or expense, and shows only on S15; Reopen undoes it. This settles the open write-off reporting item.
- D9: S02 gets a Debts widget, only while an open debt exists.
- D10: CSV imports debt movements as plain movements; a backup restores debts in full.
- D11: a PIN of 4 to 8 digits, entered twice.
- D12 and D13: new Android dependencies approved: `expo-local-authentication` and `expo-screen-capture` (pinned to Expo SDK 58 versions).
- D14: no recovery of a forgotten PIN other than biometrics, Reset data or a restore from a backup.

## EP-016 implementation notes (Batch 6 PR A, 2026-11-15)
Choices made within the approved plan; the owner reviews them with the PR.
- S14 is titled People (was Contacts in the screen list), as ADR-028 makes one people entity.
- The debt commands are ledger commands in `packages/domain`, so `sync-push` replays them against the account's payments: two devices paying the same debt cannot overpay it; the second payment is refused and set aside (EP-022).
- A debt's direction and currency are fixed once it is saved. Its opening movement keeps its id through edits; adding cash to a debt that had none posts a new movement, removing it voids the old one.
- A debt's movements are posted only by its own commands: `movement.record`, `revise` and `void` refuse a movement whose subject is a debt.
- The interest of a payment is a transaction with an optional `settlementId` field (no `schemaVersion` change, ADR-018). Its amount, wallet, date and void go through the payment; its category and note can still change. S05 hides Edit, Delete and Make recurring on it, and links to the debt.
- While a debt is written off, payments, edits to its amount and cancelling a payment are refused until Reopen; who, the due date and the note can still change.
- Overpayment: with the extra recorded as a new debt, one command settles the debt in full and opens the opposite debt for the extra, through the same wallet.
- Interest on a payable defaults to Fees & charges; on a receivable the user picks an income category.
- The S02 Debts widget follows the S02 currency. S02 still shows its Getting started checklist until an expense exists (EP-012), so the widget appears only after that.
- Backups are now format 2 and include people, debts and payments; a format 1 backup restores with those tables empty. An older app refuses a format 2 file.
- The person of a transaction (`withPerson`) is saved right after the record, as its own write; a failure there leaves the record without the person, and nothing posts either way.
- A phone number is kept as typed: digits, spaces and + - ( ), up to 30 characters.
- In the S17 review, a payment or a debt is the record shown and applied; a payment changes only by being cancelled.
- CSV export adds `debt_id` and `counterparty` to debt movement rows; the import preview counts debt movements and says they import as plain movements.

## EP-029 implementation notes (Batch 6 PR B, 2026-11-15)
Choices made within the approved plan; the owner reviews them with the PR.
- The wrong-PIN wait doubles from 30 s and stops at 1 hour, so a forgotten PIN never locks the owner out for days. The count and the wait are kept in the registry, so a restart does not reset them.
- Turning the lock off and changing the PIN need the current PIN. When to lock and biometrics change without it, as the user is already inside the unlocked app.
- The PIN hash uses the backup's work factor, 600,000 PBKDF2-SHA256 iterations, with a 16-byte salt; about 0.3 s on the Android emulator.
- On start nothing of the app mounts until the first unlock, so no screen reads data. On return the app stays mounted but hidden, out of the accessibility tree, and opens where it was.
- "Immediately" locks as soon as the app goes to the background (web: the tab is hidden), before the system takes its preview. The longer choices lock on return.
- The lock screen offers "Forgot your PIN?", which explains there is no way around the PIN and leads to Reset data with the same checkbox and Erase; S01 then offers the restore. It has no "Export first", which would open the data.
- With biometrics on, the lock screen asks for them once when it appears, and keeps a button for another try. The device's own screen lock is not offered as a fallback; the PIN is.
- A lock record the registry cannot read counts as no lock. On web anyone with the browser's tools can remove it anyway, and on Android the registry is private to the app.
- Each web tab locks on its own; turning the lock on in one tab applies in another after its next reload.
- `expo-local-authentication` 58.0.3 and `expo-screen-capture` 58.0.6, pinned (D12, D13). FLAG_SECURE is set while the lock is on, also when the app is unlocked, so the Recents preview stays hidden.

## Redesign and new features (product owner, 2026-11-15)
The roadmap in docs/architecture/roadmap-draft-2026-11-15.md is approved with R1 to R15 as recommended. The owner rated look and feel lowest, and agreed to a redesign on the understanding that no feature is removed and no data, balance, sync or report changes.
- R1: order: finish EP-029; the redesign (EP-088 to EP-093, EP-098, EP-099); bill photos (EP-094); reminders (EP-033) and savings goals (EP-095); then EP-067, EP-066, EP-096 and EP-097. Release readiness (EP-025 PR B, EP-023, EP-026, EP-086) runs when the owner is ready.
- R2: the redesign is in R1, before the EP-025 manual passes and the Xiaomi run, so they are done once on the final screens.
- R3: ADR-040 (visual redesign) will supersede in part ADR-012 (system fonts only) and ADR-035 (no redesign; screens migrate only when touched), and DECISIONS 2026-11-07 D3 (720 px column). Its text is written with the redesign plan and stays proposed until the owner accepts it. The app keeps its own design and copies no other app's colours, icons, artwork or screens.
- R4: tabs become Home, Transactions, Add, Budgets, More; wallets move to Home and keep a full list.
- R5: new dependencies in principle: one icon set and one font with Arabic and Latin; charts drawn as SVG by hand, no chart library. Exact packages and versions come with the plan, for approval.
- R6: EP-017 is split: EP-094 holds bill photos; EP-017 keeps line items, quantities, unit prices and duplicate warnings.
- R7: backups include photos (backup format 3, size shown first); CSV never does.
- R8: photos stay on the device at first; upload to private storage is a later item within the ADR-008 legal review.
- R9: savings goals (EP-095) only track: they never post and never count as income or expense. ADR-041 is written with the EP-095 plan.
- R10: Hijri dates (EP-096) are display only, beside the Gregorian date, as a setting; stored dates do not change.
- R11: Android quick add (EP-097) after the redesign.
- R12: reading bank SMS messages is not pursued now.
- R13: the whole app is redesigned (EP-098), not only the main screens.
- R14: a visual quality bar: a style guide first; two or three distinct directions in mockups; every redesign PR carries before and after screenshots (English and Arabic, light and dark, phone and desktop) and merges only after the owner approves how it looks.
- R15: motion and feedback (EP-099), off when the device asks for reduced motion.
- The first redesign step is the style guide and mockups, with no app code.

## Premium Fintech redesign (product owner, 2026-11-16)
- The owner added the Premium Fintech specification (docs/design/PREMIUM_FINTECH_REDESIGN.md) and three reference images (docs/design/references/) as the approved redesign spec. It replaces the direction C mockups of the same day: navy and restrained gold, Readex Pro, both themes, Arabic and English, phone and desktop. Phase 1 (EP-088 foundation) to be built, then reviewed before Phase 2. No PR merges without the owner's approval.
- New dependencies approved: `@fontsource/readex-pro` 5.3.0 (web), `@expo-google-fonts/readex-pro` 0.4.1 and `expo-font` 58.0.12 (Android); Lucide for icons: `lucide-react` 1.62.0 (web), `lucide-react-native` 1.62.0 with `react-native-svg` 15.16.0 (Android). This settles OD-36 and EP-073's dependency.
- Existing screens take the new palette, font and navigation in Phase 1; their layouts change from Phase 2.
- ADR-040 (Premium Fintech visual redesign) is proposed with Phase 1, for the owner's acceptance.

Choices made within that approval; the owner reviews them with the PR.
- Where a spec colour fails WCAG AA as text it gets an accessible variant: light income #0E7A4C, expense #C42020, warning #9A5800, secondary text #596275, border #D0D5DD; dark expense #FF7676. Gold is never text on light surfaces: it is a fill with navy text, and a darker gold (#7D5F0E) is the readable gold for links and the active tab.
- `primary` stays the brand colour (navy light, gold dark, as the spec's table); a new `accent` token is the gold fill for primary buttons, Add, selected navigation and selected controls.
- Touch targets stay 48 (Android guidance), above the spec's 44 minimum.
- Category badges are tinted by their icon, from eight tints per theme; a category's stored colour is not changed or used yet.
- Android embeds Readex Pro at build time (expo-font plugin) and routes every `Text` and `TextInput` through one wrapper that picks the weight's font file, so nothing is faked bold.
- CategorySelector, CategoryTreeSelector and WalletSelector are built in Phase 2 with S04, where their data and behaviour live. PremiumButton, PremiumTextField, ConfirmationDialog, ThemeSelector and the bottom navigation are the existing components, restyled.
- A component gallery page (web, `/design-system/`) is built only when `NEXT_PUBLIC_DESIGN_GALLERY=1`, for screenshots; a normal build leaves it out, so its sample figures never ship.

## After Phase 1 (product owner, 2026-11-16)
PR #60 (EP-088, Phase 1) merged.
- **ADR-040 accepted.** The owner approved the Premium Fintech direction, on condition that ADR-040 matches the specification and holds no conflicting architectural or financial decision. It was checked section by section (ADR-040, "Verification"): no conflict found. Twelve points where the spec or its reference images differ are recorded and resolved there, none changing financial behaviour: AA colour variants; 48 px targets; hero labels per ADR-024 rather than the images' "Net Balance"; amounts formatted by the existing locale; R4 tabs rather than the images' bars; no currency field on S04 (ADR-001, EP-078); no rollover (ADR-006); modules not built are not faked; no date-format setting (D6); no attachments before EP-094; categories stay two levels (ADR-017); category colours as below.
- **Touch targets:** 48 × 48 on Android (and web) stays; buttons and icons stay visually compact, drawn smaller than their target where needed.
- **Category colour:** the colour chosen on S11 is used for the category everywhere it appears (transactions, dashboards, budgets, reports, selectors). Fallback: the main category's colour, then a tint from the icon. Stored data and financial logic unchanged. Built in Phase 2.
- **Phase 2:** a detailed plan for the core screens, in small PRs with acceptance criteria and tests, presented for approval before any application code: docs/design/PREMIUM_FINTECH_PHASE2_PLAN.md. It must cover a compact Home, a shorter Add/Edit form, a searchable hierarchical category picker, compact wallet and category selectors, smaller visual buttons, improved Transactions, Wallets and Budgets, consistent navigation, responsive desktop, both languages and themes, and Android safe-area and keyboard handling. No PR merges without the owner's explicit approval.

## Phase 2 plan approved (product owner, 2026-11-16)
The plan in docs/design/PREMIUM_FINTECH_PHASE2_PLAN.md is approved with P2-1 to P2-9, starting with PR 2A; PRs stay small, each merged only with the owner's explicit approval. Clarifications:
- P2-1: searchable bottom sheets on phones, accessible dialogs on desktop.
- P2-2: recent categories derived from existing transaction history; no new persistence.
- P2-3: two levels for today's category model, but the tree picker is written for any depth (nodes with children), so a deeper hierarchy later needs no rewrite. The category database structure does not change.
- P2-4: entry uses the selected wallet's currency; multi-currency transfers, exchange rates and calculations stay as they are.
- P2-5: Available cash may be Home's primary figure, but opening balance, closing balance, income, expenses and net cash flow stay clearly reachable and correctly labelled; holdings and liabilities are never mixed.
- P2-6: content up to about 1,200 px on desktop, forms up to about 720 px.
- P2-7: 40 px visual controls with 48 px touch targets.
- P2-8: quick actions reuse S04 with the type preselected.
- P2-9: Statistics stays under More, and stays easy to discover (links from Home's charts and figures, and a clear entry in More).
## Phase 2A implementation notes (2026-11-16)
Choices made within the approved Phase 2 plan; the owner reviews them with the PR.
- Category colours are drawn from a designed rendering per S11 colour and theme; when a stored colour is one the app does not know, the fallback applies. Stored values are untouched.
- The tree picker is generic (any depth); the category tree is built from `parentId`, so a deeper model would need no picker change.
- Android: every screen's scroll view now keeps taps on controls with the keyboard open (`keyboardShouldPersistTaps="handled"`, before only on S04). React Native routes a sheet's touches through the screen behind it, so the old setting made the first tap in a picker only close the keyboard; it also makes any button work on the first tap while typing.
- On desktop the picker's search takes focus when it opens; on phones it does not, so the keyboard does not cover the list until asked for.
- The component gallery is built in CI (not deployed), so its Playwright tests run there; in Playwright's WebKit here they are skipped, as a full page load drops storage (known).
- Compact buttons are an option (`size="compact"`); screens adopt them in their own PRs.

## Phase 2B implementation notes (2026-11-16)
Choices made within the approved Phase 2 plan (PR 2B, R4); the owner reviews them with the PR.
- Tabs are Home, Transactions, Add, Budgets, More on web and Android. "Budget" is now labelled "Budgets" ("الميزانيات"), as R4 and the screen title say.
- No route changed. Transactions keeps its web route `/more/transactions`; the bar marks the tab with the longest matching path, so it is Transactions there, not More. Android gets a `transactions` tab route; the old route under More stays for existing links, and the app's drill-downs now open the tab.
- Wallets are the first item of the More hub (route `/wallets` unchanged); while a wallet screen is open, More is marked. Home gets wallet cards in PR 2C.
- Transactions left the More hub, as it is a tab now.
- The desktop frame adds `.screen-wide` (up to 1,200 px) and a 12-column `.page-grid`; screens move to them as they are redesigned (2C onward). Forms keep 720 px.
- Tests: one shared `tab()` helper for web specs (`'wallets'` opens them from More), and a Maestro subflow `open-wallets.yaml`.

## Phase 2C plan (product owner, 2026-11-17)
The PR 2C plan (Home, EP-089 and the Home charts of EP-092) is approved with D1 to D3 as recommended: wallet cards in a grid that never scrolls sideways (D1); recent transactions follow the Home period and currency, so they match "See transactions" (D2); opening and closing balance sit inside the balance card (D3). The owner added: test Arabic and English at 200% text, particularly wallet cards and balance information.

## Phase 2C implementation notes (2026-11-17)
Choices made within that approval; the owner reviews them with the PR.
- Home reads S06's `walletOverview` and S03's `transactionHistory` with the same query keys, so it shows what those screens show; no application or data change.
- The balance card shows Available cash, with Income and Expenses as links to S03, then Opening balance, Closing balance and Net cash flow, then Total wallet holdings, Restricted and Amount owed when they exist. Savings keeps operating savings and its rate; net cash flow moved to the card.
- The notes on what the figures count ("Balances cover your SAR wallets…", "As of today…") sit behind one closed "About these figures" line, so the card, quick actions and the next section fit a 390 × 844 phone.
- "All wallets (n)" counts the wallets S06 lists (active and archived); the cards show up to four active wallets.
- The donut's total is the total of what it draws (categories above zero); a category made negative by refunds shows its amount with no share, as on S10. Its rows link to S03, with subcategories under "Show subcategories".
- The trend chart draws spending per day (or week); today's income-and-expense lines stay under "Income and expenses by date". A month by day has its bars closer, labelled at both ends.
- Desktop: overview, quick actions, wallets and charts at the inline start; recent transactions, budgets, savings, priorities and debts beside them. Phones read the same order in one column.
- Large text: web sizes are in rem with container queries, so at 200% the wallet grid, the balance figures and the quick actions drop to fewer columns and the main figure gets smaller; Android does the same from font scale 1.3.
- Android drops the last Arabic word of a label sized to its text (seen before on S11); the period choices stretch their labels to the full width.
- The period control is a segmented control (radio buttons) instead of a select; web tests choose it by role.
- On Android, the income and expense figures on the balance card put the icon beside the label and the amount on its own line, as on web: beside the icon an Arabic amount wrapped its final dot. `AmountText` gets an opt-in `fill`, used only where an amount stands alone on its line (balance card, wallet cards); making it the default hid the labels beside amounts in rows.
- Testing (owner, 2026-11-17): the full web E2E run in three browsers and the full Maestro suite are deferred to the next round (PR 2D). This PR ran the new and affected web specs in three browsers and the Home, indicators, credit wallet and 200% text flows on Android.

## Phase 2D plan (product owner, 2026-11-17)
The PR 2D plan (S04, EP-090) is approved with D1 to D3 as recommended: recent categories as one-tap chips on the form (D1); the refund form keeps its layout in this PR, apart from the shared type row (D2); Cancel sits beside Save in the fixed bottom bar (D3). The full web E2E run and the full Maestro suite deferred from PR 2C run in this PR.

## Phase 2D implementation notes (2026-11-17)
Choices made within that approval; the owner reviews them with the PR.
- The editor's loader adds `recentCategoryIds` per kind: the categories of the latest 50 posted transactions, newest first, at most six, leaving out voided entries, transfer fees and archived categories. Read only; nothing is stored (P2-2).
- The category picker replaces the S04 category search and the main and subcategory lists; its search matches both languages, and a matching main category shows its subcategories, as the S04 search did (EP-080). A subcategory is chosen directly; the path line stays.
- "More details" holds priority, person and exclude from balance. It starts closed for a new entry and open when one of them has a value (an edit, a template, an occurrence). Note stays on the form.
- Phones: Cancel and Save stay at the bottom of the screen. On web they sit above the tab bar, whose height the shell measures (it grows with large text); from 1,024 px they end the form as before. On Android they sit outside the scrolling form, above the keyboard.
- "Add from template" moves from the top of S04 to the secondary actions with "Make recurring"; "Save as template" stays below them.
- The type row stays one row from 360 px; narrower, or at large text, the four choices take two rows, and a label never breaks inside a word.
- The amount uses the large amount field, with the wallet's currency beside it; on Android it keeps the keyboard and left-to-right digits S04 had.
- The wallet picker puts a space between the wallet's name and currency, so what it shows equals what it says (axe, label-content-name-mismatch).
- Tests: web specs choose the category and wallet through shared helpers (`pickCategory`, `pickWallet`, `moreDetails`); Maestro flows through `subflows/pick-category.yaml` and `subflows/pick-wallet.yaml`. The S09, S11, S13 and S20 forms and the refund form keep their lists and their test steps.

## Phase 2E plan (product owner, 2026-11-17)
The PR 2E plan (S03 Transactions, the rest of EP-091) is approved with D1 to D3 as recommended: S19 filters open in the shared sheet, a bottom sheet on phones and a dialog on desktop (D1); on desktop the rows stay one list set out in aligned columns, not a table (D2); search runs on Enter or the search icon, as today, not as you type (D3). Rows show only what the application already gives: no "Refunded" mark on a partly refunded expense.

## Redesign batching (product owner, 2026-11-17)
To shorten testing, the rest of the redesign runs in two batches, one PR each, each with a short plan approved before code:
- Batch 1: Transactions (PR 2E, kept open), Wallets (2F), Budgets (2G) and the Statistics charts: EP-091, the rest of EP-092, the budgets part of EP-093 and the wallets part of EP-098.
- Batch 2: Settings as a grouped list, every remaining screen and motion: the rest of EP-093, the rest of EP-098, and EP-099.
- During a batch only the affected web specs and Android flows run; the full web E2E run in three browsers and the full Maestro suite run once at the end of each batch, with one hands-on test by the owner and one catalog update at the merge. Screenshots, 200% text checks and the owner's approval of the look stay.
- Release readiness (EP-025 PR B, EP-023, EP-026, EP-086) stays separate.

## Batch 1 plan (product owner, 2026-11-17)
Approved with D1 to D4 as recommended: S06 shows one summary card per currency (holdings, available cash, amount owed) with the estimate below it, never combining currencies without a rate (D1); S09 chooses budget categories in the tree picker with checkboxes, the chosen ones shown as chips (D2); S10 draws a category donut and trend bars above today's ranking and trend lists, which stay as their text equivalent (D3); S07 history uses the shared transaction row and keeps "balance after" and the movement labels (D4).

## Batch 1 implementation notes (2026-11-17)
Choices made within that approval; the owner reviews them with the PR.
- S06 shows, per currency, today's total of all wallets (credit balances signed, as before), available cash and amount owed. Available cash is a new read-only field of `walletOverview`, from the existing `walletHoldings` (EP-051), so S06 and Home show the same figure; no screen computes it.
- S08's month summary adds "Left to spend": a new `leftMinor` on the budget totals, budgeted minus spent, worked out in `packages/domain` beside them, negative when spending is above what is budgeted (shown as "Over budget by").
- A budget card takes the colour and icon of its first category (ADR-040, point 5).
- S09: the tree picker's multi-select rows are checkboxes (`role="checkbox"` on web, `accessibilityRole="checkbox"` on Android). A listed archived category stays choosable, so it can be removed. Done closes the sheet.
- S10's donut total is the sum of the categories above zero, as on Home (PR 2C); its rows equal the ranking below it.
- New icon `chevronUp` (Lucide, already a dependency) for Move up on S06.
- S07 history rows open S05 or the debt as before; rows with nothing to open are not links.
- The shared Android `PremiumBalanceCard` takes a test id for its label, and a new `BalanceLines` shows small figures on the navy cards (S06, S07, S08).
- Large text (owner, 2026-11-18): a tab label stays on one line and never breaks or is cut inside a word. Web caps it at its tab's width (`min(1em, 15cqi)`); Android sets the size itself, following the text size up to what a bold "Transactions" needs to fit, as Android's shrink-to-fit cut the last letter of Readex Pro labels. At large text the labels grow less than the rest of the screen; icons and 48 px targets are unchanged. This settles the 2B item on labels breaking at 200% text.
- At Android font scale 1.3 or more, a transaction row puts its amount under the title, so a long amount no longer splits its currency ("ر / .س.").

## Redesign Batch 2 plan (product owner, 2026-11-18)
The plan in docs/design/PREMIUM_FINTECH_BATCH2_PLAN.md (the rest of EP-093 and EP-098, and EP-099) is approved with B2-1 to B2-5 as recommended: one PR, committed by screen group (B2-1); on the S16 grouped list, one-tap choices stay inline and longer flows open sub-pages (B2-2); S13, the S20 rule editor and the refund form use the category and wallet pickers (B2-3); a "Saved" message after form saves only, not after setting changes or deletes (B2-4); no page transitions on web, Android keeps its native ones (B2-5).

## Redesign Batch 2 implementation notes (2026-11-18)
Choices made within that approval; the owner reviews them with the PR.
- S16 groups: General (language, theme, base currency, exchange rates), Financial preferences (start of week, budget warning, balance-excluded entries) and Data and privacy (app lock with its state, Cloud and sync, CSV, backup and restore, storage on web, install on web, privacy, reset). Base currency and the warning threshold stay as one select in their row. Sub-pages are `/more/settings/<name>/` on web and `more/settings-<name>` on Android; each opens with a link back to Settings on web, and with the system Back on Android.
- The last export date moved to the CSV page (and the web storage page), next to what records it. A sub-page whose card repeated its page title lost the card title; the CSV import preview heading became an h2, so headings still go in order.
- The More hub uses the same grouped rows, with an icon per destination (`MORE_ITEMS` now carries it).
- S05 and the refund detail open with a card: category icon in its S11 colour (or a type icon), the type as title, the category or "From → To" under it, then the amount. The facts below keep every line, the category and "Transaction date" included, so nothing moved out of them (EP-079).
- The S13 and S20 pickers take an empty choice (`noneLabel`) where the field is optional: "No default wallet", "No default category". The refund form keeps its wallet required.
- An empty list shows one action: when the empty state carries it (S12, S14, S15), the screen's own Add button hides until the list has a row; where the screen's Add button stays (S06, S08, S20), the empty state names no action. S03 keeps Add and, when filtered, Clear filters.
- S11 rows draw the category's icon in its S11 colour instead of the swatch and emoji, as everywhere else (ADR-040, point 5).
- Motion (EP-099): pressed states, sheets and dialogs, budget bars, trend bars and the donut, 150 to 250 ms. Web uses CSS under `prefers-reduced-motion: no-preference` only; Android uses `Animated` on the native driver (transform and opacity) and reads `AccessibilityInfo.isReduceMotionEnabled`, treating motion as reduced until the answer arrives. Page transitions: none on web (B2-5), Android keeps its native ones.
- "Saved" (B2-4) shows on the screen the save goes to, for 3 s, above the tab bar. Web: a live region that is always in the page; Android: `announceForAccessibility`, with the message itself hidden from TalkBack so it is read once. It takes no focus and no touches.
- A wrong PIN shakes the PIN field once, besides the existing message.
- Design-review screenshots run with reduced motion, so bars and charts are captured at rest.

## EP-094 plan: bill photos (product owner, 2026-11-18)
The plan in docs/architecture/ep-094-plan.md is approved with D1 to D9 as recommended, in one PR.
- D1: ADR-042 (transaction photos, device-only attachments) accepted. ADR-033 stays proposed for receipts, events, merchants and products.
- D2: photos on income, expense, refund and transfer. D3: at most 5 per record, 2048 px on the long side.
- D4: voiding keeps the photos; removing a photo, discarding an unsynced refused record, Reset data or a restore deletes them.
- D5: photo files are encrypted on Android (AES-256-GCM, Keystore key). D6: zoom on Android with buttons and double-tap, no gesture library.
- D7: "Include photos" on the backup screen, on by default, with the size shown.
- D8: new Android dependencies approved: `expo-image-picker` and `expo-image-manipulator`, Expo SDK 58 versions, pinned. Web needs none.
- D9: one PR, committed in steps.

## EP-094 backup layout (product owner, 2026-11-19)
The 100-photo check (plan, risk 1) failed with the approved single-body layout: 53 s to create and 22 s to open in Node, an 88 MB file and about 700 MB of memory (docs/ep-094/verification.md). The owner agreed to the recommended change:
- Backup format 3 is a readable header line followed by encrypted segments: the rows and the photo list first, then one segment per photo. Each segment is authenticated with the header, its index and the segment count, so none can be changed, moved or dropped.
- AES-256-GCM comes from the platform, as PBKDF2 already does: WebCrypto on web, `react-native-quick-crypto` on Android; `@noble/ciphers` stays the fallback. No new dependency.
- Files are written and read in pieces, so a backup is never one string in memory. Formats 1 and 2 still open.

## EP-094 implementation notes (2026-11-19)
Choices made within the approved plan; the owner reviews them with the PR.
- Files are written before their rows, and removed again if the rows fail; the start-up check deletes any file left without a row. This gives what the plan's pending area would, with one step less.
- On S04 and the refund form, chosen photos are added right after the record saves, as their own write (as the person on a transaction is, EP-016). If that write fails, the record stays saved and the screen says so, with a way to its detail. Photos already on an edited record are managed on S05.
- The refund form takes photos as S04 does, since it is a variant of S04.
- Web keeps the photo bytes in an IndexedDB database of its own beside the profile's, so the profile database only gains the empty `attachments` store (version 15). Reset data deletes both.
- Android shows a photo from memory (a data URI) and never writes it decrypted to disk; the re-encoded copy in the cache is deleted once read.
- Backups carry each photo's thumbnail with it, so a restore does not need to resize anything.
- Removing a photo on Android uses the native confirmation dialog, as other deletes there do (Batch 2, D2); web uses ConfirmDialog.
- The web viewer zooms with buttons, + and -, Ctrl with the wheel, a double click and two fingers; the arrow keys step between photos (mirrored in Arabic). It opens with focus on Close and gives focus back to the photo on close.
- The S03 photo mark is a camera icon and the count on web, with a spoken "Has photos: n"; on Android it is a written mark, "Photos: n", as the other marks there are.
- Android blocks the microphone and storage permissions that the picker library would otherwise add; the system photo picker needs no permission, and the camera asks on first use.
- The camera could not be tested on the emulator: its camera app froze after the shutter (docs/ep-094/verification.md). The camera path is covered by Jest.
- On Android, a refused save on S04 and the refund form is now said in the fixed bar, just above Cancel and Save: with the photo field the form is longer than a phone screen, and the message at its end was out of sight (found by the full Maestro run). Web already showed it in view; its test now checks that at phone width.

## EP-095 plan: savings goals (product owner, 2026-11-19)
The plan in docs/architecture/ep-095-plan.md is approved with D1 to D10 as recommended, in one PR.
- D1: ADR-041 (savings goals track progress and never post) accepted.
- D2: one progress source per goal, linked wallets or set aside by hand, fixed once saved. D3: only wallets in the goal's currency.
- D4: a wallet backs at most one active goal. D5: set-aside amounts are dated entries, adding or taking back; the total never goes below zero.
- D6: with a target date, what is left divided by the months left (this month included), rounded up; "Target date passed" after it.
- D7: a reached goal keeps tracking until the user marks it complete; it can be reopened. D8: an archived linked wallet still counts; a deleted one counts as zero.
- D9: S28 Savings goals under More, after Wallets, and a Home Goals card while an active goal exists. D10: one PR, committed in steps.
- Backups move to format 4 (format 3 layout) with the goal tables; CSV leaves goals out.

## EP-095 implementation notes (2026-11-19)
Choices made within the approved plan; the owner reviews them with the PR.
- The currency of a goal is fixed once it is saved, like its source (D2): its target, wallets and set-aside entries are all in it.
- What is left counts a total below zero as zero, so it never exceeds the target; the 0% and the negative amount still show (ADR-041).
- A set-aside entry is added or deleted, never edited; deleting one that would leave the total below zero is refused, as a take-back would be (D5). A completed goal takes no entries until reopened.
- Completing frees the goal's wallets (D4); reopening is refused while another active goal uses one of them.
- The goal form on web lists every wallet in the goal's currency, with a wallet another active goal uses shown unticked and disabled, naming that goal. Android lists only the free wallets, with a line under the list for each wallet another goal holds, as its check list has no disabled state.
- Home's Goals card shows no monthly need, only progress, so it does not read today's date; S28 does.
- A set-aside amount shows as a plain amount, never with the income or expense label, as it is neither (ADR-041).
- On Android, two Arabic button labels on the goal detail lost their last word when drawn ("تعديل الهدف", "تحديد كمكتمل"), with room to spare; neither stretching the label nor simple line breaking helped. Those buttons use one word in Arabic: تعديل, إكمال and استئناف. Other two-word labels (إضافة هدف, حذف الهدف) draw in full. The cause in the Android text layout is not established.
- `LIKE public.profiles INCLUDING ALL` copies the profiles' "one active row per owner" index (20261112000100). The goal tables drop it in their migration. The same copied index is on `people`, `debts` and `debt_settlements` (EP-016): an account can hold only one live person, debt and payment in the cloud, so a second one never syncs. This is reported to the owner; it is not changed here.
- The sync cloud tests' session now carries photos (EP-094): discarding a refused record removes its photos, and two conflict tests failed without it. They had not been run since EP-094, as the local stack's functions container was out of date.

## EP-100: cloud people, debts and payments (product owner, 2026-11-19)
- The copied "one active row per owner" index on the cloud `people`, `debts` and `debt_settlements` tables (found in EP-095) is a defect on `main`, kept separate from EP-095. It is EP-100, as EP-096 is Hijri dates.
- EP-100 is P0, R1, and first in line after EP-095: before every other open item. Its plan is written and approved before any code, and implementation starts only once PR #69 is ready for review.
- Scope: root-cause analysis, schema and constraint validation, a safe migration, account isolation, sync behaviour and regression tests.
- The migration deletes or overwrites no existing financial record. Data integrity is confirmed before merging.

## EP-100 plan (product owner, 2026-11-28 and 2026-11-29)
The plan in docs/architecture/ep-100-plan.md is approved with D1 to D5 as recommended (2026-11-28), and its addendum with D6 to D8 (2026-11-29), in one PR.
- D1: the migration also drops the three duplicate `(owner_id, server_seq)` indexes. D2: a schema test allows only the intended unique indexes and no index twice. D3: no app change for the index fix. D4: `sync-push` logs the name of a unique constraint that keeps refusing, never row data. D5: S17's "Can't reach the server" for `retryLater` stays for now.
- Test 17 found two more defects, fixed here (addendum): a debt made before linking blocked the whole first upload (`debt:movementProtected`), and a refused first upload voided and hid the device's records (EP-022 D8 applied to the whole history).
- D6: the history check replays a debt's movement without its debt subject, and checks its debt is in the upload or the account, in the same currency. D7: a refused first upload pauses sync (`uploadRefused`) and changes nothing on the device. D8: no recovery step, as no real device was affected (no cloud project exists).

## EP-100 implementation notes (2026-11-29)
Choices made within the approved plan; the owner reviews them with the PR.
- The schema guard and the integrity check read the catalog through the local stack's database container (`docker exec … psql`), as the API cannot read `pg_indexes`. Both are local-stack tests, never run in CI.
- The integrity check is sync test 19, run only with `EP100_INTEGRITY=1` on a database reset to 20261119000000, as it applies the migration partway through.
- The constraint name in the log is taken only when it looks like a Postgres identifier (lowercase letters, digits and `_`, at most 63), so no quoted value can reach the log. An existing test that expected no name for a check constraint now expects it.
- A refused first-upload change keeps its place in the outbox; changes queued after it wait too, as they did while parked.

## EP-033 plan: reminders, calendar and pause until a date (product owner, 2026-11-29)
The plan in docs/architecture/ep-033-plan.md is approved with D1 to D10 as recommended, in one PR.
- D1: ADR-043 (local reminders) accepted. On web a reminder shows only while a tab of the app is open; the backlog's "installed web apps" changes to that. No Web Push.
- D2: debt reminders cover a debt's single due date (EP-016); schedules and overdue notices stay with ADR-030 and EP-038.
- D3 (OD-14): off by default per rule and per debt; turning one on preselects "1 day before"; choices on the day, 1, 2, 3 or 7 days before.
- D4 (OD-14): no overdue notices; one reminder before the date, no repeats.
- D5: automatic rules can remind too. D6: notifications never show an amount.
- D7: the calendar follows the start-of-week setting (extends Batch 4 D5). D8: the calendar covers 12 months back to 366 days ahead.
- D9: new Android dependency approved: `expo-notifications`, the Expo SDK 58 version, pinned.
- D10: one PR, committed in steps.

## EP-033 implementation notes (2026-11-29)
Choices made within the approved plan; the owner reviews them with the PR.
- A paused rule with a date to resume reminds of its dates from that date on, as they are not in the pause. ADR-043's "no reminder for a paused rule" is read as no reminder for dates inside the pause.
- The resume of a dated pause is set just before the date starts in the rule's zone, so an occurrence on that date is generated (ADR-027, "on or after it"); it comes only from the rule and its date, so a second device or tab makes the same change.
- Resuming by hand clears the date. A pause date must be a real date after today in the rule's zone.
- A save in the S20 editor that changes only the title, mode or reminder adds no rule version; any save whose values equal the version in force adds none either.
- Duplicate keeps the reminder with the title, mode and source template.
- A debt's reminder is part of `debt.open` and `debt.annotate` (optional field, metadata in conflicts), so it posts nothing and the server replays it like the due date. It is dropped when the due date is removed.
- The device switch is on by default; each rule and debt is off until the user picks a choice. Reset data clears the switch.
- A reminder's id names what it is about and the choice of days, so changing the choice gives a new reminder.
- Android schedules the next 30 days, at most 50, and replaces them on open, return to the foreground, every change to rules, debts or people (sync pulls included) and a change of language. A reminder whose time has already passed when it is set is not shown.
- Web looks every minute while a tab is open, and on open and return. A reminder whose time came while no tab was open shows when one opens, if its date has not passed. Shown ids are kept in `localStorage` (`ep.remindersShown`) with a Web Lock, so two tabs show it once; ids are forgotten once their date passes.
- Reminders are scheduled and shown while the app lock is on, as they name no amount; opening one leads to its record behind the lock.
- The calendar shows active rules' dates still to come, their pending, posted and skipped dates, and debts' due dates with what is still owed. A paused rule's future dates are not shown.
- Web tests replace `Notification` with a recorder in all three browsers, as Playwright grants the permission in Chromium only; the service worker's `notificationclick` is not covered by E2E, as the specs block service workers.

## EP-067 plan: automatic backup to the user's own drive (product owner, 2026-11-29)
The plan in docs/architecture/ep-067-plan.md is approved with D1 to D10 as recommended, in one PR.
- D1: ADR-044 (backup to the user's own drive) accepted.
- D2: Android's system file picker: the user picks a folder once (Google Drive through its app), no Google sign-in and no Google Cloud project. Spike S1 comes first; if the Drive app does not offer folders, stop and bring the Google Drive API option back to the owner.
- D3: Android only. iCloud waits for the iOS app (EP-086); web keeps manual backups and the export reminder.
- D4: backups run while the app is open (open, return, every 5 minutes), daily by default or weekly, only after a change; none with the app closed.
- D5: the key derived from the passphrase is kept in the Keystore, never the passphrase; same rules and loss warning as EP-028.
- D6: the newest 3 automatic files are kept; each file is checked after it is written; the app touches only its own files.
- D7: "Include photos" on by default. D8: problems show on S16; Home shows a notice after 7 days without a successful backup.
- D9: no new dependency. D10: one PR, committed in steps; the F-16.16 scope change raises the catalog version.

## EP-066 plan: Excel export (product owner, 2026-11-29)
The plan in docs/architecture/ep-066-plan.md is approved with D1 to D7 as recommended, in one PR. EP-067 waits for its spike S1 meanwhile.
- D1 (OD-30): no new dependency; a small `.xlsx` writer in `packages/application` (XML parts in a zip with stored entries). `fflate` comes back to the owner only if size or speed at 50,000 rows is a problem.
- D2: one sheet, exactly the CSV export's rows and columns; no summary sheet.
- D3: amounts are number cells with the currency's decimals, text above 15 significant digits; the local date is a date cell; all else text.
- D4: headers in the profile's language; the sheet right to left for Arabic.
- D5: values keep the CSV's codes. D6: an Excel export counts as an export for the web reminder. D7: one PR, committed in steps.
- Only the affected web specs and Maestro flows run, unless the owner asks for the full suites.
- Owner, 2026-11-30, at review: an Excel export of 50,000 entries taking about 9 s on the Android emulator (p50 8,989 ms, p95 9,206 ms; docs/ep-066/verification.md) is acceptable; no faster writer or `fflate` is needed.

## EP-096 plan: Hijri dates (product owner, 2026-11-30)
The plan in docs/architecture/ep-096-plan.md is approved with D1 to D7 as recommended, in one PR. ADR-005 is unchanged: display only.
- D1: a Umm al-Qura month table (1356 to 1500 AH) in `packages/ui`, generated from Node's ICU by a script in the repository and checked day by day against it; no dependency, no reliance on Hermes `Intl` calendars.
- D2: Umm al-Qura, no day adjustment. D3: the switch is in S16 General, off by default.
- D4: month labels, chart axis labels, the S20 calendar grid's day numbers and date inputs stay Gregorian; the S20 selected day and the S04 date field show the Hijri date too.
- D5: Gregorian first, then " · " and the Hijri date with ICU's month names and "AH" / "هـ".
- D6: a profile setting (`display.hijri`) that syncs like the start of week. D7: one PR, committed in steps.
- Correction (Batch 8, D7, 2026-12-01): like the start of week, the setting stays on each device; profile settings do not sync in R1 (EP-021 D6). Syncing them is EP-103.
## EP-097 plan: Android quick add (product owner, 2026-11-30)
The plan in docs/architecture/ep-097-plan.md is approved with D1 to D8 as recommended, in one PR.
- D1: our own config plugin (Kotlin and XML) for the app shortcuts and the widget; no new dependency.
- D2: shortcut and widget labels follow the phone's language (English or Arabic, English otherwise).
- D3: opened from the widget or a shortcut, the app lock follows its own "when to lock" setting.
- D4: Expense, Income and Transfer on both. D5: before onboarding, S01 as usual, then Home.
- D6: web unchanged. D7: one PR, committed in steps.
- D8: typed values already on S04 are kept when a link arrives; only the type changes.

## EP-097 implementation notes (2026-11-30)
Choices made within the approved plan; the owner reviews them with the PR.
- The widget is 3 × 1 by default with a label under each icon. Narrowed to 2 cells it shows icons only, each still named for TalkBack; the plan's 2 × 1 default would have cut the labels.
- D8 also applies to Home's quick actions on Android, as they open the same route: tapping one while the Add tab holds typed values keeps them and changes only the type. A link that names a wallet, a template or an occurrence still opens a fresh form.
- D5: Expo Router kept a link that started the app during onboarding and opened S04 after it. The app now opens Home once onboarding (or a restore from S01) ends.
- The widget's colours follow the phone's dark mode, not the app's theme choice, which is stored inside the app and can't be read by the launcher.
## EP-048 plan: split a transaction across categories (product owner, 2026-11-30)
The plan in docs/architecture/ep-048-plan.md is approved with D1 to D10 as recommended: two PRs in turn, the core (PR A) and then the screens (PR B), with a stop after each.
- D1: allocations only; transaction groups (one purchase paid from several wallets) move to EP-017.
- D3: a linked refund of a split expense is spread across its lines in proportion to their amounts (largest remainder, in line order), worked out on read.
- D4: lines are entered as amounts, with what is left shown. D5: one line per category.
- D6: templates, recurring rules, refunds, transfer fees and debt interest (D10) keep one category.
- D7: CSV keeps one row per transaction, with a `split` column read back on import; Excel follows once EP-066 is merged.
- D8: a changed amount is never rescaled; Save waits until the lines add up. D9: with a category filter, S03 shows the matching amount beside the full payment; day totals stay full.

## EP-048 PR A implementation notes (2026-11-30)
Choices made within the approved plan; the owner reviews them with the PR.
- Earlier split lines are not kept in `record_revisions`, unlike the plan said. An older app checks every revision row it pulls against its own strict shape, and stops syncing on a row with a field it does not know; the stored-schema test caught this. A change between one category and a split keeps the earlier single category, as before; a change only to the lines adds no revision row, as `refund.link` adds none.
- A split stays one record at schema version 3; turning it back into one category returns it to version 2, so an older app can edit it again.
- With a category filter, S10's totals and charts count only a split's matching lines, as the S03 rows do (D9), and as "spending on that category" means; without one they count the full payment. The owner confirmed this on 2026-11-30 (option A): S03 day totals keep the full payment (D9), so under a category filter they can differ from S10 when a split is in the period, and the S03 row shows the matching part beside the full payment.
- S03 shows a split row under its first line's category, with the number of lines; a refund of a split expense counts under every line's category for the S19 filter.
- On CSV, a refund linked to a split expense keeps an empty `category`, as its category comes from the original's lines.
- `annotate` checks each new line's category (exists, active, same kind) as it checks a new single category; a line already on the record is not checked again.

## EP-048 PR B implementation notes (2026-11-30)
Choices made within the approved plan; the owner reviews them with the PR.
- S04: a "Split across categories" button under the wallet turns the category into lines; the chosen category becomes line 1 with the whole amount, and an empty line 2 follows. "Don't split" returns to one category, keeping line 1's. Changing the type empties the lines' categories, and a transfer is never split.
- Each line is a card: category picker, amount and an optional note, with "Put the rest here" while something is left and Remove from the third line on. What is left, or how far the lines are over the amount, is announced as it changes.
- A refused split is said in the fixed Cancel and Save bar. On web, every refused save on S04 now shows there too: with the split button the form grew past the screen at phone width, and the existing test for a refused currency move caught the message out of view (EP-094 had moved it into Android's bar for the same reason).
- S05 lists the lines under "Split" with their amounts and notes; the title card says "Split" where the category was. "Make recurring" is hidden on S05 and S04 for a split, and S04 says why under its actions (D6). Duplicate keeps the lines.
- S03 and Home's recent rows show a split as "Split" with the first line's icon and a "Categories: n" mark; under a category filter they add "x of y in this filter" (D9).
- The refund form and refund detail name a split original's categories joined by " · ", as the refund is spread across them (D3).
## EP-067 on hold (product owner, 2026-11-30)
Spike S1 failed: on the emulator, with the owner's Google account signed in to the Drive app, Android's folder picker offers only the phone's own storage, not Drive, so the approved design (ADR-044: one Drive folder picked through the system picker) cannot work. Spike S1b tried one Drive file picked through the file picker and overwritten: writes and the permission survived restarts, but after a restart interrupted an upload, Drive stopped uploading the file and every later backup stayed on the phone, with nothing the app can read to show it (docs/ep-067/spike.md).
- EP-067 is on hold. It resumes with the Google Drive API (option B) once release readiness (EP-026) and the ADR-008 legal review are under way, as Google's app verification needs the privacy policy and branding those bring.
- A phone-only backup folder is not built: it does not protect against losing the phone.
- Meanwhile the manual encrypted backup (EP-028), which can be saved to Drive through the share sheet, and cloud sync (EP-021) remain the ways to keep a copy off the phone.
- ADR-044 stays as accepted; resuming with option B needs a superseding ADR, a new plan, and the owner's approval of a Google Cloud project with an OAuth client and a Google sign-in dependency.

## Batch 7 plan: EP-065 and EP-101 (product owner, 2026-12-01)
The plan in docs/architecture/batch-7-plan.md is approved with D1 to D6 as recommended, in one PR.
- D1: one PR for both items, committed in steps.
- D2: EP-101 is recorded, not fixed: only a very quick flick (about 40 ms) that starts on a text field is lost on Android, because React Native's text field holds the touch until its first move, and the app uses React Native's Android code prebuilt. The owner checks by hand; a native fix comes back as its own plan only if it can be felt.
- D3: a favourite star on each S12 row.
- D4: archived templates in a closed "Archived (n)" section at the end of S12, with Restore and Delete.
- D5: Delete stays available for active and archived templates.
- D6: favourites first, then the chosen sort within each group.
- The review page republish is left for later, at the owner's request.

## EP-102 plan: a trustworthy web E2E job on CI (product owner, 2026-12-01)
The plan in docs/architecture/ep-102-plan.md is approved with D1 to D3 as recommended.
- D1: on CI only, a failing test keeps a trace and a screenshot, uploaded as an artifact only when the job fails, kept 7 days.
- D2: about 60 to 75 CI minutes (3 to 4 `e2e-web` runs).
- D3: one PR, which also carries the EP-065 Done docs.
- If the cause is in the app lock (EP-029), work stops for the owner before any change; the timeout is not raised to hide it.

## EP-102 cause and fix (product owner, 2026-12-01)
- Cause: after "The two PINs don't match", the S16 app-lock card moved focus to New PIN one animation frame later; every other form moves it as soon as the error shows (`useFocusFirstInvalid`, EP-071). When that late frame came between the test focusing "Enter the PIN again" and typing, the digits went into New PIN, so the PINs never matched. A busy CI machine made it likely; reproduced locally by running the frame at that moment.
- The owner chose option B: the card uses the shared hook, and the test waits for the focus. The test runs with animation frames switched off, so focus on an error can never depend on one again; on the old card it fails every time. PIN checks, hashing, locking and stored data are unchanged.

## EP-039 plan: tags and events (product owner, 2026-12-01)
R2 order after the comparison in docs/architecture/ep-039-plan.md (section 0): EP-039, then EP-038, then EP-017. The EP-039 plan is approved with D1 to D11 as recommended: two PRs in turn, the core (PR A) and then the screens (PR B), with a stop after each.
- D1: ADR-045 (tags and events) takes those rules out of ADR-033, which stays proposed for attachments, receipts, merchants and products.
- D3: tags and events on income and expenses (split ones and debt interest included); a refund follows its original's links; transfers and movements later.
- D4: a tag's id is derived from its normalized name, so the same tag made on two devices is one record; a rename onto a name in use is refused.
- D5: at most one event per transaction. D6: event spending is net of refunds, with gross and refunds shown apart.
- D7: CSV and Excel gain `tags` and `event` columns; import creates missing ones by name.
- D8: templates and recurring rules carry no tags or events. D9: spending by participant waits for EP-040.
- D10: S29 Events and S30 Tags under More. D11: the S04 event picker lists events covering the transaction's date first, and never links one by itself.
- ADR-045 accepted by the owner the same day.

## EP-039 PR A implementation notes (2026-12-01)
Choices made within the approved plan; the owner reviews them with the PR.
- Tags and events go on income and expenses only. A transfer's fee carries none, like other transfers (D3).
- A record's tags and event are saved right after it, as its person is (EP-016). Links saved with a new record carry its creation time, so the record does not show Edited; a later change of tags or event does, and posts nothing.
- A tag's id comes from the owner and the normalized name (D4). After a rename, a new tag with the old name gets the next id in a fixed sequence, so two devices still make the same one.
- An event with no end date covers every day from its start, for the S04 list (D11).
- CSV import dates an event it creates from the first to the last date of the file's rows that name it.
- With a tag or event filter, S10 counts only the matching records, as with a category filter.
- The tag list counts posted transactions only; voided ones keep their links but are not counted.
- `sync-push` refuses a live link to a tag or event that is neither in the push nor in the account. A deleted tag or event still counts, as its links are deleted with it.
- Each S03 row's event mark and labels on a confirmed recurring occurrence come with the screens (PR B).
- Backups move to format 5 (format 3 layout) with the two tables; formats 1 to 4 still restore, with none.
- The owner approved PR A and these notes on 2026-12-02.

## EP-039 PR B plan (product owner, 2026-12-02)
PR #86 (PR A) merged. The plan in docs/architecture/ep-039-pr-b-plan.md is approved with B1 to B5 as recommended, in one PR.
- B1: tags are chosen in the shared picker sheet with search and check boxes; "Add tag" comes from the search; chosen tags show as chips.
- B2: S29 detail shows a balance card and category rows, with no chart.
- B3: S29 detail lists the newest 5 linked transactions, then "See all (n)" to S03 filtered.
- B4: Firefox, WebKit and the Android build, Maestro flows and screenshots run on the owner's computer through Remote Control; this container has Chromium only.
- B5: only the new and affected web specs and Maestro flows run, unless the owner asks for the full suites.

## EP-039 PR B implementation notes (2026-12-02)
Choices made within the approved plan; the owner reviews them with the PR.
- A tag typed in the S04 sheet is made at once (as on S30), not when the record is saved, so it stays if the form is cancelled. A name in use gives that tag (D4).
- The S03 filter chips list tags and events after people and before priority.
- The S03 event mark also shows on a refund, naming its original's event, as the S19 event filter lists it.
- A new event's budget currency defaults to the base currency; the budget stays optional.
- S30 on Android shows Rename and Delete as compact buttons under each row instead of a menu, as S12 and the goal entries do there; web keeps the row menu as on S11.
- On the S29 balance card, what is left or over is in the card's own text colour, not the muted hint colour, which failed contrast on the navy card.
- Android S03 kept only the route parameters it listed, which left out person, tag and event, so a link or S19 choice filtering by them showed every transaction (found by the Maestro run). The list now has all three. The person filter (EP-016) was dropped on `main` the same way; this fixes it too.

## Batch 8 plan: EP-056 and EP-053 (product owner, 2026-12-01)
The plan in docs/architecture/batch-8-plan.md is approved with D1 to D7 as recommended, in one PR.
- D1: one PR for both items, committed in steps.
- D2: Home's "Coming up" card lists recurring entries waiting for confirmation, recurring dates in the next 7 days and debts due within 7 days or overdue: at most 5 rows, in the Home currency, never counted in any figure.
- D3: Home preferences per form factor (phone: Android and web below 1,024 px; desktop: web from 1,024 px); desktop keeps its two columns and the order applies within each.
- D4: a synced `dashboard_preferences` record with a derived id (UUID v5 of profile, dashboard and form factor), with a local migration and a cloud table with RLS.
- D5: when two devices change the same preferences before syncing, the newer change wins, with no review entry.
- D6: preferences go into backups (format 5, format 4 layout); older formats restore with defaults.
- D7: the EP-096 note and F-18.02 are corrected: the Hijri setting, like the start of week, stays on each device (EP-021 D6). New backlog item EP-103 (P2, R2): sync profile settings.
- Renumbered when main was merged in (2026-12-02): EP-039 (PR #86) took SQLite migration 17, IndexedDB version 17, backup format 5 and cloud migration 20261201000000, so Batch 8 uses SQLite migration 18, IndexedDB version 18, backup format 6 (formats 1 to 5 still restore, with default Home preferences) and cloud migration 20261202000000_dashboard_preferences.sql, which keeps the tag and event tables in `ep_sync_table` and `pull_changes`. What D4 and D6 decide is unchanged.

## Phase 2E implementation notes (2026-11-17)
Choices made within that approval; the owner reviews them with the PR.
- The chips come from one shared function in `packages/ui` (`historyChips`), so web and Android list the same chips in the same order: search text, dates, amounts, then each type, wallet, currency, category, person and priority. A name the app cannot find shows "From a newer version".
- "Recurring" marks a transaction whose origin is a recurring rule. Marks sit in one element, so on desktop they line up under the title.
- The S19 sheet has no Close button of its own any more: the sheet's Close (and Escape on web) does it. The Android S19 test id `filter-close` is gone; no test used it.
- The shared Android `Sheet` takes an optional footer, kept in view below its scrolling body; S19 puts Reset and Apply there.
- Category colours per id are read through one hook per app (`categoryLooks.ts`), now shared by Home and S03.
- The web tab bar labels lose their side padding, so a bold "Transactions" fits a 390 px phone without breaking inside the word (seen while checking S03). At 200% text the labels still wrap inside words, as since EP-025.
- Tests: the history spec finds the search box by its role, as the chips also carry "Search" in their names.

## PR #109 decisions (product owner, 2026-12-13)
- **Credit card cycle:** every figure reconciles exactly with the S03 list it opens, with one shared rule for both. Spent is purchases and charges paid with the card (its expenses, transfer fees and debt interest included). Payments and credits are money paid into the card: transfers into it (repayments) and income credited to it. Refunds are cash refunds into it. Transfers out of the card, balance adjustments, opening corrections, debt and capital movements, voided and balance-excluded records are in none of the three; they still count in the balance. The statement figures (O2) are unchanged.
- **"Me (name)":** the person marked "This is me" reads "Me (name)" on every screen, the Transactions list included, through one shared formatter, in English and Arabic.
- **Percentages:** S22 keeps rounding down, as the app's other percentages do, so shares may total 99% while the amounts reconcile exactly. No global rounding change.
- **ADR-049 accepted** with R1 to R14, after confirming the amendments to R5, R9, R12 and R14 and to negative net income are in its text. Income returns, expense refunds and debt principal repayments stay apart.
- **A return's category:** never chosen or changed on its own after saving; each part takes the income category of its payment's charge income. A correction is a void and a new return (R9). Written into ADR-049 on acceptance.
- PR C (EP-113) starts only after PR #109 is approved and merged and the owner authorizes it.

Choices made within that approval; the owner reviews them with the PR.
- The figures are summed from the same records S03 lists, through a new S19 facet, `walletCash` (money into or out of the filtered wallets; voided and balance-excluded records never match). It lives in links only, like every filter, and shows as a "Money in" or "Money out" chip that can be removed. A transfer counts in the wallet's own currency (its arriving amount on a payment).
- S07 adds a line under the cycle figures saying what each counts.
- The formatter also names the marked person in the S04 Person picker, S05's "With", S08 member budget cards, the S19 People group and the S03 person chips.

## EP-115: S04 save error (product owner, 2026-12-13)
- Found in the WebKit `events.spec.ts` failures (6 of 20 runs on PR #109, 1 of 20 on `main`). Cause: an S04 opened right after a save could be handed the previous form's cached editor, still being refreshed, and kept its record ids (EP-109 pins them); its save was refused ("transaction … exists") and nothing was written. No duplicate and no changed record; the new entry was lost until the form was left.
- The owner made it P0, before EP-113, and approved F1, F2 and F3 in one PR, one commit each: F1, each opening of a new-record form loads its own data and ids; F2, a saved transaction is never reported as failed, and links that could not be saved are named on S05 with Try again; F3, the same command key with a different command is refused with nothing written, while a genuine retry replays.
- PR C (EP-113) is authorized, to start only after the EP-115 PR is reviewed and merged, under ADR-049 and R1 to R14 as accepted: a return lowers net income in its month; the original payment and charges stay as they are; debt principal and expenses are not affected; a return's category comes from its payment's allocations and cannot be changed on its own; full audit trail; no duplicate or conflicting returns; net income may go below zero.

Choices made within that approval; the owner reviews them with the PR.
- F1: one hook per app (`useFormInstance`) adds a number of each form opening's own to its data query's key, on S04, the refund form, the debt, payment, installment purchase, early settlement, charge and Return forms, and the goal, event and person forms, web and Android. A background refresh of the same opening keeps its key, so EP-109 holds. The card and member budget forms make their ids in the form and needed no change.
- F2: the links stay separate writes, as decided for each (EP-016, EP-039, EP-040, EP-041); making them part of the ledger commit would rework those use cases. S04 opens S05, which names the details not saved (person, tags, event, For, card). Try again writes only those links, and never records the transaction again. What failed is kept in memory for the session; after a restart, Edit sets them. An empty choice on a new record is not written, so it is never named.
- F3: the scoped commit the apps use (EP-037 PR C) replayed any stored key without comparing the command; the domain engine and the server already refused a different command. Both now share one rule (`isRetryOf`): a retry may differ only in the times taken from the clock as it is sent (`issuedAt`, and an untouched date's `occurredAt` and `occurredLocalDate`); any other difference, a new record id included, is refused with `IDEMPOTENCY_REPLAY`, nothing written and nothing run alongside. Stored commands keep their format; no migration. Wallet creation, which makes its wallet id after the key check, refuses a key reused with another name, currency, type, icon, opening amount or date.
- The adapter conformance case "a retry later in time posts nothing more" built its retry with a new transaction id and expected a replay; under F3 that is a reused key, so the case now retries the same command and checks that a new id under the same key is refused.
- Not covered by F3: a command identical in every field under a reused key replays, and the form's links are then written to that record; F1 is what keeps a form from reusing another form's ids and key.

## EP-113 plan and additions (product owner, 2026-12-14)
The plan in docs/architecture/ep-113-plan.md is approved with P1 to P8 as recommended, in one PR (Batch 11 PR C).
- P1: payments fill a debt's charges on money lent in payment-date order (then recording time, then id), derived on read; this is what a payment paid of a charge. P2: any change that would leave an active return above what its payment paid of the charge is refused until the return is voided. P3: with several payments the user enters each part; Save waits until they add up. P4: the Income figure drills down to income and returns; S19 gains "Returned income". P5: Returned lines show only when a return falls in the period. P6: negative net income shown as it is; no savings rate at or below zero. P7: returns are never scheduled, templated, duplicated or made recurring. P8: one export row per return, parts in `return_parts`.
- The owner asked to add returns of any income and the debt and installment dashboard. Returns of any income widen accepted ADR-049, so they need a superseding ADR (ADR-050) and a new item, EP-116, each approved before code. EP-057 stays its own item with its own plan. Both follow EP-113, in separate PRs.

## EP-113 implementation notes (2026-12-14)
Choices made within the approved plan; the owner reviews them with the PR.
- A return is a refund record (`returnsIncome`, `againstDebtId`, `chargeId`, `parts`), refund schema version 3, and posts one `INCOME_RETURN` entry, ledger entry schema version 4. An older app refuses both from their versions (ADR-018), and refuses a backup holding them from its header.
- A return carries what each payment paid of the charge and what was already returned, as its device saw them; when another device changed either, the server refuses it as a version conflict and it waits for review. No debt version is checked, as a return changes nothing on the debt.
- A return is dated no later than today and no earlier than the newest payment it takes a part of; a return on a payment's own day is allowed (local dates).
- Returns are left out under a tag or event filter on S10, as they carry no tags or events; a part whose payment has no known income category counts in no category total.
- An S03 row of a return reads "Charge returned · category" with the wallet, and is marked "Returned income", the S19 type the plan names (P4). Its day total is its own line, apart from income, expenses and refunds.
- A return's detail has no Edit or Link (R9); Delete reads "Delete return".
- A debt's returns are found by a JSON field (`$.againstDebtId`) in SQLite and a filter in IndexedDB, not an index; it adds no migration, and a debt is read with its returns only when it has charges on money lent.
- S03 filtered to returns alone found nothing, as refund rows were loaded only for the Refund type; found by the new application test and fixed here.
- Android Home's Gross, Refunds and Returned lines inside the navy balance card now use the card's own text colours. The Refunds lines (EP-063) were drawn in the page colours there and could hardly be read; found while taking the EP-113 screenshots.
- Web: every `fieldset` may shrink below its content's natural width (`min-inline-size: 0`). At 200% text on a 320 px phone the Return form's fieldset kept the width of its widest row and pushed the page 139 px sideways; nothing changes at normal text sizes.
- The Arabic reminders flow (`reminders-ar.yaml`) scrolls to Settings on More, as the English flow has done since S22 joined More in Batch 11 PR B; it failed in the Batch 11 full Maestro run. Test only.

## EP-116 plan: return any income (product owner, 2026-12-14)
The plan in docs/architecture/ep-116-plan.md is approved with P1 to P8 as recommended, in one PR, under nine safeguards (architecture and financial rules, validation and audit trail, split income, currencies, recurring income, protection of the income, compatibility and sync, testing, execution). ADR-050 (return any income) accepted the same day, with the safeguard amendments written into it.
- P1: a return of income is a refund at schema version 4. P2: a payment's charge income is returned only from S15 (ADR-049). P3: review before posting. P4: any active wallet; another currency takes both amounts. P5: a return follows its income's tags and event under a filter. P6: CSV and Excel import skip returns. P7: never scheduled, templated, duplicated or made recurring. P8: a return copies its income's balance and report flags.
- Split income: the user chooses each category's part, or leaves them to be spread in proportion; the parts are stored with the return. Lines that a return depends on cannot change while it is active.
- While an income has active returns, its flags cannot change either, as for an expense with refunds.

## EP-116 implementation notes (2026-12-14)
Choices made within the approved plan; the owner reviews them with the PR.
- One command, `income.return`, posts the return; it reuses the refund cap, the date checks and the protection of the original that expense refunds have, so nothing is calculated twice. A check after every ledger command keeps each split income's returns within its lines.
- The return form opens from S05 of an income, with review and Confirm as on EP-113's form; its address is `/transaction/return/#id=…` on web (ADR-046) and the record is bound as ADR-047 requires. A payment's charge income shows no Return on S05 (P2).
- The protected-income message now names refunds or returns in one text, for expenses and incomes alike.
- An app that cannot store a pulled financial record counts its date as incomplete while it holds it (safeguard 7). Before, only unknown entry types counted; this also covers refunds and transactions a newer app writes.
- The S03 row reads "Income returned · category", apart from "Charge returned · category".
- Tests found the Firefox charge-return spec timing out under heavy load on `main` as on this branch (25 of 25 each at the same load); the new spec's long test was split in two, with the 30 s limit unchanged.

## EP-057 plan: Debt & Installment dashboard (product owner, 2026-12-14)
The plan in docs/architecture/ep-057-plan.md is approved with D1 to D9 as recommended, in one PR, under twelve safeguards: S21 is read only and reuses the existing rules, with no new table, migration, ledger entry type, backup format or sync change; This Month by default, also Last Month, This Year, All Time and a custom range; one currency at a time; what I owe and what I am owed kept apart; overdue apart from the next 30 days, expected interest apart from principal; expenses, cash paid, money borrowed and money lent and received never added together; write-offs and forgiveness shown as non-cash reductions; reconciliation tests for refunds, rebates, returned charges, cancelled payments, write-offs and forgiveness; no donut for values that can go negative.

## EP-057 implementation notes (2026-12-14)
Choices made within the approved plan; the owner reviews them with the PR.
- S21's address is `/more/debt-overview` on web and Android, beside S15's, instead of `/more/debts/overview`, so it is one More item like S22.
- The period is a select on web and a choice list on Android, as on S22, as five choices with a custom range did not fit one segmented row at 320 px.
- Expenses from debts and the charge income figure are summed from the same S03 rows that the new Debt-related facet lists, so each matches its list exactly. A refund matches when its original does; a refund off what is owed (ADR-048) and a charge return (ADR-049) match through their debt.
- Cash paid, money borrowed and money lent are read from the debts and payments, as S03 does not list movements; the cards say so and point to each debt on S15 (D4). The tests check them against the ledger's debt movements (EP-049 cash-flow class).
- The INV-D9 check over all time reads: expenses less cash refunds equal cash paid plus what is still owed, forgiven, written off or discounted; refunds off what is owed and rebates lower both sides (ADR-048). Checked after a purchase, a payment with interest, a rebate, a Return, forgiveness and its cancellation, a cancelled payment and a write-off. INV-D15 is checked as interest counted as an expense and cash, and principal as cash only; INV-D11 as coming-up rows never changing a period figure.
- Progress on a debt row counts cash paid only (and charges paid on money lent); forgiveness, write-offs, rebates and discounts are listed apart, never as paid.
- "Coming up" uses the same rows as Home's card (EP-056) over 30 days, overdue first, then by date.
- The expense parts are drawn as bars beside their own figures, from gross amounts, which are never negative; refunds stay as a text line. No donut.
- "Closed debts" opens S15 on its Closed list through a new `show=closed` parameter on S15's address (web fragment, Android route parameter); a choice made on S15 still wins.
- The Debt-related filter shows as a removable chip on S03 and adds `debt=1` to the address.

## EP-114 and EP-017 approval (product owner, 2026-12-14)
- EP-114 first, in its own PR; EP-017 does not start until EP-114 is reviewed and merged, then rebases onto it and checks its compatibility assumptions. EP-017 keeps two PRs with a stop after each.
- ADR-051 direction approved with F2, F4, F6 and F7, and F1, F3 and F5 as recommended, under safeguards on compatibility and data integrity, unsupported records, release and version management, and compatibility testing; they are written into ADR-051 and the plan (revision 2). ADR-051 stays proposed until the owner accepts it with the PR.
- ADR-052 direction approved with D4, D8 and D10, with requirements on receipt fields, lifecycle, duplicates, multi-wallet purchases, integrity, allocation, refunds and screens; written into ADR-052 and its plan before EP-017 starts.

## EP-114 implementation notes (2026-12-14)
Choices made within the approved plan; the owner reviews them with the PR.
- Received records (pulls, merges, newer-wins, restored set-asides, restores, profile adoption) are checked on the fields this app knows and keep every other top-level field; pulled revisions too. Writes the app makes stay strict.
- A record held for a newer schema version keeps its id in `sync.heldIds`. Any local write to it, or to a record naming it through a parent field, is refused with UPGRADE_REQUIRED before anything is written. A posting to a held wallet is allowed: it does not change the wallet record.
- A held wallet, category, budget, member budget or exchange rate has no date, so it marks every period incomplete (`sync.heldUndated`) until an update stores it.
- The notice shows on S05, the refund detail, S07 and S15, on web and Android; elsewhere a refused save shows the existing "saved by a newer version" text.
- Found and fixed: reports read the incomplete-date list through `settings.get`, which adds a `setting.` prefix the sync engine never writes, so on `main` a synced device never said a report may be incomplete (since EP-021; earlier tests wrote the value through `settings.set`). `settings.syncMeta` reads the engine's own keys.
- A command snapshot (`ledger-commands.snapshot.json`, 43 commands) guards command changes; the stored-schema guard already caught nested additions, now tested.
- The cloud tests simulate a newer server around each push, as the local stack's server knows only today's fields (plan, section 8).

## After EP-114 (product owner, 2026-12-14)
- ADR-051 and F1 to F7 accepted; PR #114 merged as e48931d; EP-114 Done.
- The simulated newer-version tests stay. Once more than one app version exists, release validation (EP-026) adds real mixed-version testing. The server-first deployment and rollback rules stand.

## EP-017 approval (product owner, 2026-12-14)
ADR-052 accepted with D1 to D12, under the safeguards already agreed and these clarifications, written into ADR-052 and the plan (revision 2). PR A (core) first; PR B needs its own authorization.
- Adjustments: a discount or tax on an item follows that item's category. A receipt-wide discount is spread in proportion over the eligible items; receipt-wide VAT over the taxable items, as the receipt treats them. VAT-inclusive and VAT-exclusive prices are both supported, never counting VAT twice. An adjustment given a category keeps it, if valid. Rounding is spread deterministically at currency precision. Items, category totals, receipt total and payments reconcile exactly. No tax engine and no country rules.
- Attribution: merchant, receipt, people, tags and events belong to the purchase and are spread across its payments without double counting. Wallet and card belong to each payment, so payments may use different cards. Refunds stay linked to their payment and are added up for the purchase.
- Approved additions: optional invoice number, unit of measurement, Needs review when the receipt no longer matches, original, refunded and net purchase amounts, one category for installment purchases, debt interest and transfer fees, and structured data for later OCR and price comparison (not built).

## EP-017 PR A implementation notes (2026-12-15)
Choices made within the approved plan (ADR-052, revision 2); the owner reviews them with the PR.
- A purchase paid from several wallets (`transaction_groups`) is a financial record. It changes only through `group.record`, `group.annotate` and `group.void`, which `sync-push` replays. `group.annotate` is new: one command sets every payment's categories from a confirmed receipt and posts nothing (ADR-020).
- A purchase has 2 to 10 expenses, each from a different wallet, all in one currency. A payment can still be edited or voided on its own (D9). It stays in its purchase and cannot become income.
- `group.annotate` and `group.void` name the live payments at the versions the device saw. If another device has changed a payment in the meantime, the command is a conflict for review and is never applied unseen (ADR-007). Sync test 30 covers an amount changed on one device while the purchase is deleted on the other.
- Receipts post nothing and sync like settings records. There is one live receipt per expense or purchase. A receipt started from one payment of a purchase belongs to the purchase.
- Confirm saves the receipt first, then the categories. If the category edit fails, the receipt reads Needs review and Confirm can run again. A repeated confirm writes nothing.
- Some expenses keep one category: an installment purchase, a debt charge, debt interest and a transfer fee. Their receipt must name only that category, and confirming changes nothing on the payment. Deleting a receipt leaves the categories as they are.
- "For" shares set as amounts are spread over the payments in proportion (largest remainder). Shares in percent apply to each payment as they are. Person, tags and event go on every payment; a card goes on its own payment. As on S04, these links are saved after the purchase, and any that fail are listed (EP-115, F2).
- The identical-photo warning compares the SHA-256 of photos on this device only (D7).
- In conflict review, "Use my version" is not offered for a purchase change; the user keeps the synced version and redoes the action, as for EP-038's financed records.
- The web export reminder counts each payment of a purchase as one record, as it counts transactions.
- Storage: SQLite migration 21, IndexedDB version 21, cloud migration 20261215000000 (both tables with RLS, and no copied one-row-per-owner index, EP-100), backup format 9 (formats 1 to 8 restore with none). CSV and Excel gain `group_id`, and import reads each row as a plain expense; receipts are left out of both.

## EP-017 PR B implementation notes (2026-12-15)
PR A merged as 91407a1; PR B authorized by the owner the same day. Choices made within the approved plan (ADR-052, revision 2); the owner reviews them with the PR.
- S18 opens from S05 of an expense: "Add receipt" while it has none, the receipt card's "Open receipt" once it has one. Its web address is `/transaction/receipt/#id=<expense>` (ADR-046), a record screen bound to that expense (ADR-047); on Android a stack route, `receipt`. A payment of a purchase opens the purchase's receipt.
- A new receipt starts with one item in the payment's category (its first line's on a split) and the first payment's date. A payment that keeps one category (installment purchase, debt charge or interest, transfer fee) shows that category and offers no category field.
- An item's total is quantity times unit price, shown under its Line total field; a typed total wins. A receipt-wide discount is typed as a positive amount; rounding takes a minus sign when it rounds down. An adjustment left without a category is spread over the items.
- The bar under the lines says what is left to add or how far the lines are over. Confirm is available only once the receipt adds up and names a category on every item; it first lists the categories the payment will take, and a second Confirm sets them. Save draft keeps the receipt as it is typed.
- The likely-duplicate warning shows once merchant, date and total match another receipt, and the identical-photo warning when a payment's photo is on another record; each links to the other record and never blocks.
- S04: "Pay from several wallets" on a new expense (not an occurrence or an edit). The first payment takes the wallet, amount and card already typed. Each payment has a wallet, an amount and an optional card of that wallet; after the first, only active wallets in its currency are offered. The category or split, person, tags, event and "For" belong to the purchase. A purchase is not saved as a template, made recurring or bought in installments, and S04 says so.
- S05 of a payment: the purchase section lists each payment, with this one marked and the others opening their own S05, then the original amount and, once refunds exist, refunded and net. A payment of a purchase has no Duplicate or Make recurring. Delete asks "Delete this payment" or "Delete whole purchase" while two or more payments are live and none has an active refund; otherwise it deletes this payment as before.
- S03 marks rows with "Receipt" and "Part of a purchase", as written marks.
- Android asks before deleting a receipt or a purchase with the native dialog (Batch 2, D2); web uses its confirmation panel.

## Batch 12 plan: EP-045 and EP-042 part 1 (product owner, 2026-12-16)
The plan in docs/architecture/batch-12-plan.md is approved with M1 to M8, A1 to A7, P1 and P2 as recommended: two PRs in turn, EP-045 (PR A) and then EP-042 part 1 (PR B), with a stop after each.
- ADR-053 (merchants, products and prices) accepted; it takes those rules out of ADR-033, which stays proposed for other attachments.
- M3: existing receipts are not changed; S31 offers their merchant names as suggestions. M7: no merging of duplicates. M8: ratings on merchants only.
- A1: part 1 is the register, acquisition with or without cash, dated ownership, manual valuations, linked records and disposal; co-owners, profitability, depreciation, damage, photos, financed purchases and partial sales are part 2. A2: one currency per asset. A3: gain or loss shown only, never income or expense (settles ADR-023's open item for EP-042). A6: an asset with a live movement is sold or closed, not deleted.
- ADR-029 stays proposed.

## EP-045 implementation notes (Batch 12 PR A, 2026-12-18)
Choices made within the approved plan (ADR-053, M1 to M8); the owner reviews them with the PR.
- Adding a merchant or product whose name is already in use, from S31, S32 or a picker's search, gives the existing one instead of a duplicate. Renaming onto a name in use is refused.
- When two devices make the same merchant before syncing, the two are merged into one record. If both set the same field to different values (a rating, a note), that field waits for review, as for other settings records (EP-021 D5). Nothing posts either way.
- Confirming a receipt that names a merchant links each payment to that merchant. A payment's existing link is left as it is, so confirming again writes nothing. A receipt name typed as text is never linked (M3).
- A merchant's spending is its expenses less their refunds, per currency, by local month. Each S31 figure opens S03 filtered to that merchant, its expenses and refunds, and the same month and currency, so the list adds up to the figure. A refund counts under its original's merchant (M4).
- Prices come from items on confirmed receipts that name a product, while at least one payment is not voided. An item's price is its total after its own discount and tax, divided by its quantity. The date is the receipt's own date, or its first payment's date if it has none.
- Deleting a merchant also deletes its links. Transactions, receipts and their typed names stay as they are. Deleting a product leaves receipt items with their description and price.
- The S18 merchant picker hides the free-text name once a merchant is chosen. Choosing a product fills the item's description and unit, but only when they are empty.
- The detail of a refund does not show its original's merchant. The refund still counts under that merchant, and shows in the S03 merchant filter.
- The repository's receipt input now names `merchantId`, which the application already passed. No stored change.
- Size (plan, section 6): with 1,000 confirmed receipts of one product at one merchant, S32 detail reads in 84 ms p95, S32 list 68 ms, S31 detail 167 ms and S31 list 96 ms (Node, SQLite in memory, not a phone; `EP045_BENCH=1`), well under the 2 s target. No stored summary added.
- Web: the newest-transactions list on S29 and S31 detail showed list bullets (`.tx-list` had no style, on `main` since EP-039); fixed here.

## EP-042 part 1 check-in (Batch 12 PR B, product owner, 2026-12-19)
PR #119 merged; the PR B check-in is approved with Q1 to Q3 as recommended.
- Two commands beyond the plan: `asset.revise` fixes how an asset was acquired (with or without cash, wallet, amount paid, date), reversing and reposting its purchase movement; `asset.reopen` undoes a sale or a closing.
- Q1: deleting an asset that moved no cash also deletes its valuations, ownership changes and links; an asset bought with cash can only be sold or closed (A6).
- Q2: valuations and ownership changes are added or deleted, never edited; ownership is 0.01% to 100%.
- Q3: an asset change that moves money and clashes between devices goes to review with no "Use my version"; name, kind, value, share and note merge field by field.
- Storage: SQLite migration 23, IndexedDB version 23, backup format 11 (formats 1 to 10 restore with no assets), cloud migration 20261217000000_assets.sql (three tables with RLS, without the copied one-row-per-owner index, EP-100).
- S33 Assets under More, after Savings goals; an Asset field on S04 under More details; asset movements on S07 open their asset.

## EP-042 part 1 implementation notes (Batch 12 PR B, 2026-12-19)
Choices made within the approved plan (A1 to A7, Q1 to Q3); the owner reviews them with the PR.
- The dates of an acquisition, a sale or closing, a valuation and an ownership change are local dates, stored at 12:00 local time, as CSV rows without a time are (EP-027).
- Editing an asset: name, kind, value when acquired, ownership and note post nothing (`asset.annotate`); how it was acquired goes through `asset.revise`. A sold or closed asset changes only its details until it is reopened. Its currency is fixed once saved (A2).
- The acquisition date cannot move after the asset's earliest valuation or ownership change; the form says to delete that row first or choose an earlier date.
- A sale pays into any active wallet in the asset's currency. Undoing it voids the sale movement and keeps the sale in the asset's history (`pastDisposals`).
- Gain or loss shows only for an asset bought with cash: what it sold for (0 when closed) minus what was paid. It is labelled as not counted as income or expense (A3).
- S33 totals are per currency, over active assets: the full value and the user's share. They are never added to wallet balances; net worth is EP-044.
- The S04 Asset field shows only once an asset exists. It lists sold or closed assets too, last and marked, so a later bill can still be linked. Linking posts nothing (a `forAsset` link, ADR-020). S05 names the asset and opens it.
- `sync-push` refuses a plain movement command on an asset's movement, and a valuation or ownership change naming an asset the account does not hold. History uploaded at linking checks each asset movement against its asset and currency.
- CSV and Excel export gain an `asset` column, naming the asset on its movement rows.
- The shared name picker (merchants, products) now offers "Add …" only when a screen gives it a way to create; the S04 asset field does not, as an asset needs its own form.
- Web binds every S33 action to its asset (ADR-047): `record-identity-assets.spec.ts` covers delete, valuation delete and sell or close with the four moves, a typed valuation, offline and a double tap; all 19 cases fail without `RecordScope`. Android, whose record screens are separate stack routes, follows its existing screens.
- On Android the linked records on S33 use the shared transaction row: a plain row let an Arabic amount run past the card and did not open on tap.

## Batch 12 closure and Batch 13 direction (product owner, 2026-12-20)
- Batch 12 full suites done on `main` 0d5b682 (docs/batch-12/verification.md, PR #122); the owner's hands-on test is postponed with no date set. PR #122 is authorized to merge once all mandatory CI checks pass.
- Batch 13 direction approved with enhancements, financial safeguards and execution controls (docs/architecture/batch-13-plan.md, revision 2): EP-042 part 2 (PR A), EP-059 S23 (PR B), EP-043 core (PR C) and screens (PR D), a separate review and approval gate for each, no merge without the owner's approval.
- ADR-029 and ADR-031 directions approved; the safeguards are written into both, which stay proposed until accepted with PR A and PR C.
- PR A financial rules F1 to F4 confirmed (2026-12-20), with: historical acquisition cost for assets owned or received, with no historical cash transaction; known, explicit-zero and unknown cost kept apart, a gain shown whenever the cost is known and "Cost basis unavailable" otherwise; linking or unlinking posts nothing. F6 (investment wallets) final approval reserved until PR C, with its conditions in ADR-031.
- PR #122 stays ready, unmerged, until GitHub billing is resolved and CI passes; mandatory checks are not bypassed.
- Deferred, not to be added to Batch 13: financed asset purchases (EP-117), the investment dashboard (EP-060), net worth (EP-044), external gold price and exchange-rate feeds.

## Batch 13 PR A: S33 income and costs (product owner, 2026-12-21)
- S33's income and costs card applies the reporting rule (ADR-002, DECISIONS.md 2026-11-03) to each linked record, refund and return, as S03 and S23 do, so a record left out of reports is still listed on S33 but no longer counted. S33 and S23 then show the same figures for the same period.

## Batch 13 PR B: S23 Assets dashboard (product owner, 2026-12-20)
The S23 plan (EP-059, batch-13-plan.md, PR B) is approved with Q1 to Q4 as recommended. PR B is built on its own branch, on top of PR A, and does not merge before PR A.
- Q1: an unrealized gain shows for every asset whose cost is known, explicit zero included (F2); assets with unknown cost are left out and counted as "Cost basis unavailable (n)".
- Q2: value, share and ownership are taken as of the period's end, or today if the period ends later. An asset bought after that date, or sold or closed before it, is not counted; its past income, costs and sales stay in their own periods.
- Q3: a refund of a linked expense, or a return of a linked income, matches the asset filter whenever its original does, and counts in its own month.
- Q4: gains on sales cover part and full sales dated in the period; a sale with unknown cost is left out of the total and counted apart; an undone or voided sale counts nothing.
- Clarifications: zero and unknown cost kept apart; an unrealized gain only when cost and value are both known; incomplete figures named; historical ownership, remaining cost, depreciation and valuations as of the date, never later ones; your ownership value first, the full value apart; realized gains, unrealized gains, linked cash flow and values kept apart; upcoming recurring costs always the next 30 days from today, labelled, never in actual figures; every drill-down equal to its figure; currencies never converted. S23 is read only, with no new table, migration, ledger entry or sync change. Catalog counts for F-15.03 only.

Choices made within that approval; the owner reviews them with the PR.
- S23 sits under More after Assets (S33) at `/more/asset-overview` on web and Android, and S33's totals card links to it.
- The drill-downs use a new S19 facet, Assets (`asset` in the address), listed in the S03 filter sheet once an asset exists and shown as a removable chip. It matches a transaction linked to an asset (`forAsset`, ADR-020), and a refund or return through its original. Like every filter it lives in links only.
- Linked income and costs are summed from the same S03 rows the drill-down lists, as on S21, so reporting flags apply as on S03. S33's own income and costs card applies the same rule (PR A, 2026-12-21), so the two agree.
- The drill-down from S23 names every live asset, so S03 shows one chip per asset.
- A voided linked record is listed by S03, marked voided, and counts in no figure, as everywhere.
- Upcoming recurring costs are the expense dates of rules linked to an asset (PR A's rule asset) from today for 30 days, in the chosen currency; a rule's transfers and income are left out.
- By type shows your value per kind as bars beside their figures; values are never negative, so no donut is needed.

## Batch 13 PR C: EP-043 core (product owner, 2026-12-21)
The PR C plan is approved with Q1 to Q5 as recommended and the owner's clarifications (sections 6 to 10), written into ADR-031 and docs/architecture/batch-13-plan.md. PR C is the core only, built on PR B, with no screens; PR D needs its own authorization. No investment dashboard (EP-060), net worth (EP-044) or external price feed.

## EP-043 PR C implementation notes (2026-12-21)
Choices made within that approval; the owner reviews them with the PR.
- A holding is made by its first purchase, in the same command; after that it changes only through `holding.buy`, `holding.sell`, `holding.voidTrade`, `holding.annotate` and `holding.void`, which `sync-push` replays. Each trade is its own record (`holding_trades`), with its movement (`HOLDING_BUY` or `HOLDING_SELL`); a plain movement command cannot change a trade's cash.
- One live holding per form, purity and cost currency; a second purchase of the same names the existing one. A price names the form as well as the purity, so a bar price never values jewellery.
- Troy ounces and tolas are converted once, at entry, to 0.0000001 g, half away from zero; the entered weight and unit are kept on the trade. Equivalent finenesses are stored once (999.90 is 999.9).
- A trade's date is a local date, stored at 12:00 local time, as asset dates are. Same-day trades apply in recording order, then by id.
- Tracking is stored only as `investmentPeriods` on the wallet; the wallet is an investment while its last period is open (no separate `isInvestment` flag, which would duplicate it). A wallet with any period is stored at wallet schema version 3, on every later write too, so an app before EP-043 holds it rather than writing it back without them (ADR-051).
- The cost currency is the profile's base currency when tracking starts; a wallet already in the base currency cannot be tracked, as its cost would be its own amount. Starting and ending tracking are dated now; starting again must come after the last end.
- A period's opening quantity is the wallet's balance from all entries dated up to its start, back-dated ones included, as those are the money held when tracking began.
- Money moving through a tracked wallet is classified per entry: a live transfer from a wallet in the cost currency is a purchase (cost is the leaving amount, a fee stays an expense); a live transfer to one is a sale; a transfer between tracked wallets of the same currency and cost currency carries cost; everything else in is uncosted, and everything else out removes costed and uncosted quantity in proportion. Nothing goes below zero; when more leaves than the period holds, the excess is uncosted.
- An investment wallet's value and unrealized gain use the ADR-038 rate table: shown only with a rate for the wallet's currency in the cost currency, labelled as an estimate; never a rate inferred from trades.
- Total wallet holdings gains an Investment line (`investmentMinor`, null when no wallet is tracked), so Home and S06 can show it in PR D; Available cash leaves tracked wallets out. No existing wallet is tracked, so no figure changes for existing data.
- Trade photos are a new attachment subject (`holdingTrade`), attachments schema version 3.
- CSV and Excel gain a `holding` column naming the holding on its movement rows; import reads them as plain movements, as asset movements. Holdings, trades and prices are not exported.
- Backups move to format 13 with the three tables; formats 1 to 12 restore with none. SQLite migration 25, IndexedDB version 25, cloud migration 20261222000000_holdings.sql (three tables with RLS, without the copied one-row-per-owner index, EP-100).
- Conflict review offers no "Use my version" for a holding change; the user keeps the synced version and redoes the action, as for assets and financed records. Two devices selling offline cannot together sell more than is held: the server refuses the second push, which waits for review (sync test 34).
- Size: at 1,000 trades and 1,000 transfers, a trade saves in 23 ms p95, the holdings view reads in 6 ms p95 and the investment wallets view in 12 ms p95 (Node, SQLite in memory, not a phone; `EP043_BENCH=1`), well under the EP-037 targets.

## Batch 13 PRs A to C merged (product owner, 2026-12-21)
- The owner approved merging PR #123 (EP-042 part 2), PR #124 (EP-059, S23) and PR #125 (EP-043 core) in that order, each after its CI checks passed: merged as 72598a6, 9d7cf8d and 1d7106b.
- ADR-029 accepted with PR #123, and ADR-031 accepted with PR #125, each with the safeguards and clarifications written into it.
- EP-042 and EP-059 Done; financed asset purchases stay EP-117. EP-043 stays In progress: PR D (screens) needs the owner's separate authorization.
- Full suites and the owner's hands-on test stay at the end of Batch 13.

## Batch 13 PR D: EP-043 screens (product owner, 2026-12-22)
The PR D plan is approved with Q1 and Q2 as recommended and the owner's clarifications. PR D adds screens only, on web and Android: no new table, migration, ledger command or backup format.
- Gold holdings follow the financial reporting already approved for assets: purchases and sales are capital movements (`HOLDING_BUY`, `HOLDING_SELL`), never ordinary income or expense; realized and unrealized gains are investment performance only, kept apart from income and expense reports; fees follow ADR-031 and ADR-003. ADR-029, ADR-031 and ADR-047 are unchanged.
- Q1: no net worth figure; EP-044 stays deferred. PR D checks instead that each gold holding and each investment wallet counts once in the S34 totals; a tracked wallet leaves Available cash and counts on the Investment line of Total wallet holdings, never in both; gold never appears in wallet totals; the figures stay usable for EP-044.
- Q2, valuation status of gold prices and exchange rates, display only: 0 to 7 days old "Recent recorded valuation", 8 to 30 days "Estimated valuation" with its age, over 30 days "Outdated estimate" with a warning and its age; a missing price or rate "Valuation unavailable" with Add price or Add rate. The recorded date always shows; a manual price is never called a live market price. Age never changes a figure, a stored price or a balance.
- Incomplete valuations: a missing price, a missing rate or an unknown cost is never read as zero. Totals stay per currency, say when they are incomplete and how many holdings are valued; unrealized gains cover only the valued holdings and are never presented as the whole portfolio's performance; cost and realized gains stay shown where known.
- Screens: S34 Investments under More, after the Assets dashboard (S23); holding detail and the buy and sell forms; an Investment section on S07 for bank and other wallets (start and end tracking, opening cost, figures; Buy and Sell open S04's transfer form prefilled, as ADR-031 makes them transfers); S03 and S07 rows of a trade open its holding.
- Tests: targeted tests during PR D and CI before merge approval; the full Batch 13 web and Android suites after PR D merges, in a verification PR, with the iOS status recorded. Batch 12 and Batch 13 hands-on acceptance stay pending. Catalog counts only; no PDF or review page.

## EP-043 PR D implementation notes (2026-12-22)
Choices made within that approval; the owner reviews them with the PR.
- Addresses: S34 is `/more/investments` on web and Android; a holding is `/holding/#id=…` and the buy and sell form `/holding/trade/#side=…&id=…` on web (ADR-046), the stack routes `holding` and `holding-trade` on Android.
- S03 lists transactions, not movements, so a trade shows on S07 only, as asset movements do; its S07 row opens the holding. The S07 labels stay "Investment purchase" and "Investment sale" (EP-035, 2026-11-05).
- S34's gold totals are worked out per currency from the holdings: "Cost of what you hold" covers every held holding, as cost is known without a price; value and unrealized gain cover only holdings with a price, beside "n of m valued" and a notice when any is missing. A sold holding is listed under "Sold (n)" and keeps its realized gain in the total. A holding held for review (a sale from another device waiting) is counted apart and in no figure. PR C's `holdingsView` totals are unchanged.
- Investment wallet totals are per cost currency, over periods still open; realized gains include ended periods. A wallet is valued only with a rate in the ADR-038 table, and its status is that rate's date. Its average acquisition rate is shown only, worked out from the known-cost amount and its cost, to 6 decimal places as transfer rates are.
- The sale preview uses the same position rules as the saved sale (dated at noon local time, after every stored trade), so what the preview says is what is stored. A trade's rate is always typed; the rate table is never used for a trade (Q4).
- S07's Buy opens S04's transfer with the wallet as destination (a new S04 parameter, `to`, web and Android), Sell with it as source. Nothing is posted until S04 saves.
- An empty opening cost stays unknown, never zero; "0" is an explicit zero.
- A trade's merchant and photos are not on the screens: the buy command has no merchant field, and trade photos (PR C's `holdingTrade` attachment subject) wait for a later item.
- Web binds every holding action (void a trade, delete a price or holding, add a price, edit details, save a trade) to its holding (ADR-047), tested with the four moves; Android, whose record screens are separate stack routes, follows its existing screens.

## Release 2 completion plan (product owner, 2026-12-23)
The plan in docs/architecture/release-2-plan.md is approved with D1 to D15 and the owner's clarifications (section 10); it is the single plan for the rest of R2. Batches 14 and 15 are authorized; no PR merges without the owner's explicit approval.
- Batch 14: EP-117, EP-044, EP-054, EP-055, EP-060, EP-061 and EP-062, in two streams: the shared financial position, dashboard framework and screens (A), and EP-117's core (B). Batch 15: EP-103, EP-087 and the EP-074 gaps, after EP-117's core.
- Net worth (S27): per currency, an optional estimate at ADR-038 rates, a 12-month trend from the balances, valuations, prices and rates of each date (today's prices only when labelled an estimate); missing values shown as incomplete, never zero; each wallet, investment, asset, receivable and liability counted once.
- ADR-054 approved: a financed asset's acquisition cost is the down payment plus the financed principal; financing charges stay separate expenses (ADR-021).
- Investment performance: simple gain over cost, never presented as annualized; realized and unrealized gains apart.
- S25 adds spending by participant and event history (F-10.04, F-10.05 accepted; the catalog version goes up). S26 compares only by product, compatible unit and currency.
- Settings sync (EP-103): start of week, budget warning, balance-excluded entries and Hijri dates; the latest valid change wins; language, theme and app lock stay on each device.
- `expo-contacts` approved (EP-087), Expo SDK 58 version pinned; permission asked only when the user starts an import; only chosen contacts and needed fields; nothing uploaded beyond the people records the user keeps.
- EP-074 starts with a gap audit; minor non-breaking fixes need no separate approval. EP-101 stays a documented limitation. EP-118 is registered only. No Batch 16 code; EP-067 stays on hold.
- One combined full web, Android and cloud run for Batches 14 and 15, with one screenshot set, report and hands-on checklist.

## Batch 14 implementation notes (2026-12-23)
Choices made within the approved plan; the owner reviews them with each PR.

PR 14-1, shared financial position and net worth core (EP-044):
- One pure function in `packages/domain` (`financialPositions`) works out every figure of a date, per currency, from the ledger's daily wallet totals, assets with their valuations and ownership, gold holdings with their trades and prices, and debts with their payments. S27, the investment dashboard and later reports read it; no screen adds figures of its own.
- Each item counts once: a wallet tracked as an investment on the date counts on the investment line and not as cash; a credit wallet below zero counts as a liability and above zero as an asset; an asset counts at the user's share of its value on that date; gold counts only while held.
- An investment wallet counts at its own balance in its own currency, as a wallet does, so no rate is needed.
- Trend points use the balances, valuations, ownership, prices and debts recorded up to each month end. An asset with no valuation by then counts at its acquisition value, which is dated. Gold with no price by then is listed as missing and left out, never counted as zero.
- The combined estimate converts today's figures only, at ADR-038 rates. Those rates keep no history, so trend points stay per currency and are never converted.
- Deleted wallets are left out, as on S06.

PR 14-2, financed asset purchases core (EP-117, ADR-054):
- The financed principal and its debt are stored on the asset as `financing` (debt id and principal), and the debt names its asset as `sourceAssetId`. Asset records with it are schema version 3, and debts version 4, so an app before EP-117 holds both rather than changing them (ADR-051).
- A price correction keeps the down payment and changes the financed principal only, with no cash. It is refused when the principal repaid has changed on another device since the form opened, when what is owed would fall below zero on any date, and when the new price is at or below the down payment.
- An asset with a down payment is sold or closed, never deleted (A6). One bought with nothing down can be deleted only while no payment is active; its debt and charges are voided with it.
- S21's cash figures leave out a financed asset's down payment, as it is an `ASSET_BUY` capital movement, not a debt payment (ADR-021). S21 shows the debt as owed. Showing the asset beside it comes with the screens (PR 14-4).
- The history uploaded at linking checks that a financed asset and its debt name each other, in one currency, from the upload or the account.

PR 14-3, dashboard framework v2 (EP-054, EP-055):
- S08, S10, S21 and S23 keep their filters in the web address (ADR-046) and in Android route parameters, through one codec in `packages/application`. A reload, Back or a link opens them as they were left.
- Default values are left out of the address, so S08 on the current month and the other dashboards on This month keep a plain address. A value the codec cannot read falls back to the default. This covers an unknown range, a date that does not exist, an end before the start and an unknown currency code, and the codec never guesses a value.
- S10's wallet, category, tag and event filters stay in the screen, as before. Only the period, currency and trend unit go into the address.
- S10, S21 and S23 draw their period, custom dates and currency with one shared filter bar, with their own labels, test ids and order. S08 keeps its month buttons. No figure or query changes.

PR 14-4, S27, S24 and the EP-117 screens (EP-044, EP-060, EP-117):
- S27 Net worth and S24 Investment overview sit under More, after Investments (S34). Their only filter is the currency, kept in the address like the 14-3 dashboards. Web uses `/more/net-worth` and `/more/investment-overview`; Android uses the same paths on the More stack.
- S24's history covers 12 months, each at its month end and today for the current month. Gold uses the trades and prices dated up to each date. Investment wallets show cost and realized gains only for past months: rates keep no history (ADR-038), so a past value would mean using today's rate for an earlier date (D3). Gains are simple gains over cost, rounded toward zero, never annualized (D5).
- S27's combined estimate is today's only, at the user's rates, labelled as on S06. The trend stays in the chosen currency, and a month with unpriced gold is marked incomplete.
- "This is an asset" on Buy in installments replaces the category with the asset's name, type and share. The asset's value when acquired is its full price, and the form saves through `asset.acquireFinanced` (ADR-054).
- A financed asset's debt holds only the financed principal, because its down payment is an `ASSET_BUY` movement and not a payment. So S15 hides its "Price" and "Down payment" lines and links to the asset, where the full figures are. Such a debt cannot be voided on its own, as a financed purchase's cannot.
- S33's "Correct the price" is offered while the asset is held and its debt is open and not written off. On web it is bound to its asset (ADR-047); `financed-assets.spec.ts` covers the four moves. Android follows its existing record screens.

PR 14-5, S25 and S26 (EP-061, EP-062):
- S25 Events overview sits under More after Events (S29), at `/more/event-overview`. S26 Price overview sits after Products (S32), at `/more/price-overview`. Both keep their filters in the address, like the 14-3 dashboards.
- S25 shows every event by default. This year, last year and a custom range keep the events whose dates meet the period; an event with no end date runs to today. It shows one currency at a time, and an event's budget only when the budget is in that currency (ADR-045).
- Each event's figures on S25 are its own S29 figures. The totals add them up. An expense belongs to at most one event (D5), so none counts twice.
- Spending by person adds up every listed event's shares, as S29 does for one event (EP-040, D9). The people rows, Not attributed and Unallocated add up to the net (F-10.04). Each figure opens S03 on the listed events, the currency, and their expenses and refunds.
- Each event shows its top three categories, with their share of the event's net, rounded down. No share is shown when the net is zero or below.
- S26 shows one card per product and comparable unit, in the chosen currency, with the price per unit of each purchase and the lowest price at each merchant. Prices are compared exactly, and the cheapest is listed first. Receipts with only a typed name are grouped as "No merchant" (M3). A note counts the products whose prices are only in other currencies. Nothing is converted (ADR-053).
- S29's budget bar and date line are shared with S25 on web and Android. S29 looks the same as before.
- F-10.04 and F-10.05 become Accepted with this PR (D6). The catalog changes once, at the end of the batch, with its counts.

## Batch 15 PR 1: EP-103 implementation notes (2026-12-23)
Choices made within the approved plan (D8); the owner reviews them with the PR.
- The four settings live in one synced `profile_settings` record per profile, with an id derived from it (UUID v5), alongside each device's own value. A field the record holds wins; a field it leaves null keeps this device's value. So a device that has not changed a setting since this update, an older app and an older backup all keep their own.
- Each change on S16 writes this device's value and the record. Language, theme, app lock and the device switch for reminders stay on each device; base currency stays on the profile.
- Clashes use the Home preferences rule (Batch 8, D5): fields changed on one device keep that change, and a setting changed on both takes the newer change, with no review. When both devices create the record offline, it merges field by field from an empty start.
- Storage: SQLite migration 26, IndexedDB version 26, backup format 14 (formats 1 to 13 restore with no record), cloud migration 20261223000000_profile_settings.sql (RLS, read-only for clients, writes through `sync-push`). The copied one-row-per-owner index is dropped as on the other tables (EP-100), as the derived id already gives one record.
- Settings post nothing; sync test 36 checks two devices converging, the newer change winning and no ledger entry.

## Batch 15 PR 2: EP-087 implementation notes (2026-12-23)
Choices made within the approved plan (D9); the owner reviews them with the PR.
- The permission is asked when the import screen opens, reached only from "Import from contacts" on S14; S14 never asks or reads. Contacts are read with name and phone numbers only, into memory, for that screen. Android only; web is unchanged.
- Each chosen contact gives one person: its name tidied and cut to 80 characters, and the first number the person form accepts, as typed. A refused number is dropped and the person kept; a contact with no name is named by its number; one with neither is not listed. No group and no note.
- A contact matches a person who is not deleted (archived ones included) by name, ignoring case and extra spaces, or by phone number compared as digits with a leading 00 read as +, only from 6 digits. A match shows "Already in People" and starts unticked, but can still be ticked.
- Each contact keeps the id it got when the list opened, so a double tap or a retry adds nobody twice.
- A refused permission shows how to allow it in Android Settings, with "Open settings" and "Add person"; a read error offers "Try again". After an import S14 shows "Saved", and TalkBack also says "People added: n".
- `expo-contacts` 58.0.12; the `WRITE_CONTACTS` permission its plugin adds is blocked, so only `READ_CONTACTS` is requested.

## Batch 15 PR 3: EP-074 G1 and G2 (product owner, 2026-12-23)
The owner put G1 and G2 of the EP-074 gap audit (docs/architecture/ep-074-gap-audit.md) into 15-3; G3 to G6 stay as the audit recommends.

Choices made within that approval; the owner reviews them with the PR.
- G1: one `Fact` per app in `components/`. On web it keeps both markups in use: the value carries the test id, or the Home widgets' whole line does (`rowTestId`). On Android a screen may pass its own line style, so S05, the refund detail, S15, S26 and S32 keep their spacing. The "label: value" text lines on S28 and S33 are a different look and stay.
- G2: `CurrencyAmountInput` gains a compact form: an ordinary field with the currency beside the digits, for amounts that are not the form's main figure. The large form stays on S04, the refund form, S13, S20, S28, S29, S33 and the holding form.
- Every field keeps its label, id or test id, keyboard, parsing, validation and error. A screen that shows an error or hint of its own keeps it, and the field still points to it. Labels that already name the currency keep it.
- Rates, percentages (a "For" share in percent, an asset share), the S19 amount filter and the credit terms on S07 stay plain. A field whose currency is not yet known (no wallet chosen) shows none.

## More grouping and "Pay card" (product owner, 2026-12-24)
Approved as proposed, in one PR.
- F-19.11 (OD-37): More lists its destinations in seven groups by topic: Money (Wallets, Savings goals, Debts, Debt overview, Net worth), Assets and investments (Assets, Assets dashboard, Investments, Investment overview), Planning and reports (Statistics, Recurring, Templates), People and events (People, Family spending, Events, Event overview), Shopping (Merchants, Products, Price overview), Organize (Categories, Tags), App (Settings, Cloud and sync). Screen ids and routes are unchanged.
- F-05.06: "Pay card" on S07 of a credit wallet opens S04 as a transfer into the card, with what is left to pay on the last statement filled in. Nothing posts until Save; a repayment stays an ordinary transfer and is never an expense (INV-D14).

Choices made within that approval; the owner reviews them with the PR.
- The money leaves another active wallet: one in the card's currency that is not a credit wallet when there is one, else another in its currency, else the first other wallet. The amount is filled in only when that wallet is in the card's currency, and only while something is left to pay; without a statement cycle it is left empty. The user can change both before saving.
- "Pay card" shows only on an active credit wallet (not archived or deleted), on web and Android.
- S04's address gains `amount` (minor units of the card's currency), read only with `to`.
- Found and fixed on Android: the Add tab took a link naming only a type and a destination as "type only" and dropped the destination, so S07's Buy on an investment wallet (EP-043) opened without it. A link that names a destination now opens a fresh form. A transfer link also never uses its destination as the source.

## Hands-on tests of Batches 12 to 16 (product owner, 2026-12-24)
- The owner finished the hands-on tests of Batches 12 to 15 and of PR #140 (More grouping, "Pay card"), with no findings reported (docs/batch-13/hands-on-checklist.md, docs/batch-15/hands-on-checklist.md). This closes the hands-on test postponed for Batch 12 (2026-12-20) and pending for Batch 13.
- Still open before release: the EP-025 screen-reader passes and the Xiaomi phone run (exact model to confirm), and EP-110.

## Preferred dashboard (F-15.16, product owner, 2026-12-24)
The plan is approved with D1 to D4 as recommended, in one PR, with the catalog corrections.
- D1: the choice applies only when the app starts; the Home tab keeps showing Home.
- D2: phones and wide screens keep their own choice, as the other Home preferences do.
- D3: the choice is in S16 General, "Opens with".
- D4: a link, shortcut or reminder that opens a screen still opens that screen.

Choices made within that approval; the owner reviews them with the PR.
- The choice is an optional `preferredDashboard` field (a screen id) on the existing Home preferences record. ADR-051 makes a new top-level optional field additive, so the schema version stays 1, rather than going to 2 as the plan said. No migration, cloud change or backup format change; the field is left out while the choice is Home.
- The choices are Home, Budgets (the tab), then Statistics and the dashboards S21 to S27 in the More hub's order. A screen this app does not offer (from a newer app) is kept and opens Home.
- The app moves to the chosen screen once per run (a page load on web, a process on Android), only when it started on Home and before any move away from it. The move is a push, so Back returns to Home.
- Web shows a select in the General row, saying whether it applies to phones or wide screens. Android opens a sub-page with a choice list, as for the base currency.

## Open items still needing outside input
- Legal review of Saudi data-protection requirements, cloud region and retention (ADR-008). Its scope now includes family, property and investment data, and any AI provider.
- Hijri date display: decided as display only (EP-096, 2026-11-15). (The write-off reporting flag is settled by Batch 6 D8.) (Refund rules are now in ADR-025.)
- AI provider, on-device or server processing, and paid-service approval, before EP-046 and EP-047.

## EP-022 scope (product owner, 2026-11-14)
- EP-084 (refund annotate) is added and built with EP-022, so refund note edits merge as metadata instead of raising financial conflicts. ADR-039 is proposed for it (supersedes ADR-025 in part).
- At EP-022's merge: one catalog update, the review page republished (it lags since PR #48), and one hands-on test covering EP-021 and EP-022.
- The EP-022 plan (docs/architecture/ep-022-plan.md) is approved with D1 to D12 as recommended: two PRs in turn, core with EP-084 (PR A) and then screens (PR B), with a stop after PR A. ADR-039 stays proposed until the owner accepts its text.

## EP-022 PR A implementation notes (2026-11-14)
Choices made within the approved plan; the owner reviews them with the PR.
- Recurring postings derive their entry ids (ADR-027), so a refused posting and the other device's posting of the same occurrence share ids. The SQLite schema blocks any change to an entry, so the server's entry is kept beside the held-out one (`sync.replacedEntries`) and read in its place. No stored entry changes and no migration.
- A refused new record (D8) is voided and hidden on this device only, so it counts in no balance, report or refund cap. It was never synced, so nothing posts.
- A version conflict waits for the pull before it is set aside, so a settings record can still merge field by field as in EP-021. Any other refusal is set aside at once.
- The outbox now keeps the stored record each change started from for every table, not only settings records. Changes queued before this update have none, so their records stay as they are when set aside.
- `refund.annotate` adds no `record_revisions` row, as `refund.link` adds none (ADR-039).
- Changes that need no question are merged after each sync; a merge that fails stays for review and does not fail the sync.
- "Use my version" on a settings record writes it again as a change without a command. Financial records always go through a ledger command.
- This supersedes, for refunds, the EP-063 PR B note that a refund's note or category edit reverses and reposts (EP-084).

## EP-022 PR B implementation notes (2026-11-15)
Choices made within the approved plan; the owner reviews them with the PR.
- The review list sits inside S17, with no screen id of its own, as S19 sits inside S03.
- Each differing detail shows as two lines, "Synced version" and "This device", rather than a table, so it fits 320 px and mirrors in Arabic.
- A refused new record and a defect offer Discard only; a voided synced copy offers "Add as a new transaction" for transactions and transfers, which opens S04 as a copy of this device's version and closes the conflict when saved.
- The banner is not dismissible and links to the review list; S03 rows carry a "Needs review" mark; S05 shows the record's conflict with its choices.
- The PR #52 report listed a full web E2E run that used a build from before PR A, because the suite serves `apps/web/out` without rebuilding. PR B reran it on a fresh build that includes PR A.

## EP-023 deferred (product owner, 2026-11-15)
- EP-023 (admin portal) is deferred until just before the first cloud project, and stays in R1 at P2. Sync works without it, and while the owner alone runs the local stack, suspension, the minimum data format and health checks are done by hand on the database.
- The draft plan (docs/architecture/ep-023-plan.md, D1 to D10) is kept, not approved; it is reviewed again when EP-023 is picked up.
- EP-025 (cross-platform quality suite) is next.

## EP-025 plan (product owner, 2026-11-15)
The plan in docs/architecture/ep-025-plan.md is approved with D1 to D10 as recommended: two PRs in turn, with a stop after PR A for the owner's manual screen-reader passes and the phone run.
- D1: EP-025 is done for web and Android; iOS, VoiceOver and real Safari move to a new gate, EP-086, before any iOS release. R1 may ship on Android and web first.
- D2: AT-08 moves to EP-016's done-when; R1 covers it at the domain level only.
- D7: `pnpm audit --prod` is approved (it sends package names and versions to the npm registry).
- D8: a Chromium-only web E2E job is added to CI on pull requests.
- The owner has an iPhone: EP-025's manual pass adds the web app in Safari on it, served from this machine over the home network, for real Safari and VoiceOver on web. The native iOS app waits for EP-086, on a rented or borrowed Mac (paid services only with the owner's go-ahead).
- D9: the EP-037 benchmark and core Maestro flows run on the owner's Xiaomi; the exact model, USB debugging and agreement to replace the installed app are still needed.

## CI runs less often (product owner, 2026-11-28)
GitHub Actions stopped starting jobs on 2026-11-28: the repository is private, and the free plan's 2,000 minutes a month were used up (about 25 minutes a push).
- CI runs on pull requests that are ready for review, on every push after that, and by hand (Run workflow). Draft PRs and pushes to `main` run nothing; a newer push cancels the older run. EP-025 D8 (Chromium E2E on pull requests) holds for every PR that is ready for review.
- PRs are opened as drafts while work goes on, and marked ready when they are.
- While minutes are out, a PR may merge on the same checks run locally, with their results in the PR and the owner's explicit OK. #69 and #71 merged this way on 2026-11-28.
- Next.js 16.4.3 to 16.4.6 (web), for the Next.js advisories patched in 16.4.5; 16.4.3 refused to build (PR #71).

## EP-038 plan: installment purchases and schedules (product owner, 2026-12-03)
The plan in docs/architecture/ep-038-plan.md is approved with amendments; revision 2 reconciles them. PR A starts only after the owner answers Q1 to Q6 and the deferrals (plan, sections 9 and 10).
- Approved as recommended: D1 (ADR-030 accepted, its Open section answered by D3 and D7), D2 (financed assets wait for EP-042), D3 (a schedule never changes what is owed), D5 (payments fill items oldest first, derived), D8 (a dedicated installment purchase workflow), D9 (no split), D12 (new optional fields and higher schema versions for financed records), D13 (schedule tables sync; a correction against a payment goes to review), D14 (three PRs, a stop after each).
- D4, amended: three early-payment choices, the effect shown first: keep the schedule and finish earlier (default), reduce later installments with the same final date, or settle in full. Settling never assumes future charges disappear.
- D6, amended: price, down payment, financed principal, charges (financing, administrative, late payment), amount owed and total remaining payable are shown apart. Each charge is paid now or added to what is owed, and recognized once as an expense; an added charge carries `financedByDebtId`, so ADR-021's always-counts rule covers it unchanged.
- D7, amended: one reminder setting per debt for every installment: before, on the day, and an optional overdue reminder (off by default); partly paid items still remind; paid items cancel; rescheduling updates. Reuses ADR-043; notifications never show an amount. Supersedes EP-033 D4 for debt installments only.
- D10, amended: a price correction is not a refund. Refunds of a financed purchase are not in EP-038; proposed as EP-104. The limitation is shown on S05; the data model leaves room for it; no workaround.
- D11, amended: a write-off closes what is owed with no wallet transaction, keeps the purchase expense and all history, and records amount, date and reason.
- D15 to D26 added (plan, section 8): weekly, monthly, quarterly and custom dates; zero-interest and fixed charges, no variable rates; rounding in the last installment; no overpayment; several payments per installment; re-derive after a reversal; currency integrity; full audit trail; separate expense, budget, cash flow, debt and commitments; atomic creation and correction; owed, remaining charges and total payable shown apart; banks, merchants, individuals and BNPL providers as people or names, with no integration.

## EP-038 answers to Q1 to Q6 (product owner, 2026-12-03)
Q1 to Q6 approved as recommended, with clarifications; the plan (revision 3, sections 9, 10 and 15) records them. PR A is authorized; PR B and PR C each need the owner's approval, and no PR merges without it.
- Q1: a charge added to what is owed can be rebated: one atomic command, no wallet movement; the charge keeps its original amount and a list of dated rebates; a rebate never exceeds what is left of the charge or the amount owed. The amount owed falls from the rebate's date; the expense falls in the charge's own month (its replacement keeps the charge's date, as a price correction keeps the purchase's). The app has no closed periods: that month's reports show the lower figure from then on.
- Q2: one "Amount owed", with the breakdown kept and shown (original price, down payment, original financed principal, charges added, total original obligation, repayments, rebates and adjustments, write-offs). No outstanding principal or remaining charge is calculated.
- Q3: one overdue reminder 1 day after the due date, off by default, no repeats; partly paid items still remind; paid, cancelled, settled or superseded items do not.
- Q4: write-offs keep amount, date, reason and recording time; reopening keeps them in an append-only list with the reopening time; only the current write-off lowers what is owed. Optional fields are sufficient; a debt carrying them is stored at debt schema version 2 so older apps cannot reopen it and lose the history.
- Q5: a rebate of charges uses Q1; any other discount is a write-off of kind "settlement discount"; one early-settlement command adds payment, rebates and discount up exactly to the amount owed, so no amount is counted twice. The purchase expense never changes. Such a debt reads Settled.
- Q6: charges only on debts the user owes.
- EP-104 (financed purchase refunds, P1, R2) and EP-105 (partial forgiveness and charges on money lent, P2, R2) added to the backlog.

Choices made within that approval (PR A); the owner reviews them with the PR.
- Every transaction sits in a wallet, so a financed purchase and a charge added to the debt are recorded in a wallet in the debt's currency (by default the down payment's), with no effect on its balance, as a balance-excluded expense is today.
- A payment carries the debt's principal plus added charges as the device saw them; when a correction, charge or rebate from another device changed it, the server refuses the payment and it waits for review. A correction or rebate carries the principal repaid as the device saw it, for the same reason (ADR-021).
- No backup format change in PR A: the backup header's table schema versions (transactions 4, debts 2) already make an older app refuse a file holding financed records. Format 7 comes with the schedule tables in PR B.
- CSV and Excel reuse the `debt_id` column for a financed purchase and its charges; they import as plain expenses with their flags, as debt movements do (Batch 6 D10).

## EP-038 PR A implementation notes (2026-12-03)
Choices made within the approved plan; the owner reviews them with the PR.
- A payment toward a financed purchase cannot be dated before the purchase, and the debt keeps the purchase's date when the purchase's date moves (found while testing; other debts are unchanged).
- A purchase recorded in a wallet of another currency is a purchase in that currency: the debt takes the wallet's currency, and the down payment and charges must be in it too.
- A charge paid now carries its debt (`debtCharge`) but not `financedByDebtId`, as it moved cash; both kinds change only through the debt's commands, and take no refund until EP-104.
- A financed purchase's debt can be paid down to zero by rebates and discount only through `debt.settleEarly`, which needs a final payment above zero; a debt left with nothing to pay is closed by a rebate or a write-off on its own.
- The early settlement, correction and rebate use cases derive their record ids from the action's idempotency key, and the early settlement reads what is owed once, when its form opens, so a retry sends the same command and replays.
- A server refusal of a payment because the debt changed is a version conflict, shown in review as a conflict (not as a refused new record).
- S15's "owed after each payment" counts charges added and rebates on their own dates; a price correction restates the price from the start.
- `sync-push` needs no change of its own: it replays the new commands with the shared domain code. No cloud migration: the new fields live in each record's `data`.

## EP-038 rebate timing and PR A review (product owner, 2026-12-03)
- Rebate timing confirmed as built: a charge rebate lowers the financing expense in the original charge's month, and that month's reports, budgets and statistics are recalculated. The rebate keeps its own date apart from the charge's date; the amount owed falls from the rebate's date; the original charge and each rebate stay in the audit trail; a rebate never exceeds what is left of the charge or the amount owed; it is never income and moves no cash; a repeated rebate applies once. If closed accounting periods are introduced, this timing is reassessed. Not written into an ADR: no accepted ADR covers rebates (ADR-021 and ADR-030 are unchanged), so the plan (section 9, Q1) and this log hold it.
- PR #91 may merge once the final review finds no open risk; PR B may then start on its own branch and PR. PR #84 stays separate.

Found in the final review of PR A (fixed in PR #91).
- Conflict review: "Use my version" is not offered when a conflict holds a financed purchase's ledger change, a debt charge, a rebate, a price correction or a write-off's history. It would have re-applied the debt through the plain debt edit, which a financed debt refuses and which drops a charge or rebate on another debt without saying so. "Keep the synced version" stays, and the user redoes the action. A write-off applied again from review keeps its reason.
- Known limitation: an app older than EP-038 that receives a financed debt by sync reads it as newer and cannot change it, but can still record a payment toward it, as payments are their own records. Its outstanding figure leaves out charges added to the debt, so it may offer to record part of a payment as a new opposite debt; the server replays every payment with current rules, refuses that one and sends it to review, so nothing wrong reaches the account.

## EP-038 PR B implementation notes (2026-12-03)
Choices made within the approved plan (section 6; D3, D4, D5, D7, D13, D15, D17, D19, D20, D22, Q3); the owner reviews them with the PR.
- Schedules are two synced tables, `debt_schedule_versions` and `debt_schedule_items` (as ADR-021 names them), written by their repository, not by a ledger command: they post nothing, so the server needs no replay to keep balances right. The application checks a version against the debt before saving it. They never change once written, so a clash of two devices is always a new record clash and goes to review whole; no field merge can mix two plans (D13).
- Each version records the principal repaid (down payment left out) when it was made. Payments up to it count against the earlier installments it keeps, and later payments fill the rest oldest first. Without it, "reduce later installments" would count an early payment twice. Allocation stays derived from payments, never stored (D5).
- A first version starts on the debt's date; a later one starts today or later, on or after the latest one (the same day is allowed: the later version wins). Past installments and earlier versions never change (D22).
- A version must add up, with the installments it keeps, to exactly what is owed when it is made. When a charge, rebate, correction or a payment from before changes what is owed, the schedule says it no longer matches and offers to plan the rest again (same dates, amounts spread evenly), as D4's "reduce later installments" does.
- Payments still cover what is owed even beyond the schedule; a settled, written-off or voided debt closes the installments left, which then never show as overdue or remind.
- A debt with a schedule reminds of each unpaid installment of the schedule in force, with its existing reminder choice, and needs no due date of its own; its single due date then reminds nothing and leaves Coming up and the calendar to the installments. The overdue reminder is a new optional debt field (`overdueReminder`, metadata, off when absent), set from the debt form; the notification says "Was due yesterday and is not fully paid", never an amount.
- Home's Coming up lists installments due within 7 days or overdue, as debt rows with the installment's principal still due; the expected interest goes with the row as a forecast, never counted. The S20 calendar shows installments still due.
- Backups move to format 7 with the two tables; formats 1 to 6 restore with no schedules. SQLite migration 19 and IndexedDB version 19 add the two empty tables; cloud migration `20261203000000_debt_schedules.sql` adds them with RLS, without the copied one-row-per-owner index (EP-100), and keeps every earlier table in `ep_sync_table` and `pull_changes`.
- CSV and Excel leave schedules out, as they leave goals out: they are plans, not records of money.

## EP-038 PR C implementation notes (2026-12-03)
Choices made within the approved plan (section 6; D4, D6, D7, D8, D11, Q1 to Q5); the owner reviews them with the PR.
- One form layer in `packages/application` (`installments.ts`) parses, previews and saves for web and Android; every write is a PR A or PR B use case, and the form adds no rule of its own.
- Buy in installments saves the purchase, its debt, down payment and charges as one command, then the schedule's first version. The schedule is a plan only: if it cannot be saved, the purchase stands and the schedule can be added from S15.
- The first installment defaults to one month after today (D15), editable.
- S04 offers "Buy in installments" on a new expense (not on a split, an occurrence or an edit) and hands over what is typed; S05 links a financed purchase and a charge to its debt and offers no delete or refund (D10); S03 marks them "Paid in installments".
- S15 shows a Financing card with the Q2 breakdown, the schedule with its progress and a notice with "Plan the rest again" when it no longer matches what is owed, the charges with Rebate and Cancel, and the write-off history. Its actions are Settle in full, Lower later installments (Add a schedule when there is none) and, on a debt the user owes, Add a charge (Q6).
- The write-off asks for an optional reason (Q4) in a panel on web and a card on Android, instead of the confirmation dialog.
- On a financed debt the reminder choice covers every installment, and the overdue reminder is a switch on the debt form (D7, Q3).
- Android: the installment actions sit in a row of their own under the debt's actions.
- Android buttons keep their label on one line at normal text size when it is 32 characters or fewer. Android drew a label that fitted its measured width on two lines and showed only the first, so "Write off" drew as "Write" (on `main` since EP-016; the owner asked to fix it in PR C on 2026-12-03). Large text (font scale 1.3 or more) and longer labels, such as a purchase name, still wrap. This also explains the EP-095 goal-detail labels; their one-word Arabic labels are left as they are.
- Web: the schedule's progress bar spans its card; at the browser's default width it pushed a 320 px page sideways at 200% text.

## Flaky web tests found in the PR C full run (product owner, 2026-12-03)
- The S02 keyboard test and AT-02 in Firefox fail on `main` too, so they stay out of PR C and are listed in it. EP-106 fixes them after PR C: the keyboard test waits for Home's data instead of a steady control count; moving between two wallets offline must work without the service worker.

## EP-106 and offline navigation (product owner, 2026-12-04)
- AT-02's Firefox failure has a wider cause: in the static export, Next.js fetches route files per full address, query included, so a web screen with a parameter fails offline unless its exact address was prefetched online. The service worker hides it in the real app; without it (Firefox private windows, before the first install) it fails.
- The owner chose to fix the cause in the app, not to wait in tests or change the acceptance criteria: approved in principle as a full app change, subject to an architecture assessment and an approved plan before any code. Offline use is a core requirement.
- EP-106 stays open until the solution is validated. The fix is a new item, EP-107; the assessment, the route inventory, the plan and the testing strategy are in docs/architecture/ep-107-plan.md, with ADR-046 proposed.
- EP-107 plan D1 to D7 approved (2026-12-04), with clarifications: EP-106 closes only when all its criteria hold, AT-02 included (D1); the S0 spike must show evidence for the choice between options A and B (offline without a service worker, records never prefetched, back and forward, old addresses, refresh, speed, three browsers, maintainability, isolation and integrity) and comes back for approval before any production code (D2); all 22 addresses, with a complete inventory and no exclusion without a reason (D3); old addresses kept indefinitely through one shared mechanism (D4); real offline is the default for offline web tests, with service worker, without it, never-prefetched records, cold start and refresh, and reconnection reported apart, and no test accommodation that hides a defect (D5); the keyboard fix in its own PR (D6); stages S0, decision, PR A, PR B, PR C, final acceptance, EP-106 closure, with a stop and a report after each (D7).
- Controls: stop at once on any financial integrity, data loss, account isolation or sync risk; no unrelated refactoring; catalog counts only, no PDF and no review page; separate PRs; no merge without the owner's approval.
- ADR-046 accepted with option A (2026-12-04), on the spike S0 evidence (docs/ep-107/spike.md): screen parameters move to the address fragment through one shared mechanism; old `?` addresses keep working. Before acceptance its Context was brought in line with the spike (22 addresses; the narrowed trigger). EP-107 PR A follows a plan check-in.
- PR #96 (EP-106 keyboard test) merged as 098104b. EP-106 stays open for AT-02.
- The web backup restore test failing 2 of 6 runs on `main` becomes its own item, EP-108 (P1, R1), with a plan before any fix.
- PR A plan approved (2026-12-04), with the web reminder links moved from PR A to PR B. PR #97 merged as 390e0d4: wallet and transaction detail use the fragment. Within the plan: no separate `ScreenLink` or `useScreenNavigate`, as one wrapper on `history.pushState` and `replaceState` covers every move; the offline test helper also waits for every screen's script chunks (app files, never a record's address), as Firefox could go offline before them; without the service worker, going offline in the first seconds of a first visit can still miss a screen's code (the D2 precondition, covered by EP-031).

## EP-107 record identity defect (product owner, 2026-12-04 and 2026-12-05)
- Found while planning PR B, and treated as a critical data-integrity defect and release blocker: on a record screen, a panel or confirmation opened for one record stayed open when the screen moved to another record of the same kind, so the record shown, the record named in the confirmation and the record changed could differ. Confirmed with stored data in Chromium, Firefox and WebKit: a Delete confirmed under "Delete Bank?" deleted Cash; an adjustment typed on Cash posted to Bank; a rename typed on Cash renamed Cash while Bank was shown. Also confirmed: the S05 and refund Delete confirmations carried over; a transfer's Delete followed Back onto its fee (refused, nothing written).
- Root cause: Next.js keeps a page mounted when only its parameters change, and the screens kept per-record state with nothing resetting it. The same probe on `098104b` (before PR A) gave the same results: PR A did not introduce it, and added one more way in (editing the fragment in the address bar). Never deployed.
- The owner required a separate remediation PR before PR B, deferred PR #95's merge until then, and made record identity and action binding mandatory for every record screen (ADR-047, proposed). PR #98 merged as e81b492 (2026-12-05): `RecordScope` restarts a record screen when its record changes; every financial or destructive action on wallet detail, S05, refund detail and photos is bound to its record, profile and address and checked before it writes; a mismatch cancels with nothing written; one run at a time. Report: docs/ep-107/record-identity.md. Regression spec `record-identity.spec.ts` (26 cases, stored data checked): 24 fail on the unfixed code, all pass with the fix in three browsers; offline spec with AT-01 and AT-02, 10 runs under load, 330 passed, 0 failed.
- Suspected, not fixed: S15 debt detail (a reminder clicked in a tab without the service worker) and S20 rule detail (Duplicate, then Back), and, less likely, the payment and other forms. They are covered when PR B and PR C migrate them; the owner kept that order.
- PR B prerequisites (revised): every screen PR B migrates is wrapped in `RecordScope` and binds each financial or destructive action with `useRecordAction` / `runBound` (ADR-047), in particular debt and installment payments, early settlement, charges and rebates, write-off and reopen, transfers, balance adjustments, opening balance changes and goal set-aside amounts; each such screen gets cases in `record-identity.spec.ts` that check stored records and ledger after a move by link, Back, address bar and older address, online and offline, and that fail without the binding. PR B planning starts only on the owner's approval.

## After the record identity fix (product owner, 2026-12-05)
- ADR-047 accepted as written: record identity and action binding are mandatory for every record screen, on every platform.
- PR #95 (EP-107 plan documents) approved for merge.
- S15 debt detail and S20 rule detail (suspected) are covered by PR B, under ADR-047, with no separate containment PR.
- PR B planning approved; the plan comes back for approval before any code.
- PR B plan approved with B1 to B3 as recommended: two PRs in turn, PR B1 debts and installments (rows 4 to 10), PR B2 rows 11 to 19; the full four moves on money and destructive actions, one move on forms; catalog counts only. PR B1 implementation notes and its before-and-after evidence: docs/architecture/ep-107-pr-b-plan.md, section 7. The S15 case is confirmed on `main`: a payment cancel opened on one debt cancelled that debt's payment while another debt was shown.
- PR B1 merged as 0ed6af2 (PR #100, 2026-12-05). PR B2 implementation notes and its before-and-after evidence: docs/architecture/ep-107-pr-b-plan.md, section 8. The S20, S28, S14 and S29 cases are confirmed on `main`: a set-aside entry delete opened on one goal deleted that goal's entry while another goal was shown, and a double tap on Duplicate made two rules. A malformed id on a form that creates records now shows not found rather than an empty form.
- PR B2 merged as c63ff4e (PR #101, 2026-12-05). PR C implementation notes and its before-and-after evidence: docs/architecture/ep-107-plan.md, section 11. The S20 rule editor case is confirmed on `main`: after a move from one rule's editor to another's, the editor kept the first rule's form under the second rule's address, and saving changed the first rule. S03 and the S20 list are not record screens and are not wrapped in `RecordScope`; a malformed record reference on S04 or the rule editor shows not found.
- New-record forms that lose typed text on a background refresh (found in PR B2, on `main` before EP-107) are one backlog item for every such form, EP-109 (P2, R1), with its own plan (owner, 2026-12-06).
- The four release steps outside the code (legal review, cloud project, Google Play account and listing, web hosting) are one backlog item, EP-110 (P0, R1); EP-026 depends on it. CI's web E2E job time limit goes from 30 to 45 minutes, as PR C's suite passed 30; the per-test limit is unchanged (owner, 2026-12-06).
- PR #102 (EP-107 PR C) merged as a639a9c (owner, 2026-12-06). EP-107 final acceptance passed on `main` (docs/architecture/ep-107-plan.md, section 12): EP-107 and EP-106 are Done. The service worker update test waits up to 15 s for its notice, as the new worker caches every file first, which took up to 7.5 s with six browsers in parallel (owner, 2026-12-06). Its clean-up also closes the test server's open connections, which otherwise held the test past its 30 s limit (found with traces after that approval; test only).

## EP-108 restore error (product owner, 2026-12-06)
- Cause: a restore over this device's data closes its database and opens it again. A screen opened while the restore ran, or a refresh the restore started, could still read through the closed database after the app had moved to the new one; the error was kept with the screen's data and showed "Something went wrong" after the restore. The stored data always equalled the backup (180 restores checked, each over a later change), so nothing was lost or changed.
- Fix (web): reset, restore and adopting a cloud profile start the screens and their read cache again, in the same update that hands them the new database. No backup format, restore write or stored data change.
- The regression test repeats the restore 10 times, as the timing decides the defect: it fails often, not always, on the old code (2 of 18 runs under load). The owner accepted this (option A).
- Under load the restart lost a tap made at that instant (3 of 120 runs). The owner chose a cover (option A): "Restoring your data…" ("Erasing your data…" on reset, "Opening your account's data…" on adopting a profile) takes every tap and key from the start until the new screens show.
- Android likely has the same gap (one read cache kept across a restore, `apps/mobile/src/app-state/AppProvider.tsx`); not reproduced and not changed. It is reported for a separate decision.

Choices made within that approval; the owner reviews them with the PR.
- On adopting a profile the cover takes only the switch to it; the download before it already shows as busy on its card.
- The app's content sits in a box of its own (`display: contents`, so the layout is unchanged) that is made inert under the cover; the message is a status region always in the page, so screen readers announce it.
- CI's keyboard test on More and S04 (`layout.spec.ts`) failed on this PR in Chromium (owner chose to fix the test, 2026-12-07). It pressed Tab before S04 had drawn its form, also on `main`, and passed there only because Tab from the empty `main` wrapped to the skip link: the app's content was the last element of the page. With the wrapper and the cover, the content is drawn into the prerendered page, ahead of Next.js's scripts and route announcer, so Tab landed on the page itself. The test now waits for each screen's controls; it passes 20 of 20 in Chromium and Firefox. A real browser moves on to its own toolbar either way.

## Batch 9 plan: EP-112, EP-109 and EP-111 (product owner, 2026-12-07)
The plan in docs/architecture/batch-9-plan.md is approved with D1 to D5 as recommended: one PR, committed by item (D1); Android uses the web cover and texts, built natively (D2); EP-112's fix ships even if the Android error is not seen, proved by a Jest test (D3); EP-109's web tests use a real background refresh, not a test-only hook (D4); for EP-111 a test-side cause is fixed in the PR and an app-side cause stops for the owner first (D5).
- D4 corrected (owner, 2026-12-07, option 1): the recurring catch-up does not refresh the goal, event, person and debt editors, so it cannot show the defect. The web tests use a real sync pull on the local stack instead: the device is linked, a second device renames a record through the service role, and Playwright's clock moves the 5-minute sync timer. They run with `CLOUD_E2E=1` on a `build:local-cloud` build, in Chromium and Firefox; WebKit cannot reach the local stack here, as in the other cloud specs.
- EP-111, app cause (owner, 2026-12-08, option A): while a chosen photo was still being prepared, Save on S04 and the refund form stayed available, and a save then left the photo out without a word. Save now waits until the photos are ready, on web and Android; nothing stored changes.

Choices made within that approval; the owner reviews them with the PR.
- EP-112: the Android error was not seen before the fix: the repeated-restore flow passed 10 restores on the old build. The fix ships under D3; `replacing.test.tsx` fails on the old code.
- EP-112: the screens and the cover sit in a frame view of their own, and both views are kept from being flattened (`collapsable={false}`). When the wrapper's TalkBack setting changed in the same commit that remounted the screens, Fabric flattened or unflattened it and Android's view mounting crashed (`addViewAt`, 3 of 4 restores in the S16 cover capture). With the fix, 8 of 8 runs and the repeated-restore, backup and reset flows pass.
- EP-112: an Arabic restore of a backup whose profile is English restarts into English after the cover, as the profile's language is the source of truth (ADR-013). After a restore Android opens on Home.
- EP-112: the cover screenshots (docs/ep-112/screenshots) are frames taken from a screen recording during a real S16 restore; they show a lighter vertical band whose cause is not established (possibly the recording).
- EP-109: each new-record form keeps the ids it opened with (`usePinned`, web and Android). The payment, charge, installment purchase, S04 and refund forms pin theirs too, though on web S04 and the refund form, keyed by their address, never lost typed text. A move to another record still starts a fresh form (ADR-047). The setup retry in `record-identity-b2.spec.ts` is removed.
- EP-109: a person-form failure seen once in the cloud spec (Chromium, 1 of 64 runs) and once in the full web run (`record-identity-b2.spec.ts`) was the tests, not the app. `getByLabel('Name')` also matches the People list's search box ("Search by name or phone"), so when the click on Add person had not yet opened the form, the name went into the search box and the form saved empty. The PR B2 retry had hidden this. The person-name locator is now exact in every web spec; a probe that creates 25 people in a row, which lost a name in 4 of 180 runs under load (Chromium and Firefox), passed 144 of 144 runs with the exact locator.
- Seen once, not reproduced: in a run of the changed specs, a Firefox goal test (`record-identity-b2.spec.ts`, S28 offline) clicked Add goal during setup and the list stayed on screen until the 90 s limit; the S28 tests then passed 102 of 102 in Firefox under load.
- EP-111: the S04 photo test is two tests (attach, view, zoom and step; the S03 mark and remove), each with its own axe scan, checking what the one test did. A Firefox hang on a history-row click seen once under load did not recur in 300 runs; an app cause is not ruled out.

## Batch 10 plan: EP-104 and EP-105 (product owner, 2026-12-08)
The owner chose two batches: Batch 10 (EP-104, EP-105), then Batch 11 (EP-040, EP-041), which is not started until Batch 10 is done. The Batch 10 plan (docs/architecture/batch-10-plan.md) is approved with D1 to D9 in principle, with clarifications and mandatory financial integrity requirements recorded in revision 2 of the plan:
- D1: ADR-048 accepted. It supersedes only the provisions of ADR-025 and ADR-021 listed in the plan's compatibility review (section 1); the one conflict found, a refund copying the financed purchase's `affectsBalance: false`, is resolved there: cash returned to a wallet counts in its balance.
- D2: one atomic Return with a wallet part and a debt part, reviewed and confirmed first; the expense is reduced once; no cash entry for the debt part; duplicate submission cannot create duplicate refunds.
- D3: the debt part never exceeds what is owed on its date or any later date; an excess goes only to a wallet the user picks and confirms; no opposite debt.
- D4: interest given back is a refund of its interest transaction, to a wallet, within the interest paid; nothing is refunded by itself.
- D5: forgiveness in both directions, never income or expense; cancel keeps the history; schedules change only when the user confirms "Plan the rest again".
- D6: charges on money lent are income only when paid. The owner answered the allocation questions as recommended: A1, a payment received holds a user-entered charge part, prefilled with the unpaid charges, filling them oldest first; A2, forgiveness lowers principal only, charges have their own Waive; A3, a paid charge can be reversed by voiding the payment or later returned, lowering that income in the month returned (the one authorized change to income reporting).
- D7: CSV and Excel export carry the new records; import skips them by line with the reason, counted as skipped. Backup and restore keep every record and link (verified: records are copied whole, and the header's table versions make an older app refuse the file); no schema change.
- D8: PR A (core and integrity tests), then PR B (screens and end-to-end), a stop after each, no merge without the owner's approval.
- D9: targeted tests while building; PR A passes every financial, persistence, integration and regression suite; the full web and Android suites and an iOS assessment before Batch 10 is accepted.
- ADR-048 amended (owner, 2026-12-08, before any code): a refund off what is owed posts one `REFUND` entry with `affectsBalance: false` in the purchase's wallet, mirroring the purchase's own entry, instead of no entry; no cash and no balance change, and ADR-025's one entry per refund stays.
- A3 deferred (owner, 2026-12-08, before any code): returning a paid charge on money lent, lowering income in the month returned, needs gross income, charges returned and net income in every income figure (Home, S03 day totals, statistics, savings, CSV and Excel), a reporting change like ADR-025's for expenses. It moves to EP-113 with its own plan; Batch 10 keeps the reversal by voiding the payment.
- CSV and Excel import of a Return (owner, 2026-12-09, Option 1): the cash part imports as an unlinked refund in the purchase's category, counted in the wallet's balance; the part off what is owed is skipped (D7). The preview reports both per currency and says what will not match. No reference to the purchase or debt is kept (no schema change); linking the imported refund to the purchase is refused with nothing changed. A backup stays the full copy. ADR-048 and the plan are updated.

## Batch 10 PR A implementation notes (2026-12-09)
Choices made within the approved plan; the owner reviews them with the PR.
- A part of a Return is not revised (`refund:financed`): it is voided and entered again, so the cap and the timeline are checked once, on the new Return.
- The part off what is owed needs the purchase's wallet to be active, as its no-cash entry is posted there (ADR-048 amendment).
- A payment received may be its charge part alone (owner, 2026-12-08): principal 0 posts no `DEBT_REPAYMENT_IN` movement, only the charge income.
- Found on `main` and fixed under D4: a debt payment whose interest had been refunded could be cancelled, leaving the refund with no original; it is now refused, as a voided expense with active refunds is.
- A Return carries what was owed and the refunded total as its device saw them (`expectedOwedMinor`, `expectedRefundedMinor`); when another device changed either, the server refuses it and it waits for review.
- History uploaded at linking (EP-021 D2) checks each part of a Return against its own entries; without this, a Return made before linking paused sync (`uploadRefused`). As before, a debt's derived figures are not rechecked at that upload; its payments and refunds are, one by one.
- In conflict review, "Use my version" is not offered for a Return's parts, forgiveness or charges on money lent: they change only through their own commands, as EP-038's financed records do.
- S05's Return, and Refund on a paid charge, come with the screens (PR B); PR A has the use cases and the form layer.
- The local stack's functions container served code from before this PR until restarted (as in EP-095), and refused a history upload; after `docker restart supabase_edge_runtime_expense-planner` it passed. No app cause.

## Batch 10 PR B implementation notes (2026-12-09)
Choices made within the approved plan; the owner reviews them with the PR.
- S05 of an installment purchase offers Return in place of Refund (D2): the Return form is the only way to refund it. A charge paid now offers Refund, as any expense; a charge added to what is owed offers neither (its rebate lowers it, EP-038 Q1).
- The Return form reviews before it posts: "Review" shows the wallet effect, what comes off what is owed and is still owed, the expense lowered once and what can still be returned; "Confirm return" posts one command. Changing any field drops the review. The limit for the part off what is owed is shown for the chosen date, and a debt written off or with nothing owed says so instead of offering the field.
- The refund detail of a part off what is owed shows "Off what is owed" where the wallet goes, with a link to its debt; a part of a Return has no Edit and says to delete and enter again (PR A note). S03 shows "Off what is owed" in the row's wallet place.
- S15: the Financing breakdown adds "Returned off what is owed" and "Forgiven". "Forgive part" is offered on any open debt not written off; its history lists each forgiveness with its reason and Cancel forgiveness (confirmed), and keeps cancelled ones marked. On money lent, "Add a charge" (kind, amount, note, date); each charge shows paid, partly paid, unpaid or cancelled, with Change amount and Waive while unpaid, and Cancel charge only while nothing of it is paid. The refunds of the purchase off what is owed are listed and open their detail.
- The payment form on money lent with unpaid charges shows "Of which charges", prefilled with what is unpaid (A1), and asks for an income category once it holds an amount; the preview names the part counted as income.
- The S16 import preview lists each Return line with its notice, and totals per currency the cash parts imported and the parts off what is owed skipped (Option 1, 2026-12-09).
- Web binds every new action to its debt or purchase (ADR-047); `record-identity-debts.spec.ts` adds Forgive part and Cancel forgiveness to the four moves, and a forgiveness saved after a move changes the shown debt only. Android, whose record screens are separate stack routes, follows its existing screens.

## Batch 10 review (product owner, 2026-12-11)
- The owner reviewed Batch 10 and approved the merge of PR #106 and PR #107. The S15 order stays as built: "Forgive part" and "Add a charge" above the Charges card, the debt's main actions below it.
- The full suites (D9) are recorded in docs/batch-10/verification.md: web 1310 passed, with 2 Firefox event failures that passed 110 of 110 on rerun; Android 82 of 82 runnable flows. One Firefox S04 save error is not explained.

## Batch 11 plan (product owner, 2026-12-11)
The owner added EP-058 and EP-113 to Batch 11 (EP-040, EP-041). The plan in docs/architecture/batch-11-plan.md (revision 3) is approved in principle, with amendments applied in revisions 2 and 3; implementation starts only on the owner's explicit approval of D1 to D14.
- O1: S22's filter is a multi-select labelled Wallets, not Portfolio, to keep the word for investment portfolios (EP-043).
- O2: "left to pay on the last statement" deducts eligible payments and credits after the statement date, refunds included; never below zero; extra credit stays in the wallet balance; later purchases never raise it; labelled as worked out, apart from the bank's required payment; each entry counted once.
- ADR-032: credit limit, statement day and payment due day belong to the credit wallet, not to a card; a wallet may hold several cards.
- ADR-049: direction approved; final approval reserved until the owner reviews the return scenarios R1 to R14. Income returns, expense refunds and debt principal repayments stay apart. PR C waits for it.
- PR A, PR B and PR C stay separate, with a stop for review after each; no automatic merge.

## Batch 11 PR A approval and option A (product owner, 2026-12-11 and 2026-12-12)
- Revision 2 and D1 to D13 approved with safeguards (D2 tested across app versions; D7 never a negative Unallocated or misleading totals, no rescaling; D8 import previews new people, never duplicates, safe to repeat) and amendments to R5, R9, R12 and R14 and negative net income, written into ADR-049 before PR C. PR A authorized; PR B needs its own authorization; PR C needs ADR-049 and R1 to R14 approved. Testing follows the risk-based strategy: targeted tests while building, a fixed set before each merge, full suites at batch end.
- D2 test: an app before Batch 11 refuses a person or wallet record carrying a field it does not know, holds the record, stops receiving its changes and sends its own edits of it to review. Option A chosen (2026-12-12): bank details and credit terms move to a `wallet_details` record (at most one per wallet) and "This is me" to a `household` record (one per account); wallet and person records keep their shape; same migration 20, as it was applied only to the local stack. Option B (accept it) rejected. Option C (forward-compatible sync for future versions) is EP-114, not in Batch 11.

Choices made within that approval (PR A); the owner reviews them with the PR.
- Both records have ids derived from their wallet or profile. When two devices create the same one offline, the second merges with the first field by field, keeping the first creation time; the same field set to different values goes to review, as for other settings records.
- A wallet's credit terms are cleared in the same write that changes its type away from credit. When an older app changes the type, the terms stay on the details record but are not used while the wallet is not a credit wallet.
- Wallet details stay while the wallet is archived or deleted, so a restored wallet has them back. `sync-push` refuses a card or details record whose wallet is missing, and a household whose person is missing.

## Batch 11 PR B implementation notes (2026-12-13)
Choices made within the approved plan (screens for EP-040, EP-058 and EP-041, web and Android); the owner reviews them with the PR.
- S04 puts "For" (expenses only) and the card (income and expenses) under More details, which opens by itself when either is set. "For" offers nobody, one person, or "Split between people…" in percent or amounts, with what is left shown as it changes; a save is refused until the shares add up, as with split lines (EP-048, D8).
- "This is me" is a check box on the person form, saved right after the person as its own write (as the person on a transaction is, EP-016); moving it from another person asks first. A failure of that write leaves the person saved without the mark.
- S14 gains a "Family only" chip, "Me (name)" on the marked person, and on the person's detail what was spent for them this month and their member budgets, with Add a member budget.
- S08 lists member budgets in their own section below the category budgets, never in its totals. The member budget form chooses the person once (fixed after saving), a monthly limit, a currency and optional categories in the tree picker.
- S22 sits under More, after People; Home links to it once any expense is for someone. Rows are ordered Me, then Family, then others, each by amount. A member budget's figures show on S22 only for one calendar month, and with a category filter only when it matches the budget's own categories; never with a wallet filter, which budgets do not have.
- S29 adds "By person" only when a linked expense has shares; each row opens S03 for the event, the currency and that person.
- S07 shows a credit wallet's panel and a wallet's cards; bank name and last four digits of the account sit in the edit form, on bank and credit wallets. The cycle figures each open S03 on their own filter (changed on the owner's decision of 2026-12-13, below).
- S03 rows name the card by nickname and last four digits; S05 and S07 add its network. The person marked "This is me" reads "Me (Omar)" on every screen (owner, 2026-12-13, below).
- The member budget form is a record screen (ADR-047); its route is prefetched for offline use without the service worker, which the offline E2E test caught missing.
- Android: Button takes an optional `expanded` state for the S22 filter and detail toggles.

## EP-023 plan: admin portal (product owner, 2026-12-25)
The plan in docs/architecture/ep-023-plan.md is approved with D1 to D10 as recommended, revision 2: two PRs in turn, the server with the sync refusals and the S17 message (PR A), then the admin app (PR B), with a stop after each. Local Supabase stack only; no cloud project (ADR-008).
- D1: five screens: sign-in with MFA, account lookup, sync health, configuration (minimum data format only) and the audit log. System categories, flags, app versions, currencies and privacy requests are a new R2 item, EP-085.
- D2 and D3: roles `support`, `operations`, `platform` and `auditor`, granted only by a server-side script. D4: TOTP, `aal2` required; turned on in the local stack's `supabase/config.toml`.
- D5: lookup by exact email or id, no list, every lookup audited. D6: suspend bans the auth user and sets the account's status; sync push and pull are refused and S17 says "Sync is turned off for this account. Your data on this device is unchanged."; the reason is one of security, abuse, user request or other.
- D7: sync health as counts only. D8: admin changes, lookups, refused calls and sign-ins are audited, kept with no expiry. D9: an admin account cannot link or sync. D10: a static Next.js `apps/admin` importing only contracts and ui, enforced by a lint rule.
- The leak test covers every current owner table. No new dependency.

## EP-023 PR A implementation notes (2026-12-25)
Choices made within the approved plan; the owner reviews them with the PR.
- The admin tables are in a schema the API does not expose (`admin_private`); the functions are `public.admin_*`, as PostgREST serves functions only from exposed schemas, each checking the role and `aal2` itself.
- A refused admin call returns `FORBIDDEN` after writing its `denied` audit event, instead of raising, which would roll the event back.
- Suspend and restore both set the account's status first, with its audit event, then change the ban: the status alone stops sync, and a ban that failed is applied by the next call.
- A suspended account's device pauses sync and keeps every waiting change; nothing on it changes, and a restore lets the next sync go on. Signing in to a suspended account says it is suspended, not that the code is wrong; signing out still works.
- `pull_changes` now starts with the account check; a later migration that replaces it must keep it.
- Found on `main` since EP-020 and fixed here, on web and Android: after leaving S17 and coming back, Sign out kept the signed-in panel on screen until S17 was opened again (the screen reused its cached resume result). Local data and the session were never affected. The owner approved fixing it in this PR (2026-12-25).

## EP-023 PR B implementation notes (2026-12-25)
PR #144 (PR A) merged as f42e5a5; PR B started on the owner's go-ahead. Choices made within the approved plan; the owner reviews them with the PR.
- `apps/admin` is a static Next.js export using `contracts`, `ui`, `@supabase/supabase-js`, Next and React at the web app's versions; no new dependency. A lint rule refuses every other workspace package, even as types.
- The first sign-in shows the authenticator key as text, with no QR code, as a QR code needs a dependency.
- The admin session is kept in the browser tab (`sessionStorage`), apart from the consumer app's, and ends when the tab closes.
- The sign-in page sends a code only to an account that already exists; it never creates one. An account without a role is signed out before setting up a second factor.
- The app offers only the sections the caller's roles allow; a section opened by its address still asks the server, which refuses and records it.
- The admin screens use system fonts and the shared colour tokens, light and dark from the device. No screenshots or look review, as it is an internal tool.
- The admin browser tests run against the local stack only, so not on CI.

