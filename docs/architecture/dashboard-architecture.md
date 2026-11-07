# Dashboard architecture: assessment and proposal

Date: 2026-11-05. Status: **accepted by the product owner.** Batch 3 (EP-049 to EP-052, open PR on branch `batch-3-dashboard`, 2026-11-07) builds the shared analytics core and one report loader (`packages/domain/src/analytics.ts`, `packages/application/src/analytics.ts`), the widget registry (`packages/application/src/widgets.ts`) with S02 on it, the Balances, Savings and Budgets this month indicators, the incomplete-report notice and the currency facet. EP-053 and everything after it are not implemented. The decisions are in [ADR-024](../adr/ADR-024.md).

**Summary:** the financial rules are already centralized and tested, so no rewrite is needed. What is missing is a shared way to load data, describe widgets and apply filters. Build these underneath the current screens first, without visible change, then add indicators. Specialized dashboards ship with their modules.

## 1. Current dashboard architecture

**Exists today**

| Area | Implementation | Assessment |
|---|---|---|
| Calculations | Pure functions: [dashboard.ts](../../packages/domain/src/dashboard.ts), [budgets.ts](../../packages/domain/src/budgets.ts), [statistics.ts](../../packages/domain/src/statistics.ts), [categories.ts](../../packages/domain/src/categories.ts) | Strong; keep |
| One reporting rule | [`countsInReports`](../../packages/domain/src/history.ts) | Strong; keep |
| Read cache | TanStack Query with change events (ADR-015), [dashboard use case](../../packages/application/src/dashboard.ts) | Good; every change refreshes all dashboard queries |
| Drill-down | S02 tiles and categories link to filtered S03 through `historyHref` | Good; extend |
| Charts | CSS and View bars, no chart library | Enough for today |
| Empty state | Getting started checklist, derived from data | Good pattern for "show only with data" |

**Gaps**

| # | Gap | Evidence | Effect |
|---|---|---|---|
| 1 | Data loading is repeated | `allTransactions` is written twice, in [dashboard.ts](../../packages/application/src/dashboard.ts) and [statistics.ts](../../packages/application/src/statistics.ts) | Each dashboard would add another copy |
| 2 | Every request loads all transactions, and entries wallet by wallet | Same files | Likely slow at scale; not yet measured |
| 3 | Three filter shapes | `HistoryFilter`, `StatisticsQuery`, and S02's period and currency state | Filters cannot be shared or carried between screens |
| 4 | Screens are fixed layouts | [web HomeScreen](../../apps/web/src/components/HomeScreen.tsx) 361 lines, [mobile HomeScreen](../../apps/mobile/src/components/HomeScreen.tsx) 386 lines | Cannot show, hide or reorder |
| 5 | No cash-flow breakdown | S02 has opening, closing, income and expense | Capital movements (ADR-019) would have nowhere to appear |
| 6 | Budgets are not on S02 | Only S08 | No budget overview on the main dashboard |
| 7 | Settings do not sync | [settingsRepository.ts](../../packages/data-access/src/repositories/settingsRepository.ts) uses the local meta table | Preferences need a real record |
| 8 | Screen ids stop at S20 | [navigation.ts](../../packages/ui/src/navigation.ts) | New dashboards use S21 onward ([screen inventory](screen-inventory.md)) |

## 2. Dashboard feature impact matrix

| Dashboard | Starts from | Needs modules | Backlog | When |
|---|---|---|---|---|
| Main Financial | S02 | None for the first indicators | EP-050, EP-051 | After the foundation |
| Income & Expense | S10 | None | EP-054 | After the framework |
| Budget | S08 | None | EP-055 | After the framework |
| Debt & Installment | New | EP-016, EP-038 | EP-057 | With its module |
| Net Worth | New | EP-016, EP-042, EP-043 | EP-044 | With its modules |
| Assets | New | EP-042 | EP-059 | With its module |
| Investment | New | EP-043, EP-030 | EP-060 | With its module |
| Family Spending | New | EP-040 | EP-058 | With its module |
| Events & Trips | New | EP-039 | EP-061 | With its module |
| Merchant and Product Price Analytics | New | EP-045 | EP-062 | With its module |

