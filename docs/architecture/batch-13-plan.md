# Batch 13 plan: assets, part 2 (EP-042) with the Assets dashboard (EP-059), and gold and foreign-currency holdings (EP-043)

- Status: revision 2. Direction approved by the owner on 2026-12-20 with enhancements, financial safeguards and execution controls, written into ADR-029, ADR-031 and this plan. PR A starts once its financial rules (section 6) are confirmed; each later PR needs its own authorization.
- Asked by the owner on 2026-12-20: options A (assets part 2 and its dashboard) and B (gold and foreign-currency portfolios).
- Rules: ADR-019 (capital movements), ADR-020 (links and metadata), ADR-021 (financed purchases), ADR-023 (ownership, valuation, holdings), ADR-028 (people), ADR-042 (photos), ADR-047 (record identity), ADR-051 (forward compatibility). Proposed with this plan for acceptance: ADR-029 (asset income, profitability, co-owners) and ADR-031 (gold purity and weight), with their open questions answered below.
- Order: four PRs in turn, with a stop after each (P1): PR A, EP-042 part 2; PR B, EP-059 (S23); PR C, EP-043 core; PR D, EP-043 screens.

## 0. What already exists

- **Assets** (EP-042 part 1, PR #120): S33 with acquisition with or without cash (`ASSET_BUY`), dated ownership changes (`asset_ownership`, basis points), manual dated valuations, sale (`ASSET_SELL`) or closing, reopen, linked income and expenses (`forAsset`), gain or loss shown only (A3).
- **Record links**: the registry already lists `coOwnedBy` (asset to person) and `hasReceipt` (asset to receipt); nothing writes them yet. Shares on links exist since EP-036 (ADR-028).
- **Photos** (EP-094): device-only attachments on transactions, transfers and refunds; in backups, never in CSV or sync.
- **Holdings**: ledger entry types `HOLDING_BUY` and `HOLDING_SELL` exist, with the cash-flow class "investment" (EP-049); nothing posts them. No `isInvestment` wallet flag yet (Batch 3 D1 left it for EP-043).
- **Dashboard framework** (EP-050) and filters (EP-052); S21 (EP-057) and S22 (EP-058) are the patterns for a module dashboard.

## 1. PR A, EP-042 part 2: what the user sees

- **Ownership** on S33 detail: the user's share and named co-owners (people, S14), each with a share and its dated history; Add or change a share. The total on any date is at most 100% (ADR-029). An optional total acquisition cost (the whole asset's price) beside the user's own cost.
- **Four figures** on the detail, labelled apart: total acquisition cost, your acquisition cost, total current valuation, your ownership value.
- **Income and costs**: the linked records card shows, per currency and for a chosen period, income received, operating expenses paid and net operating cash flow. Acquisition and disposal cash, realized gain or loss, unrealized gain or loss and depreciation to date are separate lines, never added in (ADR-029).
- **Recurring**: the S20 rule editor gets an optional Asset field; generated transactions carry the link.
- **Depreciation** (optional): Straight line with a start date (default the acquisition date), useful life and residual value. "Depreciated value (estimate)" and "Your valuation" (with its date) are both shown; the current valuation is the latest manual valuation when it is dated on or after the depreciation start, otherwise the depreciated value.
- **Damage**: "Record damage": date, description, note and photos; repairs are linked expenses. Nothing is posted and no valuation changes by itself.
- **Photos** on the asset (up to 5, EP-094 rules).
- **Sell**: one form for part or all of the user's share: share sold (at most the share held on the date), wallet, gross proceeds and selling costs; posts the net cash as `ASSET_SELL` and the ownership change in one command. Shows the cost of the part sold, realized gain or loss, and the share and cost that remain. Undo keeps the sale in history.
- **Financed purchases**: not in this batch (EP-117).

## 2. PR B, EP-059: the Assets dashboard (S23)

