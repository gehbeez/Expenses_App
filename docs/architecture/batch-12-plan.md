# Batch 12 plan: merchants and products (EP-045), and assets, part 1 (EP-042)

- Status: approved by the owner on 2026-12-16 with M1 to M8, A1 to A7, P1 and P2 as recommended; ADR-053 accepted.
- Rules: ADR-053 (proposed with this plan: merchants, products and prices); ADR-019, ADR-020 and ADR-023 (accepted) for assets; ADR-052 (receipts), ADR-045 (derived ids), ADR-047 (record identity), ADR-051 (forward compatibility).
- Not used: ADR-029 (asset income, profitability, co-owners, damage) stays proposed; this part of EP-042 needs none of its rules.
- Order: two PRs in turn, with a stop after each (P1): PR A, EP-045; PR B, EP-042 part 1.

## 0. What already exists

- **Receipts** (EP-017): `merchantName` as free text; items with description, quantity (exact, 3 places), unit (free text, 16 characters), unit price and total; duplicate warning by merchant name, date and total.
- **Record links** (EP-036): the registry already lists `atMerchant` (from transactions, transfers and movements to a merchant) and `forAsset`, `coOwnedBy` and `hasReceipt` for assets. No merchant, product or asset table exists.
- **Movements** (EP-035): `ASSET_BUY` and `ASSET_SELL` with `movement.record`, `revise` and `void`, a subject of type `asset`, the cash-flow class "asset acquisitions" (EP-049) and S07 labels "Asset purchase" and "Asset sale". Nothing creates one yet.

## 1. EP-045: what the user sees (PR A)

- **S31 Merchants** (new, under More): list with search, each with its spending this month; Add merchant. Detail: name, rating (1 to 5), note, spending by month per currency (expenses less refunds), its latest transactions with "See all" to S03, and the products bought there with their latest price. Rename, Delete (confirmed).
  - A "From your receipts" section lists receipt merchant names that match no merchant yet, each with "Add as merchant". Nothing is created by itself.
