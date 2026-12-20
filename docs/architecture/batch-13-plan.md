# Batch 13 plan: assets, part 2 (EP-042) with the Assets dashboard (EP-059), and gold and foreign-currency holdings (EP-043)

- Status: draft for the owner's approval (2026-12-20). No code until it is approved.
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

- **Named co-owners** on S33 detail: "Co-owners" lists people (S14) with their share; Add co-owner picks a person and a share. The user's share and the co-owners' together never exceed 100%. Cash stays actual: no co-owner amount is posted (ADR-023).
- **Income and costs**: the linked records card gains totals per currency for a chosen period: income, expenses and "Net from linked records". Disposal gain or loss is shown on its own line beside it, not added in (C2).
- **Depreciation** (optional, per asset): "Estimate method": Manual valuations (default, today's behaviour) or Straight line, with useful life in years and an optional residual value. With straight line, the estimate falls evenly from the value at acquisition to the residual; a manual valuation dated later wins from its date, and depreciation stops there (C3). Always labelled "Estimate"; posts nothing.
- **Damage**: "Record damage": date, note, optional estimated value after the damage (saved as a valuation of that date). Repairs are ordinary expenses linked to the asset. Total loss stays "Lost or written off".
- **Photos**: up to 5 photos per asset, as on transactions (EP-094: camera or gallery on Android, file or camera on web; zoom; device only; in backups).
- **Sell part**: on an asset bought with cash or owned, "Sell part of my share": wallet, proceeds and the share sold (in percent of the asset). It posts an `ASSET_SELL` and a dated ownership change in one command; gain or loss on that part is proceeds minus what was paid for it (paid × share sold ÷ share held), shown only. Selling the whole remaining share is the existing Sell.
- **Financed purchases**: not in this batch (C6).

## 2. PR B, EP-059: the Assets dashboard (S23)

- Under More, beside S33, and linked from S33's totals. Read only; no new table.
- Per currency (never combined without a rate): number of active assets; full value and your share (estimates); what you paid; estimated change (your share of value minus what you paid, for assets bought with cash only); linked income, linked expenses and net for the period; gains and losses on sales in the period (shown only).
- By kind (vehicle, property, land, other) as bars beside their figures; values are never negative, so bars are safe. No donut.
- Period choices as on S21: This month (default), Last month, This year, All time, custom range. Values are "as of" the period's end; income and costs are within the period.
- Each figure opens its source: linked income and expenses open S03 filtered by asset (a new S19 facet, `asset`), so the list adds up to the figure; asset figures open S33.

## 3. PR C and PR D, EP-043: what the user sees

- **S34 Investments** (new, under More, after Assets): gold holdings and investment wallets.
- **Gold holding**: name, karat (24, 22, 21 or 18 offered; any 1 to 24 can be typed, H2), cost currency (fixed at the first purchase). Detail: quantity in grams, total cost, average cost per gram, latest price and its date, value and unrealized gain (estimates), realized gain to date; trades list; prices list.
- **Buy**: date, grams (or another weight unit converted exactly, the entered value kept, H3), wallet and amount paid (making charges paid in the purchase included, ADR-023). If the wallet's currency differs from the cost currency, the user enters the rate and its date or the converted amount; a missing rate blocks the trade. Posts `HOLDING_BUY`.
- **Sell**: date, grams (up to what is held), wallet and proceeds; same currency rule. Posts `HOLDING_SELL`, never income; realized gain shown.
- **Prices**: manual, per gram of the holding's karat, in a currency, dated. A holding is valued only with a price for its karat and in its cost currency, or with an explicit rate; otherwise value is not shown.
- **Investment wallets**: an "Investment" switch on S07 for bank and other wallets (`isInvestment`). Such a wallet leaves Available cash (it stays in Total wallet holdings, on its own line), and S34 lists it with its balance; its average cost comes from the transfers into it, as ADR-023 says. No separate holding is made, so it is never counted twice.
- **S07 and S03**: holding trades show as "Gold purchase" and "Gold sale" movements and open their holding.

## 4. Data

| Change | PR | Migration |
|---|---|---|
| Co-owners: `coOwnedBy` links with a share in basis points (registry entry exists) | A | none |
| Asset: optional `estimate` (`{ method: 'straightLine', lifeMonths, residualMinor }`), absent meaning manual (ADR-051, optional field, asset schema version 2) | A | none (JSON) |
| `asset_events`: dated damage records (kind `damage`, note, optional valuation id) | A | SQLite 24, IndexedDB 24, cloud `20261221000000_asset_events.sql` (RLS, `ep_sync_table`, `pull_changes`, no copied one-row index, EP-100) |
| Attachments: subject kind `asset` | A | none (device only; older apps keep it, ADR-051) |
| Command `asset.sellPart` (an `ASSET_SELL` and an ownership change, atomic) | A | none |
| Backup format 12 with `asset_events`; formats 1 to 11 restore with none | A | — |
| New S19 facet `asset` (links only) | B | none |
| `holdings` (kind `gold`, karat, cost currency, name), `holding_trades` (buy or sell, grams as a decimal string, entered unit and value, original amount and currency, rate and its date, cost or proceeds in the cost currency, movement id), `holding_prices` (karat, currency, price per gram, date) | C | SQLite 25, IndexedDB 25, cloud `20261222000000_holdings.sql` |
| Wallet: optional `isInvestment` (absent meaning false; ADR-026, no migration) | C | none |
| Commands `holding.buy`, `holding.sell` (trade and movement, atomic), replayed by `sync-push` | C | none |
| Backup format 13 with the three tables | C | — |
| CSV and Excel: trade movements stay plain movement rows with a `holding` name column; holdings and prices are not exported (Batch 6 D10) | C | — |

## 5. Core

**PR A**
- Domain: co-owner share check (user + co-owners ≤ 10,000 bp on every date); straight-line estimate by whole months, rounded half away from zero, never below the residual; a later manual valuation wins; part-sale gain (paid × sold ÷ held, half away from zero).
- Application: co-owner, damage, photo and part-sale use cases with ADR-047 binding; S33 loader adds them.
- Sync: `asset_events` sync like valuations (append only, added or deleted); `sync-push` replays `asset.sellPart` and refuses a part sale above the share held on its date.

**PR B**
- Application: one S23 loader from S33's data and S03's rows, so every income and cost figure equals its filtered list; tests reconcile them.

**PR C**
- Domain: exact grams with BigInt (`'10.125'` style decimal strings, at most 3 decimals); unit factors (gram, kilogram, ounce troy 31.1034768 g, tola 11.6638038 g, H3); weighted-average cost per ADR-023 (sale removes cost at the average, half away from zero; the last sale removes all remaining cost); realized and unrealized gain; value only with a matching karat and currency or an explicit rate.
- ADR-023's worked examples become tests exactly as written (10 g, 5 g, sell 6 g; the USD 700 at 3.75 purchase).
- Commands `holding.buy` and `holding.sell`; a movement whose subject is a holding changes only through them, as debts and assets do.
- Reports: unchanged. Holding movements count in balances and in cash flow as investment, never in income, expense or budgets (ADR-019, EP-049).

## 6. Decisions for the owner

**ADR-029 and EP-042 part 2**
- **C1. Accept ADR-029** as written, with C2 to C4 answering its open items. Recommended.
- **C2. Profitability uses the user's actual cash** of linked records, not a share of them (ADR-023: cash stays actual). Gains and losses on sales stay shown only (A3) and appear beside the net, not added into it. Recommended.
- **C3. Depreciation: straight line, optional per asset**, by whole months; a later manual valuation replaces it from its date. Alternative: no depreciation, manual valuations only. Recommended: straight line, optional.
- **C4. Co-owners are current links with shares**, not dated: the user's own share stays dated (ADR-023), and the total of the user and co-owners may not exceed 100% today. Recommended.
- **C5. Partial sales** by share of the asset, with the gain on that part shown only. Recommended.
- **C6. Financed asset purchases are left out of this batch** and become their own item (EP-117, P2, R2) with their own plan: an asset bought with a loan touches ADR-021's recognition rules, the debt module and corrections, and needs a careful design of its own. Recommended. Alternative: include it here, which adds a fifth PR and the largest risk in the batch.

**EP-059**
- **D1. S23 under More**, with the period choices of S21, one currency at a time. Recommended.
- **D2. Estimated change only for assets bought with cash**; assets owned or received have no cost to compare. Recommended.

**ADR-031 and EP-043**
- **H1. Accept ADR-031** as written, with H2 to H4 answering its open items. Recommended.
- **H2. Karats**: 24, 22, 21 and 18 offered; any whole karat from 1 to 24 can be typed. No recasting between karats (not proposed in ADR-031). Recommended.
- **H3. Weight units**: grams, kilograms, troy ounces and tolas, converted exactly and kept as entered. Recommended.
- **H4. Making charges** paid in the purchase stay in cost; a sale's proceeds are what was received, with no special resale treatment. Recommended.
- **H5. Gold only** in this batch; silver or other metals later by adding a kind. Recommended.
- **H6. `isInvestment` on bank and other wallets** (not cash or credit): leaves Available cash, shown on its own line in Total wallet holdings, listed on S34. Recommended.
- **H7. No investment dashboard** (EP-060) or net worth (EP-044) in this batch; they follow with their own plans. Recommended.

**All**
- **P1. Four PRs** (A: EP-042 part 2, B: EP-059, C: EP-043 core, D: EP-043 screens), each committed in steps, with a stop after each, merged only with the owner's approval. Recommended.
- **P2. Testing** (risk-based): targeted tests while building; before each merge, the affected web specs in Chromium, the new specs in Firefox and WebKit, the new and affected Android flows, cloud tests for new tables (RLS, sync, replay); full suites at the end of the batch. Recommended.

## 7. Risks

- **Older apps**: the asset's optional `estimate` and the `asset` attachment kind are kept by apps since EP-114 (ADR-051); a newer asset schema version makes an older app hold the record, not change it. Holding tables are unknown to older apps and held (EP-114).
- **Holding movements and sync**: `sync-push` must refuse a plain `movement.revise` or `void` on a holding's movement, as for assets and debts.
- **Cost basis across currencies**: the rate is entered, never inferred; a holding's cost is only ever in its cost currency.
- **Available cash changes** for a wallet switched to Investment: Home, S06 and S02 figures move; the switch says so before saving.
- **Size**: S23 and S34 read all assets, holdings and trades; benchmarked at 1,000 trades against the EP-037 targets.

## 8. Tests

- Domain: co-owner share checks; straight-line estimates (month edges, residual, later valuation); part-sale gain; grams arithmetic and unit factors; ADR-023's two worked examples exactly; last sale clears cost; missing rate blocks.
- Application (SQLite): co-owners, damage, photos, part sale (balance, cash flow, no income); S23 figures equal S03 filtered by asset; holding buy and sell across currencies; investment wallet leaving Available cash; backup round trips (formats 12 and 13, older formats with none).
- Cloud (local stack): RLS on the new tables; `asset.sellPart`, `holding.buy` and `holding.sell` replay; a plain revise of a holding movement refused; a sale above the held quantity refused.
- Web (Playwright): S33 additions, S23, S34, the S07 switch, English and Arabic, offline, axe, ADR-047 moves.
- Android: Jest for the new screens; Maestro flows for an asset with co-owners, damage and a part sale, and for a gold holding bought, priced and partly sold.

## 9. Commands

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm format:check`, `node scripts/build-catalog.mjs --check`; the affected Playwright specs; `CLOUD_E2E` tests on the local Supabase stack; `pnpm run android:release` and the Maestro flows on the emulator.

## 10. Catalog

At each merge, counts only: F-07.03, F-07.05 to F-07.10 with PR A (F-07.02 stays Partial while C6 is open); F-15.03 with PR B; F-09.01 to F-09.06 with PR C and PR D. F-09.07 (performance history) stays with EP-060. No PDF and no review page.