- Under More, beside S33, and linked from S33's totals. Read only; no new table.
- Per currency (never combined without a rate): number of active assets; full value and your share (estimates); what you paid; unrealized gain or loss (your ownership value minus your remaining acquisition cost, for assets bought with cash only); linked income, linked expenses and net for the period; gains and losses on sales in the period (shown only).
- By kind (vehicle, property, land, other) as bars beside their figures; values are never negative, so bars are safe. No donut.
- Period choices as on S21: This month (default), Last month, This year, All time, custom range. Values are "as of" the period's end; income and costs are within the period.
- Also: total personal acquisition cost, upcoming recurring asset expenses (next 30 days, never counted in a figure), ownership per asset and its latest valuation date. Disposed shares are not in current holdings; past income, costs and sales stay in their periods.
- Each figure opens its source: linked income and expenses open S03 filtered by asset (a new S19 facet, `asset`), so the list adds up to the figure; asset figures open S33.

## 3. PR C and PR D, EP-043: what the user sees

- **S34 Investments** (new, under More, after Assets): gold holdings and investment wallets.
- **Gold holding** (ADR-031): form (bar, coin, jewellery, other) and purity (karat 24, 22, 21, 18 or another whole karat, or a fineness such as 999.9), cost currency, all fixed at the first purchase. Detail: gross weight and pure content, remaining cost, average cost per gram, current value and unrealized gain (estimates, with the price and its date), realized gain to date; trades; prices.
- **Buy**: date, weight in g, kg, troy oz or tola (kept as entered), price, making charges, tax, other fees, wallet, merchant, photos. Another currency needs the rate and its date or the converted amount. Posts `HOLDING_BUY` of the total.
- **Sell**: date, weight (at most what is held), gross proceeds, selling costs, wallet. Posts `HOLDING_SELL` of the net, never income; shows cost removed and realized gain.
- **Correct**: void a trade and enter it again; refused if a later date would then hold less than was sold.
- **Prices**: per unit of weight, purity, currency and date; no value is shown without one.
- **Investment wallets**: an "Investment" switch on S07 for bank and other wallets, which says before saving that the wallet will leave Available cash. Optional cost of the balance at that moment. S34 shows the balance, costed and uncosted amounts, average cost, realized and unrealized gain (with a rate the user enters, never inferred), following ADR-031.
- **S07 and S03**: trades show as "Gold purchase" and "Gold sale" movements and open their holding.

## 4. Data

| Change | PR | Migration |
|---|---|---|
| Co-owners: `asset_ownership` rows gain optional `personId` (null is the user), dated like today's rows; asset ownership schema version 2 | A | none (JSON; optional field, ADR-051) |
| Asset: optional `totalCostMinor` and `historicalCostMinor` (known cost of an asset owned or received; absent is unknown, 0 is explicit zero); sale records `grossMinor`, `sellingCostsMinor` and `shareBasisPoints` | A | none (JSON) |
| Recurring rule version: optional `assetId`; generated transactions get a `forAsset` link | A | none (JSON) |
| Asset: optional `depreciation` (`{ method: 'straightLine', startDate, lifeMonths, residualMinor }`), absent meaning manual (ADR-051, optional field, asset schema version 2) | A | none (JSON) |
| `asset_events`: dated damage records (kind `damage`, description, note) | A | SQLite 24, IndexedDB 24, cloud `20261221000000_asset_events.sql` (RLS, `ep_sync_table`, `pull_changes`, no copied one-row index, EP-100) |
| Attachments: subject kinds `asset` and `assetEvent` | A | none (device only; older apps keep it, ADR-051) |
| Command `asset.sellPart` (an `ASSET_SELL` and an ownership change, atomic) | A | none |
| Backup format 12 with `asset_events`; formats 1 to 11 restore with none | A | — |
| New S19 facet `asset` (links only) | B | none |
| `holdings` (kind `gold`, form, purity as karat or fineness, cost currency, name), `holding_trades` (buy or sell, weight in 0.0000001 g units, entered unit and value, price, charges, tax, fees or selling costs, original amount and currency, rate and its date, movement id, status), `holding_prices` (purity, unit, currency, price, date) | C | SQLite 25, IndexedDB 25, cloud `20261222000000_holdings.sql` |
| Wallet: optional `isInvestment` and `investmentTracking` (`{ startedAt, costCurrency, openingCostMinor? }`); absent meaning off (ADR-026, ADR-051) | C | none |
| Attachments: subject kind `holdingTrade` | C | none |
| Commands `holding.buy`, `holding.sell` (trade and movement, atomic), replayed by `sync-push` | C | none |
| Backup format 13 with the three tables | C | — |
| CSV and Excel: trade movements stay plain movement rows with a `holding` name column; holdings and prices are not exported (Batch 6 D10) | C | — |