- **S32 Products** (new, under More): list with search, each with its latest price. Detail: name, brand, default unit; price history (date, merchant, quantity, unit, total, price per unit); lowest and latest price per currency and comparable unit; the change since the previous purchase. Rename, Delete (confirmed).
- **S18**: the merchant field becomes a picker with search and "Add merchant" (the typed name stays as the receipt's free text). Each item gets an optional product picker with "Add product", prefilled from the description.
- **S04, More details**: a Merchant field on income and expenses, like Event (EP-039). A refund follows its original's merchant.
- **S05**: the merchant, linking to S31. **S03 and S19**: a merchant filter and chip.
- Confirming a receipt that names a merchant also links its payments to that merchant (posting nothing).

## 2. EP-042 part 1: what the user sees (PR B)

- **S33 Assets** (new, under More, after Savings goals): list of active assets with their estimated value and your share; a closed "Sold or closed (n)" section. Add asset.
- **Add asset**: name, type (vehicle, property, land or other, a label only), currency, value at acquisition, your ownership (percent, default 100), acquisition date, note, and how it was acquired:
  - **Bought with cash**: wallet (in the asset's currency) and the amount you paid, fees paid in the purchase included. Saving records the asset and an `ASSET_BUY` movement in one command (ADR-019): the wallet falls, and no expense or budget changes.
  - **Already owned or received**: no cash, nothing posted (ADR-019).
- **Detail**: estimated value and your share (value × ownership, ADR-023), what you paid, the latest valuation and its date, labelled "Estimate"; valuations (dated, added or deleted); ownership changes (dated); linked income and expenses (insurance, maintenance, rent, as records linked to the asset, ADR-020); the asset's movements.
- **Sell or close**: Sold (wallet and proceeds: an `ASSET_SELL` movement, never income) or Lost or written off (no cash). The detail then shows proceeds minus what you paid as the gain or loss, labelled "Not counted as income or expense". Undo by deleting the sale, which voids its movement.
- **S04, More details**: an Asset field on income and expenses (metadata, posts nothing).
- **S07**: asset movements open their asset.

## 3. Data

| Change | PR | Migration |
|---|---|---|
| `merchants`: name, note, rating; id derived from owner and normalized name | A | SQLite 22, IndexedDB 22, cloud `20261216000000_merchants_products.sql` (RLS, `ep_sync_table`, `pull_changes`, no copied one-row index, EP-100) |
| `products`: name, brand, default unit; id derived from owner, name and brand | A | same |
| Receipt: optional `merchantId`; item: optional `productId` | A | none (JSON; optional fields, ADR-051) |
| Links `atMerchant` (registry entry exists) | A | none |
| Backup format 10 with the two tables; formats 1 to 9 restore with none | A | — |
| CSV and Excel: `merchant` column; import creates missing merchants by name, as tags (EP-039 D7) | A | — |
| `assets`: name, type, currency, acquired date and value, note, status (active, sold, closed) | B | SQLite 23, IndexedDB 23, cloud `20261217000000_assets.sql` |
| `asset_valuations` and `asset_ownership`: dated, append-only rows (ADR-023: earlier figures never change) | B | same |
| Command `asset.acquire` (asset record and `ASSET_BUY` movement, atomic) and `asset.dispose` (status and, when sold, `ASSET_SELL`) | B | none |
| Backup format 11 with the three tables | B | — |
| CSV and Excel: asset movements stay plain movement rows, with an `asset` name column; assets themselves are not exported (Batch 6 D10) | B | — |

## 4. Core

**PR A (EP-045)**
- Domain: merchant and product name keys; unit measures (g/kg, ml/l, piece) with exact factors; price points from confirmed receipt items (item total after its own discount and tax, receipt not draft, payment not voided); lowest, latest and change per currency and comparable unit, worked out with BigInt.
- Application: merchant and product use cases (create, rename, delete) with ADR-047 binding; receipt confirm also links payments to the receipt's merchant; S31, S32 loaders; merchant spending reconciles with S03 filtered by that merchant.
- Sync: two tables synced like tags (derived ids merge); `sync-push` refuses a live `atMerchant` link, `merchantId` or `productId` naming a merchant or product neither in the push nor the account.

**PR B (EP-042 part 1)**
- Domain: attributable value (full value × basis points, half away from zero, never stored); latest valuation on or before a date; gain or loss on disposal (proceeds minus what was paid, shown only).
- Commands `asset.acquire` and `asset.dispose`, replayed by `sync-push` with the shared domain code; a movement whose subject is an asset changes only through them, as debt movements do (EP-016).
- Reports: unchanged. Asset movements already count in balances and in cash flow as asset acquisitions and sales, never in income, expense or budgets (ADR-019, EP-049). Valuations post nothing.

## 5. Decisions for the owner

**EP-045**
- **M1. ADR-053** takes the merchant and product rules out of ADR-033, which stays proposed for other attachments. Recommended.
- **M2. Derived ids** for merchants and products, so two devices make one record; a rename onto a name in use is refused. Recommended.
- **M3. Existing receipts are not changed.** S31 offers their merchant names as suggestions; nothing is created or linked by itself. Recommended.
- **M4. A Merchant field on S04** for income and expenses (not transfers or movements); a refund follows its original. Recommended.
- **M5. Prices from confirmed receipts only**, per currency and comparable unit; nothing stored. Recommended.
- **M6. Units**: mass, volume and count compare by exact factors; any other unit only with itself. Recommended.
- **M7. No merging** of duplicate merchants or products in this batch; rename and delete only (ADR-033's open question deferred). Recommended.
- **M8. Ratings on merchants only**, not on a visit (ADR-033's open question). Recommended.

**EP-042 part 1**
- **A1. In this part**: register, acquisition with or without cash, ownership with dated changes, manual valuations, linked income and expenses, disposal by sale or closing. **Later (EP-042 part 2)**: named co-owners, income and profitability figures, depreciation, damage records, asset photos, financed purchases (EP-038 D2), partial sales; the S23 dashboard (EP-059) and net worth (EP-044) stay separate. Recommended.
- **A2. One currency per asset**; a purchase or sale uses a wallet in that currency, with no rate. Alternative: other currencies with the amount typed in both, as ADR-023 allows for holdings. Recommended: one currency.
- **A3. Gain or loss is shown only**, never income or expense (ADR-023's default; settles the open item for EP-042). Recommended.
- **A4. What you paid is the cash you paid** (fees in the purchase included), not a share of the value (ADR-023: cash stays actual). Recommended.
- **A5. Valuations are manual and dated**; until the first one, the value at acquisition is the estimate. No depreciation in this part. Recommended.
- **A6. An asset with a live movement cannot be deleted**, only sold or closed; an acquisition is corrected by editing it, which revises its movement. Recommended.
- **A7. Linked income and expenses are listed** on the asset, with no profitability total until ADR-029 is decided. Recommended.

**Both**
- **P1. Two PRs**, EP-045 then EP-042 part 1, each committed in steps, with a stop after each. Recommended.
- **P2. Testing** (risk-based): targeted tests while building; before each merge, the affected web specs in Chromium, the new specs in Firefox and WebKit, the new and affected Android flows, cloud tests for the new tables (RLS, sync, replay); full suites at the end of the batch. Recommended.

## 6. Risks

- **Asset movements and sync**: today no movement carries an asset subject; `sync-push` must refuse a plain `movement.revise` or `void` on one, or a device could change an acquisition without its asset (as EP-016 did for debts).
- **Price comparisons**: a unit typed differently ("KG", "kilo") would not compare. The picker offers the known units; any other text compares only with itself, and S32 shows those apart.
- **Older apps**: they keep `merchantId` and `productId` (ADR-051) and hold records of the new tables they do not know (EP-114). A movement with an asset subject already reads as a plain movement.
- **Size**: S32 price history reads every confirmed receipt with that product; benchmarked at 1,000 receipts, against the EP-037 targets.

## 7. Tests

- Domain: unit factors and comparisons; price points (draft, voided payment and adjustments left out); attributable value rounding; gain or loss; `asset.acquire` and `asset.dispose` replay and refusal.
- Application (SQLite): merchant and product create, rename refused, delete removing links; receipt confirm linking payments; merchant spending equal to S03 filtered by merchant; asset acquire with and without cash (balances, cash flow, no expense), valuation, ownership change, sale and its undo; backup round trips (formats 10 and 11, older formats with none); CSV round trip with merchants.
- Cloud (local stack): RLS on the five tables; derived ids merging from two devices; refused link to a missing merchant; asset command replay; a plain revise of an asset movement refused.
- Web (Playwright): S31, S32, S33 and the new S04, S18, S05 and S03 fields, English and Arabic, offline, axe, ADR-047 moves.
- Android: Jest for the new screens; Maestro flows for merchants and products, and for an asset bought, valued and sold.

## 8. Commands

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm format:check`, `node scripts/build-catalog.mjs --check`; the affected Playwright specs; `CLOUD_E2E` tests on the local Supabase stack; `pnpm run android:release` and the Maestro flows on the emulator.

## 9. Catalog

At each merge, counts only: F-11.03 to F-11.05 (merchants, ratings, merchant history) and F-14.01 to F-14.05 with PR A; F-07.01 to F-07.04, F-07.07 and F-07.08 with PR B, marked Partial where part 2 holds the rest. No PDF and no review page.