**Main dashboard indicators**

| Group | Indicator | Source | Available |
|---|---|---|---|
| Financial overview | Available cash, total wallet holdings, credit liabilities | Wallet totals, section 8 | Today's data |
| | Monthly income and expenses | `dashboardSummary` | Today's data |
| | Operating savings and rate | Operating income minus operating expenses, section 8 | Today's data |
| | Net cash flow | Closing minus opening | Today's data |
| Capital | Investment contributions, asset acquisitions, debt principal repayments | Cash-flow classes | Their modules |
| Commitments | Upcoming recurring, overdue | Occurrences | EP-018, EP-032 |
| | Upcoming installments | Debt schedule | EP-038 |
| | Outstanding debts | Debts | EP-016 |
| Wealth | Asset value | Attributable share | EP-042 |
| | Investment holdings | Manual prices | EP-043 |
| | Liabilities, net worth | Net worth function | EP-016, EP-044 |
| Budget | Utilization, remaining | `budgetOverview` totals | Today's data |
| | Highest spending categories | Category roll-up | Today's data |
| | Budget alerts | Budget status | Today's data |

## 3. Proposed modular architecture

```text
apps/web, apps/mobile   Dashboard shell, renderer per widget, preferences screen
        |  typed view data
packages/application    Dashboard and widget registries, analytics service,
        |               data loader, drill-down, preferences use cases
packages/domain         Pure metric functions, cash-flow classes, invariants
packages/contracts      FilterSpec, DashboardPreferences (validated, persisted shapes)
packages/data-access    Indexed lookups, preferences storage (SQLite, Dexie)
```

The ten requested framework parts:

| Part | Proposal | Reuses | Backlog |
|---|---|---|---|
| Dashboard registry | Ids, title keys, screen ids, widget defaults | `navigation.ts` pattern | EP-050 |
| Widget registry | Section 5 | New | EP-050 |
| KPI components | One web and one mobile tile from the same `KpiView` | S02 tiles, `AmountText` | EP-050 |
| Chart and table components | Bar list, bucket bars and rows, extracted | S02, S08 and S10 | EP-050 |
| Analytics service | Section 4 | Domain functions | EP-049 |
| Filter engine | Section 6 | `matchesHistoryFilter`, `expandCategoryIds` | EP-052 |
| Widget configuration | Stored preferences, section 7 | New table | EP-053 |
| Drill-down navigation | `DrillDown` on every summarizing metric | `historyHref` | EP-050 |
| Dashboard cache | TanStack Query first, section 9 | ADR-015 | EP-049, EP-037 |
| Data contracts | Section 7 | Zod in contracts | EP-050 |

No new dependencies are proposed.

## 4. Shared analytics service

**Domain, new and pure:**
- `cashFlowClassOf(entry)` returns one class per ledger entry.
- `cashFlow(entries, wallets, period, currency)` returns totals per class.
- `operatingSavings(income, expense)` returns the net amount and rate.
- `availableCash(wallets, entries)` and the existing `walletTotals` return the two balance figures, per currency.
- `reportCompleteness(transactions)` counts records that reports cannot fully read.
- Later functions arrive with their modules: `netWorth`, `attributableValue`, `weightedAverageCost`.

**Application, new:**
- `loadAnalyticsData(open, needs, range)` loads only what the requested widgets declare, once per request, replacing the two copies of `allTransactions`.
- `dashboardData(deps, open, dashboardId, filter)` runs each visible widget's `compute` on that shared data.

Existing functions stay as they are. `dashboardSummary`, `budgetOverview` and `statistics` become callers' building blocks, so S02, S08 and S10 keep the same figures.

## 5. Widget registry specification

```ts
interface WidgetDefinition<Data> {
  id: WidgetId;                     // stable and stored in preferences
  titleKey: MessageKey;             // English and Arabic through the catalog
  dashboards: readonly DashboardId[];
  needs: readonly DataNeed[];       // 'wallets' | 'entries' | 'transactions' | 'budgets' | ...
  filters: readonly FilterFacet[];  // facets this widget honours
  defaultOrder: number;
  sizes: readonly ('compact' | 'wide')[];
  /** Null means no underlying data, so the widget is not shown. */
  compute(input: AnalyticsData, filter: FilterSpec): Data | null;
}
```

