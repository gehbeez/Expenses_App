# Premium Fintech components

Date: 2026-11-16. Phase 1 (EP-088). Web: [apps/web/src/components/premium.tsx](../../apps/web/src/components/premium.tsx), [Icon.tsx](../../apps/web/src/components/Icon.tsx). Android: [apps/mobile/src/components/premium.tsx](../../apps/mobile/src/components/premium.tsx), [Icon.tsx](../../apps/mobile/src/components/Icon.tsx), [Text.tsx](../../apps/mobile/src/components/Text.tsx).

Every component here is presentational: it shows figures the caller gets from the application layer and never calculates money (ADR-024). Each supports light and dark, Arabic and English, and screen readers; web components work with the keyboard. Where the spec names a component that already exists, the existing one is restyled rather than duplicated.

| # | Spec name | Built as | Web | Android | Status |
|---|---|---|---|---|---|
| 1 | PremiumBalanceCard | `PremiumBalanceCard` | Yes | Yes | Phase 1 |
| 2 | FinancialSummaryCard | `FinancialSummaryCard` | Yes | Yes | Phase 1 |
| 3 | TransactionListItem | `TransactionListItem` | Yes | Yes | Phase 1 |
| 4 | CategoryIcon | `CategoryIcon` | Yes | Yes | Phase 1 |
| 5 | CategorySelector | `CategorySelector` | Yes | Yes | Phase 2A |
| 6 | CategoryTreeSelector | `CategoryTreeSelector` | Yes | Yes | Phase 2A |
| 7 | PremiumButton | existing `Button` | Yes | Yes | Restyled: gold primary, navy text |
| 8 | PremiumTextField | existing `Field` | Yes | Yes | Restyled through tokens |
| 9 | CurrencyAmountInput | `CurrencyAmountInput` | Yes | Yes | Phase 1 |
| 10 | WalletSelector | `WalletSelector` | Yes | Yes | Phase 2A |
| 11 | BudgetProgressCard | `BudgetProgressCard` | Yes | Yes | Phase 1 |
| 12 | SpendingDonutChart | `SpendingDonutChart` | Yes | Yes | Phase 1 |
| 13 | FinancialTrendChart | `FinancialTrendChart` | Yes | Yes | Phase 1 |
| 14 | FilterChip | `FilterChip` | Yes | Yes | Phase 1 |
| 15 | SearchBar | `SearchBar` | Yes | Yes | Phase 1 |
| 16 | EmptyState | `EmptyState` | Yes | Yes | Phase 1 |
| 17 | LoadingSkeleton | `LoadingSkeleton` | Yes | Yes | Phase 1 |
| 18 | ConfirmationDialog | existing `ConfirmDialog` (web), `Alert.alert` (Android, D2) | Yes | Yes | Restyled through tokens |
| 19 | PremiumBottomNavigation | existing `AppShell` (web), `BottomBar` (Android) | Yes | Yes | Restyled: icons, gold active pill, gold Add |
| 20 | ThemeSelector | existing S16 theme choice | Yes | Yes | Unchanged behaviour; restyled in Phase 3 |

## Contracts

**Icon.** `name` from `IconName`; decorative unless `label` is given (then `role="img"` and a spoken name). Directional icons mirror in Arabic.

**CategoryIcon.** A category's icon on its tint (`categoryTint`). Sizes 28, 40, 48. The category name is always shown beside it; the icon is never the only cue.

**PremiumBalanceCard.** Navy card: a label that names the figure (Available cash, not "Balance"), the figure at `hero` size, an optional period line, and facts beneath. The caller passes the figure from the existing balances (ADR-024 keeps available cash, total holdings and net cash flow apart).

**FinancialSummaryCard.** Label, amount and tone (income, expense, neutral) with a matching arrow. On the balance card it takes the card's colours.

**TransactionListItem.** Category icon, category path ("Groceries › Supermarket"), a meta line (wallet, date, note), the amount at the inline end. The kind (income or expense) is spoken; on screen the sign and colour show it. Transfers show the transfer icon and a neutral amount. Marks: recurring (icon and word), status (such as Deleted), voided (struck through, muted). Rows sit inside one card with dividers, not a card each. Web: a link when `href` is given; Android: a button when `onPress` is given.

