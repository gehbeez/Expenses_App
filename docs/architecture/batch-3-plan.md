# Batch 3 plan: EP-049 to EP-052 (dashboard foundation), EP-053 evaluated at the end

Date: 2026-11-07. Status: **approved by the product owner on 2026-11-07, with the recommended decisions D1 to D5. Done: PR #43 merged 2026-11-08.** Follows ADR-024, ADR-025, ADR-026 and docs/architecture/dashboard-architecture.md. One PR (DECISIONS.md, 2026-11-07, batching). No ledger change, no migration and no new dependency. The only stored change is two optional wallet fields (D1), which are additive under ADR-018.

## Scope

**EP-049, shared analytics core** (`packages/domain`, `packages/application`)
- Domain, pure: `cashFlowClassOf(entry)` with the classes in section 8 of the architecture (operating, transfer, capital asset, investment and debt principal, opening, adjustment, other); `cashFlow(...)` totals per class; `operatingSavings(income, expense)` (net amount, and a rate in basis points, none when income is zero); `walletHoldings(...)` (available cash, total wallet holdings, credit liabilities, restricted); `reportCompleteness(...)`.
- Application: one loader, `loadAnalyticsData(open, needs, period)`, which reads each need once (wallets, day totals, transactions in the period, refund lines, budgets, categories). It replaces the separate reads in `dashboard.ts` and `statistics.ts` (through `transactionsInPeriod`) and the copy of that loop in `budgets.ts`. `dashboard`, `budgetMonth` and `statisticsView` call it and return the same figures as today.
- **Incomplete-report warning**, the only visible change in EP-049 (ADR-022, ADR-024). A report counts the records in its period that it cannot fully read: a transaction, refund or movement whose `schemaVersion` is above `KNOWN_SCHEMA_VERSIONS`, a transaction kind it does not know, or a ledger entry of an unknown type (already counted in balances). When the count is above zero, S02, S08 and S10 show (D3): "Some records were saved by a newer version of the app and aren't counted here. Update the app to see complete figures." in English and Arabic.
- **D7 fix:** an S10 average outside the safe integer range no longer crashes; it shows "Too large to show" (D4).
- Invariants as tests: INV-D1 to INV-D5, INV-D11 to INV-D14 and INV-D17 to INV-D22, with generated sequences where `ledgerInvariants.test.ts` already does so. INV-D14 is tested with a credit wallet: a purchase on the card, then a repayment as a transfer from a bank wallet, adds one expense only.

**EP-050, dashboard framework** (`packages/application`, `packages/contracts`, both apps)
- A dashboard registry (`main` only in R1) and a widget registry, as in section 5 of the architecture. Each widget declares its `needs`, the filter facets it honours and `compute`, which returns `null` when there is no data, so the widget is not shown.
- `dashboardData(deps, open, 'main', filter)` runs the visible widgets on one shared load.
- View contracts: `Figure`, `KpiView`, `DrillDown` and `CashFlowView` in `packages/contracts`, in memory only, never stored.
- S02 moves onto widgets on web and Android with **no visible change**: the period and currency choice, checklist, tiles, priorities, categories and trend become widgets with the same markup, test ids and order. Renderers are a `Record<WidgetId, Component>` on each platform, so a missing renderer fails to compile. The web renderers use the EP-070 components where they replace the same markup.
- Narrow refresh: a widget's query refreshes only on change events for its `needs` (ADR-015's `ChangedEntity`).

**EP-051, main dashboard indicators** (S02 on web and Android, from existing data)
- New widgets below today's, in the chosen currency (D2):
  - **Balances:** available cash, total wallet holdings and amount owed on credit, as of today, each named; "Restricted" only when a restricted wallet exists. Each opens S06.
  - **Savings:** operating savings and its rate for the period, and net cash flow (closing minus opening). Income and expenses open S03 for the period.
  - **Budgets this month:** total spent of total budgeted, as text and a meter, with the number of budgets approaching and exceeded. It opens S08. It shows only when an active budget exists.
- No combined figure across currencies and no placeholder amount: a widget with no data is not shown.
- Wallet classification (D1): `includeInAvailableCash` (for `other` wallets) and `isRestricted` (for cash, bank and `other` wallets), set on the S07 edit form. Credit wallets ignore both. `isInvestment` waits for EP-043.