- **A module adds its own widgets** when it ships; an unregistered widget cannot appear.
- **Renderers are per platform:** `Record<WidgetId, Component>` on web and mobile, so a missing renderer is a compile error.
- **An unknown stored widget id** is kept in preferences and not displayed (ADR-018).

**First widgets, all from existing data:** `balances`, `incomeExpense`, `operatingSavings`, `netCashFlow`, `priorities`, `topCategories`, `trend`, `budgetOverview`, `budgetAlerts`.

## 6. Dashboard filter model

`FilterSpec` grows from `HistoryFilter` by adding facets. A facet is added only when its module exists.

| Filter | Facet | Status |
|---|---|---|
| Date range | `from`, `to` (local dates, ADR-005) | Exists |
| Wallet | `walletIds` | Exists |
| Bank account | `walletIds` with a wallet-type choice; no separate facet | Exists; EP-041 adds cards |
| Transaction type | `types` | Exists |
| Main category, subcategory | `categoryIds` through `expandCategoryIds` (ADR-017) | Exists |
| Currency | `currencies` | EP-052, open PR (Batch 3) |
| Family member | `personIds` through record links | EP-040 |
| Asset | `assetIds` through record links | EP-042 |
| Event or trip | `eventIds` through record links | EP-039 |
| Merchant | `merchantIds` through record links | EP-045 |
| Tag | `tagIds` through record links | EP-039 |

**Rules:** facets combine with AND, and values within a facet with OR, as today. A widget ignores a facet it does not list and shows which filters apply. An invalid value in a link is dropped, as today, so old links keep working. Date windows keep the existing UTC margins, then filter on local dates.

## 7. Dashboard data contracts

```ts
type Figure =
  | { kind: 'money'; money: Money }
  | { kind: 'ratioBp'; basisPoints: number | null }
  | { kind: 'estimate'; money: Money; rate: DecimalRate; setOn: LocalDate };

interface KpiView {
  titleKey: MessageKey;
  figure: Figure;
  drillDown: DrillDown | null;
}

interface DrillDown {
  screen: ScreenId;
  filter: FilterSpec;
}

interface CashFlowView {
  currency: CurrencyCode;
  openingMinor: number;
  closingMinor: number;
  classes: Record<CashFlowClass, number>;
}
```

`DashboardPreferences` is the persisted shape, validated in `packages/contracts`:

```ts
{
  ...recordMeta,
  dashboardId: string,
  formFactor: 'compact' | 'wide',
  widgets: { id: string; visible: boolean; order: number }[],
  defaultPeriod: DashboardPeriod | null,
  currencies: CurrencyCode[],
}
```

The preferred dashboard is one more record field or setting, decided in the EP-053 plan. Preferences need one new table with matching SQLite and Dexie migrations, added only after that plan is approved. A record's id is derived from its owner, dashboard and form factor (the ADR-016 pattern), so two devices cannot create duplicates. Preferences sync as metadata once EP-021 is ready; until then they are local.

## 8. Financial calculation and reconciliation rules

**Updated by ADR-025 (2026-11-05):** operating expenses are net of refunds, refund entries are operating, INV-D3 gains a term for cross-currency refunds, and INV-D19 to INV-D22 are added. ADR-026 adds wallet classification fields. The order in section 12 is replaced by the R1 order in DECISIONS.md (2026-11-05).

**Cash-flow class of each ledger entry**

| Class | Entries | Income or expense? |
|---|---|---|
| Operating | Source `transaction`, including transfer fees | Follows the transaction |
| Transfer | Source `transfer` | Never |
| Capital: asset | `ASSET_BUY`, `ASSET_SELL` | Never |
| Capital: investment | `HOLDING_BUY`, `HOLDING_SELL` | Never |
| Capital: debt principal | `DEBT_LEND`, `DEBT_BORROW`, `DEBT_REPAYMENT_IN`, `DEBT_REPAYMENT_OUT` | Never |
| Opening | `OPENING` and opening corrections | Never |
| Adjustment | Reconcile `ADJUSTMENT` | Never |
| Other | Unknown types (ADR-018) | Never |