**BudgetProgressCard.** Name, used percentage, a progress bar (`role="progressbar"` with the state in its value text), spent, limit, remaining, and the state in words with an icon: On track, Approaching the limit, Limit reached. The state comes from the existing budget rules and thresholds (ADR-006, S16); the bar stops at 100% for display.

**CurrencyAmountInput.** Visible label, the number at `hero` size, typed left to right in both languages, the currency code beside it, `inputmode="decimal"`, an error with `role="alert"`. Parsing stays with the screen's existing amount handling.

**SearchBar.** A search input with an icon and an accessible name; the whole bar shows the focus ring.

**FilterChip.** A toggle (`aria-pressed`); selected shows a gold tint, weight and a check mark; disabled is dashed.

**EmptyState.** Icon in a gold tint, a title, one line of text and at most one action.

**LoadingSkeleton.** Placeholder lines with one announcement ("Loading"); the pulse stops under reduced motion.

**SpendingDonutChart.** One currency only. Slices drawn in the chart colours; the total in the centre; a table beside it with each category, its exact amount and its share. Shares are whole percentages that add up to 100 (largest remainder), for display only; amounts are exact.

**FinancialTrendChart.** Bars for each period, the latest in gold, the others in a gold tint, period labels beneath; a hidden table (web) or labelled columns (Android) give the values.

## Phase 1 restyles of existing components

- `Button` / `LinkButton`: primary is gold with navy text; secondary is surface with a border. Android labels are SemiBold (a real font file now).
- `Card`: one elevation level, title at `cardTitle`.
- Navigation: icons on every tab, the active tab in `accentText` with a gold-tinted pill, Add as a gold circle.
- Selected segments, checkboxes and choices (both platforms): gold fill with navy text and a check mark.
- `AmountText` (Android): optional `size`, `color` and `showKind`, so rows and cards keep one way of showing money.

## Phase 2A additions

Web: [apps/web/src/components/selectors.tsx](../../apps/web/src/components/selectors.tsx). Android: [apps/mobile/src/components/selectors.tsx](../../apps/mobile/src/components/selectors.tsx). Platform-free: [packages/ui/src/categoryAppearance.ts](../../packages/ui/src/categoryAppearance.ts), [tree.ts](../../packages/ui/src/tree.ts); application helpers `categoryPickerTree` and `recentCategoryIds` in [packages/application/src/categories.ts](../../packages/application/src/categories.ts).

**Category colour (`categoryLook`).** One rule everywhere (ADR-040, point 5): the category's S11 colour, else its main category's, else a tint from its icon; an unknown stored value takes the fallback. Each S11 colour has a designed badge tint, icon colour and chart colour per theme (3:1 checked in both themes). `CategoryIcon`, `TransactionListItem`, `BudgetProgressCard` and `SpendingDonutChart` take a `colorKey`.

**Sheet.** Bottom sheet on phones, centred dialog from 768 px (P2-1). Web: native modal `<dialog>`, the page behind inert, Escape and a tap outside close, focus returns to the opener. Android: `Modal` with the back button and a tap outside closing it, safe-area padding, above the keyboard. While the keyboard is open, one tap on a choice selects it.

**CategoryTreeSelector.** Any depth (P2-3), from `TreeNode`s; two levels today. Search over normalized terms in both languages; matches show with their ancestors, all open. Each row selects; a row with children has its own toggle (`aria-expanded`, spoken "Show subcategories of …"). Recent categories (up to 6, P2-2) as chips. Archived categories show, marked, and cannot be chosen (unless already selected). `multiple` makes rows toggles (`aria-pressed`) for S09. On desktop the search field takes focus on open; on phones it does not, so the keyboard does not cover the list.

**CategorySelector / WalletSelector.** A compact field (40 px, 48 px target) with label, value (badge and "Main › Sub" path; wallet icon, name, currency), hint and error, opening a sheet. A disabled wallet cannot be chosen. The value returned is the same category or wallet ID the current fields return.

**WalletCard.** Type icon, name, type and currency, an "Archived" mark, and the balance as `walletBalanceView` labels it ("Amount owed" for a credit wallet below zero, ADR-026); the warning for a negative non-credit wallet.

**QuickActions.** Up to four shortcuts (Add expense, Add income, Transfer, From template, P2-8), each an icon in a gold tint above its label.

**Compact size.** `Button` and `LinkButton` take `size="compact"`: 40 px on screen, with an invisible extension to 48 px (web) or `hitSlop` (Android). Screens adopt it in their own PRs.
