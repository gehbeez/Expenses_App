# Premium Fintech implementation plan

Date: 2026-11-16. Spec: [PREMIUM_FINTECH_REDESIGN.md](PREMIUM_FINTECH_REDESIGN.md). Audit: [PREMIUM_FINTECH_UI_AUDIT.md](PREMIUM_FINTECH_UI_AUDIT.md). Decision record: [ADR-040](../adr/ADR-040.md) (accepted 2026-11-16). Phase 1 merged as PR #60; Phase 2 in detail: [PREMIUM_FINTECH_PHASE2_PLAN.md](PREMIUM_FINTECH_PHASE2_PLAN.md).

The spec's five phases map onto the backlog items approved on 2026-11-15 (R1 to R15). Each phase is one or more small pull requests, and none merges without the owner's approval (R14: before and after screenshots, English and Arabic, light and dark, phone and desktop).

## Rules for every phase

- No change to the database schema, ledger, calculations, balances, currency handling, recurring generation, budget rules, IDs, sync or reports (spec section 9). Screens get every figure from the existing application layer.
- No screen loses a feature, field or route. Deep links and route names stay.
- Colours, sizes and spacing come from tokens; no value is written in a screen.
- Arabic and English, light and dark are designed and checked, not derived.
- Run typecheck, lint, unit tests, web E2E (three browsers) and the affected Maestro flows; report real results.

## Phase 1: Foundation (EP-088), this pull request

| Step | Status |
|---|---|
| Audit and this plan | Done |
| ADR-040 (proposed): redesign, Readex Pro, Lucide, navy and gold | Done, for the owner's acceptance |
| Tokens: palette for both themes, accessible variants, type scale, radii, elevation, chart colours, category tints; contrast tests | Done |
| Readex Pro on web (bundled) and Android (embedded at build time, one family per weight) | Done |
| Lucide icon set, one shared icon-name model in `packages/ui` (navigation, actions, wallet types, categories mapped from stored names) | Done |
| Shared components, web and Android: CategoryIcon, PremiumBalanceCard, FinancialSummaryCard, TransactionListItem, BudgetProgressCard, CurrencyAmountInput, SearchBar, FilterChip, EmptyState, LoadingSkeleton, SpendingDonutChart, FinancialTrendChart | Done |
| Existing primitives restyled: Button (gold primary), Card (elevation), navigation (icons, gold active state, gold Add), segmented and selected states | Done |
| Component gallery (web, review builds only) and screenshots | Done |

Existing screens take the new palette, font and navigation now (owner, 2026-11-16); their layouts change in Phase 2.

**Deferred from Phase 1 to Phase 2, by design:** CategorySelector, CategoryTreeSelector and WalletSelector. They hold data and selection behaviour that only make sense inside S04, S09 and S19, so they are built and tested with those screens. PremiumButton, PremiumTextField, ConfirmationDialog, ThemeSelector and PremiumBottomNavigation are the existing `Button`, `Field`, `ConfirmDialog`, S16 theme choice and navigation, restyled rather than duplicated (spec section 4: "do not duplicate").

## Phase 2: Core financial screens (EP-089, EP-090, EP-091, part of EP-093)

- S02 Home (EP-089): balance card with available cash, income, expenses and net cash flow, each labelled; spending donut; trend; recent transactions; quick actions (add expense, add income, transfer, from template).
- S04 Add/Edit (EP-090): type selection, large amount, category tree with search and recent categories, wallet selector, date and time, note, template and recurring entry points. Saved records identical to today's.
- S03 Transactions and tabs (EP-091): compact rows, filter chips, date groups; tabs become Home, Transactions, Add, Budgets, More (R4); wallets reachable from Home and More.
- S06 and S07 Wallets: cash holdings and liabilities apart; per-currency totals, no conversion without a rate.
- S08 and S09 Budgets: progress cards, status in words, compact form.
- Desktop: sidebar plus a wider grid; the 720 px column is lifted for these screens (ADR-040 supersedes EP-072 D3 for them).

## Phase 3: Supporting screens (EP-092, EP-093, EP-098 part)

S10 Statistics with the shared charts; S16 Settings as grouped sections with sub-pages; S11 Categories; S20 Recurring; S12 and S13 Templates.

## Phase 4: Remaining screens (EP-098)

S01 Onboarding, S05 Details, S14 People, S15 Debts, S17 Cloud and sync with its review list, the lock screen, error pages. Spec modules not in the app (assets, gold and currency wallets, attachments, reminders, price comparison) get the design system when their own backlog items are built.

## Phase 5: Quality (EP-099, then EP-025 PR B)

Motion and feedback (EP-099, off under reduced motion); full accessibility pass, RTL and LTR, layout guards at every width, performance check against the EP-037 baseline, regenerated visual baselines after the owner approves the look; then the owner's manual screen-reader passes and the Xiaomi run (EP-025 PR B).

## Pull requests

| PR | Scope | Status |
|---|---|---|
| Phase 1 | EP-088 foundation | Merged (PR #60) |
| Phase 2 | Seven PRs, 2A to 2G | Plan for approval |
| Phase 3, 4, 5 | As above | |