A reversal takes the class of its source record.

**Definitions, per currency**

| Term | Definition |
|---|---|
| Operating income, operating expenses | Transactions passing `countsInReports` |
| Operating savings | Operating income minus operating expenses |
| Operating savings rate | Operating savings ÷ operating income in basis points; none when income is zero |
| Net cash flow | Closing balance minus opening balance |
| Investment contributions | `HOLDING_BUY` minus `HOLDING_SELL` |
| Asset acquisitions | `ASSET_BUY` minus `ASSET_SELL` |
| Debt principal repayments | `DEBT_REPAYMENT_OUT`, without interest |
| Total wallet holdings | Active and archived wallets, excluding credit and deleted wallets; each investment wallet counted once; archived balances shown separately where useful |
| Credit liabilities | Balances of credit wallets, shown separately |
| Available cash | Active cash and bank wallets, and active `other` wallets only when classified as accessible. Excludes credit, investment, archived and deleted wallets and restricted or unavailable balances. Until the classification exists, `other` wallets are left out |
| Credit limit | Never a balance and never available cash (EP-041) |
| Net worth | Owned assets and financial holdings minus outstanding liabilities (ADR-023), with no double-counting between wallets, investments, assets and debts |
| Loan interest | An operating expense when paid |
| Loan principal | Capital: debt principal; never an expense |
| Asset valuation, investment valuation | Not cash; their dashboards and net worth only |
| Outstanding liabilities | Principal still owed; never added to expenses |

These terms live once, in `packages/domain` and the message catalog, so every platform uses the same formula and wording.

**Invariants, tested in EP-049 and with each module**

| ID | Invariant |
|---|---|
| INV-D1 | Every entry has exactly one class. |
| INV-D2 | The sum of all classes equals closing minus opening. |
| INV-D3 | Operating savings minus operating cash equals the net of counted transactions that do not affect the balance, minus the net of balance-affecting transactions excluded from reports. |
| INV-D4 | Same-currency transfers sum to zero across wallets (ADR-003). |
| INV-D5 | Movements never change income, expense, budgets or category totals (ADR-019). |
| INV-D6 | A transaction with several tags, people or events counts once in total spending. |
| INV-D7 | Shares, where used, total exactly 100%, and share amounts sum exactly to the transaction. |
| INV-D8 | Allocations sum exactly to their payment, with one ledger entry (ADR-022). |
| INV-D9 | Financed purchases: expenses recognized equal cash paid plus principal outstanding (ADR-021). |
| INV-D10 | Net worth counts each wallet, asset, holding and debt once (ADR-023). |
| INV-D11 | Upcoming and pending amounts never count as actual (ADR-016). |
| INV-D12 | S02, S03, S08 and S10 agree for the same filters. |
| INV-D13 | Each wallet balance on a dashboard equals the sum of that wallet's balance-affecting ledger entries. |
| INV-D14 | A credit card repayment is a transfer and adds no expense; the expense was the purchase. |
| INV-D15 | Loan principal and interest stay separate records: principal is never an expense, and interest is never principal. |
| INV-D16 | A combined or converted figure has an explicit rate and shows its basis; with no rate it is not shown. |
| INV-D17 | A report that leaves out a record it cannot fully read says it may be incomplete. |
| INV-D18 | Available cash never includes credit limits or investment valuations, and total wallet holdings plus credit liabilities equal the S06 total. |

| Owner requirement | Invariants | First tested |
|---|---|---|
| Balances reconcile with the ledger | INV-D2, INV-D13, INV-D18 | EP-049 |
| Every movement is classified | INV-D1 | EP-049, with generated sequences |
| Transfers are not income or expense | INV-D4 | EP-049 |
| Credit card repayments do not double-count | INV-D14 | EP-049 |
| Principal and interest stay distinct | INV-D15, INV-D9 | EP-016, EP-038 |
| Acquisitions stay out of operating expenses | INV-D5 | EP-035, EP-049 |
| Allocations reconcile with their payment | INV-D8 | EP-048 |
| Attribution does not inflate totals | INV-D6, INV-D7 | EP-039, EP-040 |
| Holdings and wallets are not double-counted | INV-D10 | EP-044 |
| Conversions need explicit rates | INV-D16 | EP-030, EP-043 |
| Partial reports are labelled | INV-D17 | EP-049 |

