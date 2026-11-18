# Premium Fintech Phase 2 plan: core financial screens

Date: 2026-11-16. Status: **approved by the owner on 2026-11-16** with P2-1 to P2-9 and the clarifications in DECISIONS.md (same date). Master specification: [PREMIUM_FINTECH_REDESIGN.md](PREMIUM_FINTECH_REDESIGN.md). Decision record: [ADR-040](../adr/ADR-040.md) (accepted). Phase 1 (EP-088) is on `main` (PR #60).

Backlog: EP-089 (Home), EP-090 (Add/Edit), EP-091 (tabs and Transactions), EP-092 (charts on Home), the R1 parts of EP-093 (budgets) and EP-098 (wallets, budget editor).

## 1. What Phase 1 already gives, and what Phase 2 adds

Reused as built (no duplicates): `Icon`, `CategoryIcon`, `PremiumBalanceCard`, `FinancialSummaryCard`, `TransactionListItem`, `BudgetProgressCard`, `CurrencyAmountInput`, `SearchBar`, `FilterChip`, `EmptyState`, `LoadingSkeleton`, `SpendingDonutChart`, `FinancialTrendChart`, and the restyled `Button`, `Card`, `Field`, `SegmentedControl`, `ConfirmDialog`, navigation, plus Android's `Text` wrapper and sized `AmountText`.

New in Phase 2, only where nothing exists:

| New | Why it is needed |
|---|---|
| `categoryAppearance` (in `packages/ui`) | The owner's decision: a category shows in its S11 colour everywhere, with fallbacks (ADR-040, point 5). One function used by every component. |
| `Sheet` | One container for pickers: a bottom sheet on phones, a centred dialog on desktop. Web uses the native `<dialog>` (as `ConfirmDialog` does); Android uses React Native's `Modal`. No dependency. |
| `CategoryTreeSelector` | Searchable two-level picker with expand and collapse, recent categories and the selected path (spec 5.3). |
| `CategorySelector` | The compact field that shows the chosen category (badge and path) and opens the tree. |
| `WalletSelector` | The compact field that shows the chosen wallet (icon, name, currency, balance) and opens a short list. |
| `QuickActions` | Add expense, Add income, Transfer, Add from template (spec 5.1). |
| `WalletCard` | Wallet name, type icon, currency, balance or "Amount owed", status (spec 5.5). Replaces the two per-platform copies. |
| Compact sizes on `Button`, `Field`, `SegmentedControl` | A 40 px visual height with a 48 px touch target (owner, 2026-11-16). |

## 2. Rules for every PR

- No change to the database schema, ledger, calculations, balances, currency handling, recurring generation, budget rules, IDs, sync or reports (spec 9). Screens get every figure from the existing application layer; no component computes money.
- Every field, action and route of today's screen stays reachable. Existing test IDs stay where the element still exists, so Maestro and Playwright flows keep proving behaviour.
- Tokens only; no colour, size or spacing value written in a screen.
- Arabic and English, light and dark, phone (320 to 430 px) and desktop (1,024 px and up) are built and checked in each PR.
- Android: safe-area insets on every edge, and the field being typed in stays visible above the keyboard (EP-075's rule), checked by a Maestro flow.
- Each PR: before and after screenshots (English and Arabic, light and dark, phone and desktop), typecheck, lint, unit tests, the full web E2E run in three browsers, the affected Maestro flows, updated visual baselines only after the owner approves the look. Merge only on the owner's explicit approval.

## 3. Pull requests

### PR 2A: Category colours, compact controls and the selectors (foundation for the screens): merged (PR #62)

Scope: `categoryAppearance`; `CategoryIcon` takes a category's colour; compact sizes; `Sheet`, `CategoryTreeSelector`, `CategorySelector`, `WalletSelector`, `WalletCard`, `QuickActions` on web and Android, shown in the gallery. No screen layout changes, except that every existing category swatch or badge now uses the one colour rule.

Category colour rule:
1. The category's own S11 colour, if set.
2. Else its main category's colour, if set.
3. Else a fallback tint from its icon (the Phase 1 tints).
4. A colour value this app does not know uses the fallback.

Each of the 10 S11 colours gets a designed light and dark rendering: a badge tint, an icon colour (3:1 or more on the tint) and a chart colour (3:1 or more on the surface). The stored values do not change (the existing test that pins them stays).

Acceptance criteria:
- A category with a colour shows that colour on its badge in the gallery in both themes; one without shows its main category's colour, else the icon tint. Unit tests cover the four rules and contrast for all 10 colours in both themes.
- The tree selector finds main categories and subcategories by typing in either language, opens a main category's subcategories on search, expands and collapses by keyboard and touch, shows the selected path, lists up to 6 recently used categories, and returns the same category ID the current fields return. Archived categories follow today's rules.
- Compact buttons are 40 px high on screen and 48 px to touch (layout guard test).
- Web: axe passes on the sheet and selectors; focus is trapped in the sheet and returns to the field on close; Escape closes. Android: TalkBack names for every row; back closes the sheet.

Tests: `packages/ui` unit tests; web component tests in Playwright against the gallery (both languages, both themes, keyboard); Android Jest tests for the selectors.

### PR 2B: Navigation and the desktop frame (EP-091, part): merged (PR #63)

Scope: tabs become Home, Transactions, Add, Budgets, More on web and Android (R4). Wallets move to Home (cards, with "All wallets") and stay in More. Statistics stays in More. The desktop frame gets a wider content area: up to 1,200 px with a 12-column grid for dashboards and lists, 720 px for forms. Safe-area handling on the Android bar.

Acceptance criteria:
- Every existing route and deep link still opens (route test over `APP_ROUTES`; Android route names unchanged).
- The active tab is marked by colour, weight and `aria-current` / selected state; the tab order is the same on web and Android and mirrors in Arabic.
- No sideways scroll from 320 to 1,920 px (existing layout guards, updated for the new frame).
- Maestro flows that tap "Wallets" or "Budget" by label are updated and pass.

### PR 2C: Home (EP-089, EP-092 part): merged (PR #64)

Approved 2026-11-17 with D1 to D3 and 200% text checks in both languages; implementation notes in DECISIONS.md (same date).

Scope, top to bottom, compact:
1. Period selector as a compact control (today's three choices and custom range).
2. `PremiumBalanceCard`: **Available cash** as the hero, in the dashboard currency, with Income, Expenses and Net cash flow for the period beneath, each labelled (the existing Balances and tiles figures; ADR-024).
3. `QuickActions`.
4. Wallet cards (a row on phones, a column of the grid on desktop).
5. Spending by category: `SpendingDonutChart` with category colours.
6. Trend: `FinancialTrendChart` from the existing trend data.
7. Recent transactions: 5 `TransactionListItem` rows and "See all".
8. Today's other widgets, kept, restyled and compact: Budgets this month, Savings, Priorities, Debts, the recurring notice, the incomplete-report notice, Getting started.

Desktop: two columns (overview and charts; wallets, recent transactions and budgets).

Acceptance criteria:
- Every figure equals today's S02 figure for the same data (the existing dashboard and indicators specs pass with selectors updated only where an element moved).
- A widget with no data is not shown; the Getting started checklist still works; drill-downs open S03 with the same filters and currency.
- No chart mixes currencies; each chart's numbers equal its table.
- On a 390 × 844 phone, the balance card, quick actions and the start of the next section are visible without scrolling.

### PR 2D: Add and edit transaction (EP-090): merged (PR #65)

Approved 2026-11-17 with D1 to D3; implementation notes in DECISIONS.md (same date).

Scope: one compact form.
- Type as a compact segmented control (Expense, Income, Transfer, Refund), one row from 360 px.
- `CurrencyAmountInput` first, with the wallet's currency.
- `WalletSelector` and `CategorySelector` side by side on wide phones and desktop, stacked below 360 px.
- Date and time in one row.
- Note.
- "More details" (collapsed by default, open when any of its fields has a value): priority, person, exclude from balance with its hint.
- Transfers: To wallet, amount received or rate, fee, as today.
- Add from template, Save as template and Make recurring stay, as compact secondary actions.
- Save fixed at the bottom on phones, above the keyboard.

Acceptance criteria:
- Every field of today's S04 can still be set, and a saved record is identical to today's for the same input (AT-01, AT-02, AT-06 and OFFLINE-CHAOS-1 pass; the EP-036 "unchanged save posts nothing" tests pass).
- A new expense with a category: at most 4 taps after typing the amount.
- On a 390 × 844 phone a new expense form shows type, amount, wallet, category, date and Save without scrolling.
- Android: with the keyboard open, the focused field and Save stay visible (Maestro, English and Arabic).
- Validation errors move focus to the first invalid field, as today.

### PR 2E: Transactions (EP-091, rest): merged with Batch 1 (PR #66, 2026-11-18)

Approved 2026-11-17 with D1 to D3; implementation notes in DECISIONS.md (same date).

Scope: `SearchBar`; filter chips for the active filters with a Filters button that opens today's S19 filters in a `Sheet`; rows as `TransactionListItem` inside one card per day with the day's totals; marks for transfer, recurring, refund, voided and "Needs review"; a table layout on desktop.

Acceptance criteria:
- Search, every S19 filter, day totals, pagination and drill-down links work as today (history, refunds and filter specs pass).
- Voided, refunded and conflicted rows are told apart without colour alone.
- Rows are at most 64 px high at default text size and never clip an amount (layout guards with long amounts in SAR, KWD and JPY).

### PR 2F: Wallets (EP-098, part): merged with Batch 1 (PR #66, 2026-11-18)

Scope: S06 with a summary card (total wallet holdings, available cash, amount owed, per currency; the combined estimate as today) and `WalletCard` rows grouped Active and Archived; S07 header as a balance card with the wallet's actions as compact buttons and its history as `TransactionListItem` rows; the new-wallet form compact.

Acceptance criteria:
- Balances, totals per currency, "Amount owed" (ADR-026), the estimate and its label equal today's. No currency is combined without a rate.
- Reorder, archive, restore, delete, adjust balance and change opening balance all work (wallet specs and flows pass).

### PR 2G: Budgets (EP-093, part): merged with Batch 1 (PR #66, 2026-11-18)

Scope: S08 with a summary (total budgeted, spent, remaining for the month) and `BudgetProgressCard` rows with category colours and the subcategory breakdown; S09 as a compact form using `CategoryTreeSelector` in multi-select mode.

Acceptance criteria:
- AT-05 passes; totals, nested-budget handling, statuses and thresholds equal today's.
- Status is written in words on every budget. Rollover is not shown (ADR-006).

## 4. Order and size

2A, 2B, then 2C, 2D, 2E, 2F, 2G. Each depends only on 2A and 2B, so the order of the last five can change if the owner prefers. Seven PRs, each reviewable on its own.

## 5. Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| P2-1 | Pickers open as a sheet (phone) or dialog (desktop), instead of long inline lists | Yes: this is what removes most of S04's scrolling |
| P2-2 | "Recent categories" comes from the latest transactions, with no new stored data | Yes: up to 6, from the most recent 50 records of the same type |
| P2-3 | Categories stay two levels; the spec's three-level example is not built (ADR-017) | Approved; the tree picker supports any depth so a deeper model needs no rewrite; no database change |
| P2-4 | S04 shows the wallet's currency and has no separate currency field (ADR-001, EP-078) | Yes |
| P2-5 | Home's hero figure is Available cash; Net cash flow is a fact beneath it | Approved; opening balance, closing balance, income, expenses and net cash flow stay reachable and labelled, holdings and liabilities apart |
| P2-6 | Desktop content width up to 1,200 px with a grid; forms stay at 720 px | Yes |
| P2-7 | Compact controls: 40 px visual height with a 48 px touch target, on both platforms | Yes |
| P2-8 | Quick actions open S04 with the type preselected, through a `type` parameter on the existing route | Yes: additive, no route removed |
| P2-9 | The Statistics screen (S10) keeps its place in More; no Reports tab | Approved; reports stay easy to find from Home and More |

## 6. Risks

- **Selectors change how tests pick a category or wallet.** Web tests use the native `<select>` today. The new selectors keep an accessible name and option roles, and the test helpers are updated once in PR 2D.
- **Android keyboard and sheets.** A sheet with a search field must stay above the keyboard; covered by a Maestro flow in PR 2A.
- **Tab change** touches many Maestro flows that tap tab labels; handled in PR 2B alone, so later PRs do not mix navigation and layout failures.
- **Emulator memory.** Android builds, web E2E and Maestro runs are done one after another on this machine.
