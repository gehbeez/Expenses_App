# EP-074 gap audit (Batch 15, PR 15-3)

Release 2 plan, D10: this audit comes first, and the owner chooses which gaps go into 15-3. It
was taken on the Batch 14 stack, at 14-5, which adds the last shared dashboard parts (filter bar,
charts). It describes the code only and changes nothing.

## Already done (nothing to build)

| EP-074 item | Where it is |
|---|---|
| CategoryPicker | `selectors.tsx` on both apps (Phase 2A): a searchable tree, a sheet on phones, a dialog on desktop |
| Mobile picker sheet, bottom sheet | `Sheet` in `selectors.tsx` on both apps |
| TransactionRow | `TransactionListItem` (`premium.tsx`), used by S03, Home, S07, S29, S31 and S23 |
| WalletCard | `WalletCard` in `selectors.tsx` on both apps (S06, Home) |
| Success feedback | `Toast` on both apps ("Saved", Batch 2, B2-4) |
| CurrencyInput | `CurrencyAmountInput` on S04, the refund form, S13, the S20 rule editor, S28, S29, S33 and the holding form |
| Dashboard filters and charts | `DashboardFilterBar`, `FinancialTrendChart` and `SpendingDonutChart` on both apps (14-3, 14-5) |

## Gaps

| # | Gap | Screens | Size | Recommendation |
|---|---|---|---|---|
| G1 | A "label above value" fact line is written again on each screen: 7 copies on web, 10 on Android (`Fact`, `FactLine`, local `fact()`). | S05, the refund detail, S15, the Home widgets, S28, S32, S33, S34, the holding detail, S26 | Small | **In.** One `Fact` per app in `components/`, with the same markup and test ids. Screens change only their imports. |
| G2 | About 25 amount fields still use a plain text field instead of `CurrencyAmountInput`: they have no currency beside the amount, and their large-text layout differs. | S01, S07 (adjust, opening balance), S08 and the member budget, S15 forms (payment, charge, Return, forgiveness, early settlement), the installment purchase form, S16 rates, S19 amounts, split lines, "For" shares, the income return | Medium | **In, form by form.** Labels, test ids, parsing and validation stay as they are. The S19 amount filter and the rate field (not money) stay plain. |
| G3 | When several fields fail, focus moves to the first one and each shows its own message, but no summary at the top lists them all. | Long forms: S04, S18, S20 rule editor, the installment purchase form | Medium | **Defer.** This is new behaviour (WCAG 3.3.1 is already met by the messages beside each field). It needs its own decision on wording and placement. |
| G4 | Android has no tablet layout: every screen is one column at any width. Web has the 1,200 px grid (P2-6). | Every Android screen | Large | **Defer** until after release, with a tablet in the device matrix (EP-025 has none). |
| G5 | There is no shared data table. The only two tables, the S20 calendar grid and a chart's text table, are built for their own content. | None | None | **Not needed.** No R2 screen needs a table. |
| G6 | Screens write their own row components (23 across the two apps). | Lists | None | **No change.** Each one wraps the shared `RecordRow` or `TransactionListItem` with its own data, so nothing is duplicated. |

## If G1 and G2 are chosen

- These are minor and non-breaking (D10). No figure, query, stored value or route changes, and no new dependency.
- Tests: the affected web specs and Maestro flows, and the S04, S15 and S01 Jest tests. Screenshots of the changed forms go in the combined Batch 14 and 15 set (D13).
- EP-118 is not part of this (D12).