**Your examples**

| Example | Result |
|---|---|
| Credit card repayment | A transfer; the expense was the purchase |
| Loan proceeds | `DEBT_BORROW`; capital, not income |
| Principal repayment | Capital; only interest is an expense |
| Asset purchase | Cash falls through capital, and the asset rises in net worth |
| Gold purchase | Capital: investment; not a living expense |
| Several tags, people or events | One count in total (INV-D6) |
| Multi-category receipt | Allocations reconcile to one payment (INV-D8) |
| Net worth | One source per item (INV-D10) |

## 9. Performance strategy

**Measured:** nothing yet. Dashboard speed has no benchmark, so everything below is to be proven by EP-037.

**Targets (blueprint):** dashboard first local render at most 2 s p95, and save at most 500 ms p95, at tens of thousands of records on mid-range hardware.

| Step | Action | When |
|---|---|---|
| 1 | Benchmark at 10,000 and 50,000 entries, on SQLite and IndexedDB: saves (with the EP-034 read and parse), S02, S08 and S10 first load, filtering and drill-down, repeated refresh, and indexed against full-table lookups | EP-037; rerun in EP-049 and EP-052 |
| 2 | Load each request's data once, and only what visible widgets need | EP-049 |
| 3 | Query a padded UTC range using the existing `occurredAt` indexes, then filter on local dates | EP-037, EP-049 |
| 4 | Add an adapter method for balance totals up to a date, so opening balances need no full read | EP-037, if step 1 shows the need |
| 5 | Narrow refreshes: refresh only widgets whose data changed, using `ChangedEntity` | EP-050 |
| 6 | A rebuildable monthly summary table, local only, never synced, never the source of truth, with its own invalidation rules and the same consistency tests | Only if steps 2 to 5 miss the target, with its own plan |

**Cache invalidation:** change events refresh TanStack Query, as today. Writes in another tab and sync pulls publish the same events (ADR-015). `ledger.revision` already identifies a stale ledger and can key any later summary.

**Freshness and sync status:** local figures are current after each commit, so a "computed at" time adds little. Once EP-021 exists, a status line shows "Last synced" and pending changes; until then, the existing "Stored on this device only" applies.

**SQLite and Dexie:** every new lookup goes behind `StoreTx` and runs in the shared conformance suite in both adapters.

## 10. Testing strategy

| Layer | Tests | Tool |
|---|---|---|
| Domain | INV-D1 to INV-D18, including generated sequences as in `ledgerInvariants.test.ts`, and each example in section 8 | Vitest |
| Application | Registry: a widget with no data is hidden, an unknown id is kept. Loader reads each need once. Figures match today's S02, S08 and S10 | Vitest with real repositories |
| Storage | New lookups and preferences, migrations from version 6 data | Conformance suite in SQLite and three browsers |
| Web | Existing S02, S08 and S10 specs pass unchanged; drill-down; Arabic RTL and English; axe on each dashboard | Playwright |
| Mobile | Rendering per widget; release-build flows | Jest, Maestro |
| Offline | Each dashboard in airplane mode | Maestro, Playwright |
| Performance | Benchmarks recorded per item, labelled by device or emulator | EP-037 harness |

**Accessibility and direction:** bars need a text value beside them, as S02 has today; colour is never the only signal; amounts go through the existing formatter, which handles RTL and Western digits (ADR-011). iOS stays untested until a Mac is available.

## 11. Dashboard backlog and dependencies

The items are in [BACKLOG.md](../../BACKLOG.md). The review found and fixed these problems:

| Item | Problem | Fix |
|---|---|---|
| EP-056 | Upcoming recurring (R1 data) waited on installments (EP-038, R2) | Depends on EP-032; each widget appears when its own data exists |
| EP-058, EP-061 | Dashboards with no dependency on the framework | EP-050 added |
| EP-050 | "Rebuilt" invited a redesign | S02 moves onto the framework with no redesign |
| EP-021 | Sync could deliver newer records before reports can warn about them | Depends on EP-049 |
| EP-025 | R1 suite did not cover the new indicators and filters | Depends on EP-051, EP-052 |