## 5. Core

**PR A**
- Domain: share check (user plus co-owners at most 10,000 bp on every date, including after back-dated changes); straight-line depreciated value by whole months from the start date, half away from zero, never below the residual; current valuation choice (ADR-029); cost of a part sold (remaining cost × sold ÷ held, half away from zero, the last sale takes the rest); net proceeds and realized gain; operating cash flow from linked records.
- Application: co-owner, damage, photo and part-sale use cases with ADR-047 binding; S33 loader adds them.
- Sync: `asset_events` sync like valuations (append only, added or deleted); `sync-push` replays `asset.sellPart` and refuses a part sale above the share held on its date.

**PR B**
- Application: one S23 loader from S33's data and S03's rows, so every income and cost figure equals its filtered list; tests reconcile them.

**PR C**
- Domain: exact weights with BigInt (0.0000001 g units); unit factors (gram, kilogram, troy ounce 31.1034768 g, tola 11.6638038 g); pure content; weighted-average cost per ADR-023 (sale removes cost at the average, half away from zero; the last sale removes all remaining cost); realized and unrealized gain; value only with a matching purity and currency or an explicit rate; investment wallet costing (ADR-031: costed and uncosted quantity, purchases, sales, other money in and out).
- ADR-023's worked examples become tests exactly as written (10 g, 5 g, sell 6 g; the USD 700 at 3.75 purchase).
- Commands `holding.buy` and `holding.sell`; a movement whose subject is a holding changes only through them, as debts and assets do.
- Reports: unchanged. Holding movements count in balances and in cash flow as investment, never in income, expense or budgets (ADR-019, EP-049).

## 6. Decisions (approved 2026-12-20) and financial rules to confirm

Approved: ADR-029 and ADR-031 directions, the four PRs with a gate after each, the risk-based testing strategy, and the exclusions (EP-117 financed asset purchases, the investment dashboard EP-060, net worth EP-044, external price or rate feeds).

Changed from revision 1 by the owner's requirements: co-owner shares are dated (was undated, C4); sales record selling costs; recurring rules can name an asset; depreciation has its own start date; gold holdings are per purity and form, with fineness; investment wallets get an explicit costing rule.

**Financial treatment, PR A (confirmed by the owner on 2026-12-20, with the clarifications in ADR-029: known, explicit-zero and unknown cost; historical cost without a cash transaction; "Cost basis unavailable"; unlinking posts nothing)**
- F1. Acquisition: unchanged from part 1. Bought with cash is an `ASSET_BUY` of the actual cash; owned or received posts nothing. Never an expense.
- F2. Disposal: `ASSET_SELL` of net proceeds (gross minus selling costs), never income; selling costs are never an expense too. Cost of the part sold as in ADR-029; realized gain shown only, whenever the cost is known (zero included); otherwise "Cost basis unavailable".
- F3. Depreciation: optional straight line, never posted; current valuation is the latest manual valuation dated on or after the depreciation start, otherwise the depreciated value; both shown, labelled.
- F4. Linked income and costs: ordinary transactions, counted once by their own rules; linking posts nothing.