**EP-052, shared filter engine** (`packages/domain`, S03, S10, dashboards)
- One `FilterSpec` (date range, wallets, types, categories with subcategories, and the new **currencies** facet) with one matching function and one URL encoding. `HistoryFilter`, `StatisticsQuery` and the S02 period and currency state become views of it.
- Old links keep working: an invalid or unknown value in a link is dropped, as today. Existing history links from S02, S08 and S10 decode to the same results.
- S19 gains a currency choice (D5). The S10 currency choice and the S02 currency choice set the same facet.

**EP-053, evaluated at the end, not built:** a short written evaluation in the PR (risk, effort, whether it delays sync), for the owner's decision.

## Decisions for the owner (recommendations)
- **D1, wallet classification fields.** **Recommended:** add `includeInAvailableCash` and `isRestricted` now, as optional fields whose absence means false. This is additive under ADR-018: no migration, no `schemaVersion` change, and an older app keeps the fields when it saves. They sync with the wallet record in EP-019 to EP-021. They are set on the S07 edit form with a one-line hint each, and changing them never posts or changes a balance. Without them, `other` wallets are always left out of available cash, as decided on 2026-11-05.
- **D2, where the indicators go.** **Recommended:** below today's S02 widgets, in the order Balances, Savings, Budgets this month, so nothing existing moves. Balances are as of today. Savings and net cash flow follow the S02 period. The budget widget always shows the current month.
- **D3, the incomplete-report warning.** **Recommended:** a notice at the top of S02, S08 and S10, not dismissible, shown only while such records exist. S03 is left out, because it lists every record, including the ones it cannot fully read.
- **D4, the D7 fix.** **Recommended:** an average outside the safe range shows "Too large to show" instead of a number, and totals are unchanged. The alternative, carrying `bigint` through the view, changes every amount type in the app.
- **D5, currency filter on S03.** **Recommended:** add it to S19 as a choice of the profile's currencies, so a drill-down from a currency-specific figure lists only that currency.

## Risks
- **Moving S02 onto widgets (EP-050)** is the largest regression risk. Existing S02, S08 and S10 tests on web and mobile must pass unchanged, and the four visual baselines must not change. Any difference is a defect, not a baseline update.
- **One loader for three screens (EP-049)** could change a figure. The existing figure tests guard it, and a new test compares each screen's figures with the old functions on generated data.
- **The filter change (EP-052)** could break old links. A test decodes the links that S02, S08 and S10 build today.
- **Performance:** the EP-037 benchmarks are rerun at 10,000 and 50,000 entries. S02 must stay within 2 s p95 on the Android emulator and in three browsers. No stored summary is added.
- **Batch size:** about two to three times EP-014. If EP-050's no-visible-change rule cannot be met on one platform, I stop and report before going further.

## Tests
- `packages/domain`: the invariants above; `cashFlowClassOf` for every entry type, including unknown ones; `walletHoldings` for every wallet type and flag; `operatingSavings` with zero, negative and refund-heavy periods; the D7 overflow case; `FilterSpec` encoding, decoding and matching, including old links.
- `packages/application` (real repositories): the loader reads each need once; S02, S08 and S10 figures match the old functions on generated data; a widget with no data is hidden; an unknown widget id is kept; the incomplete warning appears for a fixture with newer records.
- `packages/data-access`: wallet records with and without the new fields, on SQLite and IndexedDB (conformance suite, three browsers); an older record without the fields reads as false.
- Web Playwright: existing specs unchanged; the new widgets in English and Arabic, with drill-down to S06, S03 and S08; the incomplete warning; S19 currency filter; layout guards at all widths; axe on S02.
- Mobile Jest: renderers per widget, findBy* for loaded data; Maestro: `dashboard.yaml`, `statistics.yaml`, `budgets-at05.yaml`, `wallets.yaml`, `history.yaml`, plus one new flow for the indicators in English and Arabic.
- Benchmarks: the EP-037 harness, Android emulator and three browsers, recorded in docs/ep-037/results.md as a rerun.

## Commands
`pnpm turbo run typecheck lint test`; `pnpm test:browsers` in packages/data-access; `pnpm test:e2e` in apps/web (three browsers); the Maestro flows above on an Android release build; the EP-037 benchmark at 10,000 and 50,000 entries; `node scripts/build-catalog.mjs --check`, and `--pdf` once at the merge.

## Documentation
dashboard-architecture.md statuses, DESIGN-SYSTEM.md (`KpiCard` and the widgets), the S02 entry in the screen inventory, CHANGELOG, backlog and catalog at the merge, and before and after screenshots of S02 for the new widgets.