No two items duplicate each other. EP-044 stays the Net Worth dashboard, so no new item is needed for it.

**R1 foundation: dependency and effort**

Effort is a judgment from these definitions and code, not a measurement. For scale: EP-012 changed about 1,700 lines, EP-013 about 2,250 and EP-014 about 1,600.

| ID | Depends on | New stored data | Effort, against EP-014 | Main risk | Recommendation |
|---|---|---|---|---|---|
| EP-049 | EP-035, EP-036, EP-037 | None | Smaller: domain, application and one warning on three screens | Moving S02, S08 and S10 onto one loader changes a figure; existing tests guard it | R1, before sync |
| EP-050 | EP-049 | None | About the same: two HomeScreens (361 and 386 lines) split into widgets | Largest regression risk of the five; visible changes must be zero | R1 |
| EP-051 | EP-050, EP-013 | Possibly one optional wallet field, `includeInAvailableCash`, reviewed in its plan | Smaller: mostly new widgets from existing functions | Credit, investment and `other` wallet rules for available cash | R1 |
| EP-052 | EP-049, EP-037 | None | Smaller to the same: three filter shapes become one | Old history links must keep working | R1 |
| EP-053 | EP-050 | One table and migration | Smaller: storage, sync record and a preferences screen on two platforms | Migration; no financial risk | Decide after EP-052 |

EP-049 to EP-052 stay focused on reusable architecture and add no tables. The only possible stored change is EP-051's optional wallet field. EP-053 is the only one with a migration. It can ship after sync, because its table is additive and an older app holds it (ADR-018), so it cannot delay sync.

**Future dashboards (R2):** EP-054 to EP-062 and EP-044, each with its module.

## 12. R1 sequence

| Stage | Items | Gate |
|---|---|---|
| A | EP-034 | Done (PR #18) |
| B | This document, ADR-019 to ADR-024 | ADRs accepted; docs PR to merge |
| Before C | Wallet refresh race fix | Separate small fix, approved 2026-11-05 |
| C | EP-035, EP-036, then EP-037 | Plan approved for each |
| D | EP-049; then EP-050 and EP-052; then EP-051; EP-053 evaluated | Plan approved for each |
| E | EP-019, EP-020, EP-021, EP-022 | EP-049 done; contracts below stable |
| Rest of R1 | EP-018, EP-032, EP-024, EP-027, EP-028, EP-030, EP-031, EP-023, then EP-025, EP-026 | Their own dependencies; order to be agreed |

## 13. Impact on sync and data contracts

| Area | Impact | Must be settled before |
|---|---|---|
| Stored records | EP-049, EP-050 and EP-052 add none. EP-051 may add the optional `includeInAvailableCash` wallet field: additive under ADR-018, with no migration, and a wallet metadata field in sync | EP-051's plan, before EP-019 |
| Records the cloud schema must include | `movements` (EP-035), `record_links` and `origin` (EP-036) | EP-019 |
| Older clients | EP-049's incomplete-report warning is the first thing that handles newer records in reports | EP-021 |
| `FilterSpec` | Lives in links and memory, not storage, so it never syncs. Invalid values are dropped | N/A |
| Dashboard preferences | One metadata record per dashboard and form factor with a derived id. If EP-053 ships after EP-019, it adds one cloud table and one RLS policy | EP-053's plan |
| Conflicts | Figures follow ADR-007 (conflicted financial revisions are out of balances) and ADR-020 (reports keep the last agreed category), with the banner visible | EP-022 |
| Refresh | Sync pulls publish the same change events as local commits (ADR-015), so dashboards need no sync code | EP-021 |
| Server | Computes no dashboards and stores no summaries | N/A |

## Owner decisions included (2026-11-05)

1. Operating savings is the primary metric, and capital figures stay separate.
2. EP-049 to EP-052 are in R1, subject to the assessment above. EP-053 is decided after them. No specialized dashboards ship in R1.
3. New screens use S21 onward, and S01 to S20 stay.
4. Available cash, total wallet holdings, credit liabilities and net worth are kept apart per currency, with no automatic combination (section 8).