**Financial treatment, PR C (final approval reserved until PR C; owner's conditions in ADR-031)**
- F5. Gold: purchase cost includes price, making charges, tax and fees in the trade (`HOLDING_BUY` of the total); weighted average per holding; sale `HOLDING_SELL` of net proceeds; corrections by void and re-entry.
- F6. Investment wallets: ADR-031's costing rule (starting balance uncosted unless entered; transfers from the cost currency are purchases; transfers to it are sales; other money in uncosted; other money out proportional, no gain).

**PR C, confirmed by the owner on 2026-12-21 (Q1 to Q5, with clarifications written into ADR-031)**
- Q1: costed and uncosted quantity kept apart; known, explicit-zero and unknown cost distinct; a sale with both parts removes them in proportion, and its realized gain covers only the known-cost part, marked incomplete otherwise (replaces "costed quantity first"). A same-currency transfer between tracked investment wallets with the same cost currency keeps cost; otherwise it arrives uncosted, never converted at a later rate.
- Q2: tracking is dated periods on the wallet; ending one keeps its history; starting again opens a new period, never combined; a known opening cost may be entered; neither posts or changes a balance. Available cash leaves the wallet out while it is tracked.
- Q3: a holding with a live trade is not deleted, and reads Sold at zero weight; trades are voided, never removed; later cost is re-derived, and a correction that would oversell a later date is refused.
- Q4: a cross-currency trade keeps the wallet's amount and currency, with the rate, its date and the converted amount stored; a confirmed rate or converted amount is required; rounding is half away from zero, once; never a current rate.
- Q5: bank and other wallets only.
- Sections 6 to 10: entered weight and unit beside grams; form and purity kept, equivalent finenesses normalized, forms never merged; charges, tax and fees are cost, selling costs reduce proceeds; no negative holding or cost; deterministic order; dated price history by purity, form, unit and currency, no substitution; trade and movement atomic with EP-115 idempotency; offline sales above what is held refused on the server; ADR-051 compatibility; RLS; tables, migrations and backup format 13; risk-based tests and a 1,000-trade benchmark; no PR D, EP-060, EP-044 or price feed without authorization.

**Conflicts with accepted ADRs:** none found. ADR-023 is extended, not changed: dated co-owner shares follow its dated-ownership rule; selling costs mirror its purchase-charge rule; investment wallets keep its "the wallet is the position" rule. ADR-026's optional wallet fields cover `isInvestment`.

## 7. Risks

- **Older apps**: the asset's optional `estimate` and the `asset` attachment kind are kept by apps since EP-114 (ADR-051); a newer asset schema version makes an older app hold the record, not change it. Holding tables are unknown to older apps and held (EP-114).
- **Holding movements and sync**: `sync-push` must refuse a plain `movement.revise` or `void` on a holding's movement, as for assets and debts.
- **Cost basis across currencies**: the rate is entered, never inferred; a holding's cost is only ever in its cost currency.
- **Available cash changes** for a wallet switched to Investment: Home, S06 and S02 figures move; the switch says so before saving (PR D). No existing wallet is tracked, so PR C changes no figure for existing data.
- **Size**: S23 and S34 read all assets, holdings and trades; benchmarked at 1,000 trades against the EP-037 targets.

## 8. Tests

- Owner's lists (2026-12-20) are the minimum: for assets, ownership and its changes, co-owner contributions, linked and recurring income and costs, depreciation and valuations, partial and full sales, gains, dashboard reconciliation; for investments, purity and weight conversions, weighted average, several purchases and partial sales, fees and selling costs, cross-currency trades, investment designation and existing balances, transfers, withdrawals and spending through an investment wallet, voids and corrections, no negative holding or duplicate, offline, sync, backup and restore, ADR-051 compatibility.
- Domain: co-owner share checks; straight-line estimates (month edges, residual, later valuation); part-sale gain; grams arithmetic and unit factors; ADR-023's two worked examples exactly; last sale clears cost; missing rate blocks.
- Application (SQLite): co-owners, damage, photos, part sale (balance, cash flow, no income); S23 figures equal S03 filtered by asset; holding buy and sell across currencies; investment wallet leaving Available cash; backup round trips (formats 12 and 13, older formats with none).
- Cloud (local stack): RLS on the new tables; `asset.sellPart`, `holding.buy` and `holding.sell` replay; a plain revise of a holding movement refused; a sale above the held quantity refused.
- Web (Playwright): S33 additions, S23, S34, the S07 switch, English and Arabic, offline, axe, ADR-047 moves.
- Android: Jest for the new screens; Maestro flows for an asset with co-owners, damage and a part sale, and for a gold holding bought, priced and partly sold.

## 9. Commands

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm format:check`, `node scripts/build-catalog.mjs --check`; the affected Playwright specs; `CLOUD_E2E` tests on the local Supabase stack; `pnpm run android:release` and the Maestro flows on the emulator.

## 10. Catalog

At each merge, counts only: F-07.03, F-07.05 to F-07.10 with PR A (F-07.02 stays Partial while EP-117 is open); F-15.03 with PR B; F-09.01 to F-09.06 with PR C and PR D. F-09.07 (performance history) stays with EP-060. No PDF and no review page.
