# Release 2 completion plan (consolidated)

Status: **approved** by the owner on 2026-12-23, D1 to D15 with the clarifications in section 10. Batches 14 and 15 are authorized. It replaces separate plans for each remaining R2 item. Each PR still gets a short check-in only where a decision below leaves something open.

Baseline: `main` 4a1c81b. Batch 13 is closed: PR #128 has its full suites, and EP-043 is Done. The owner's hands-on acceptance of Batch 12 and Batch 13 stays pending.

## 1. Remaining R2 items

| Item | What | Hard dependencies (all merged unless named) | State |
|---|---|---|---|
| EP-044 | Net worth, S27 | EP-016, EP-042, EP-043, EP-050 | Ready |
| EP-117 | Asset bought with a loan or in installments | EP-038, EP-042 | Ready; financial core |
| EP-054 | S10 on the dashboard framework | EP-050, EP-052 | Ready |
| EP-055 | S08 on the dashboard framework | EP-050 | Ready |
| EP-060 | Investment dashboard, S24, with performance history (F-09.07) | EP-043, EP-050 | Ready |
| EP-061 | Events & Trips dashboard, S25 (F-10.04 spending by participant, F-10.05 event history) | EP-039, EP-040, EP-050 | Ready |
| EP-062 | Merchant and product price dashboard, S26 | EP-045, EP-050 | Ready |
| EP-103 | Sync profile settings | EP-021, EP-053 | Ready; sync change |
| EP-087 | Import people from the address book | EP-016 | Needs a dependency (`expo-contacts`) |
| EP-074 | Design system completion | EP-070 | Mostly done by the redesign; gaps remain (section 5) |
| EP-101 | Android quick flick on a text field | none | Recorded, no fix (2026-12-01) |
| EP-046, EP-047, EP-068 | Receipt reading, voice and chat drafts, AI suggestions | Legal review (ADR-008), AI provider approval, ADR-034 (proposed) | Blocked outside the code |
| EP-067 | Backup to the user's Google Drive | EP-026, legal review, Google Cloud project | On hold (owner, 2026-11-30) |
| EP-118 (new) | Firefox S08 "Add a member budget" link flake, about 1 run in 10, also on Batch 12's `main` | none | Proposed in Batch 13 verification |

## 2. What the code already shares, and what is missing

There is already a lot to build on:
- **Valuation.** The rules live in `packages/domain`:
  - `holdings.ts`: `priceFor` and the dated value of a weight;
  - `investments.ts`: investment periods and costed amounts;
  - `assets.ts`: your share, valuations as of a date, depreciation;
  - `fx.ts`: ADR-038 rates.
  PR D added the valuation status (recent, estimated, outdated, unavailable).
- **Aggregation.** `walletHoldings` gives available cash, total holdings, the investment line and amount owed. `holdingsView` and `investmentScreens.ts` give the S34 totals, `assetDashboard.ts` gives S23, and `debtDashboard.ts` gives S21's owed and owed-to-me figures.
- **Periods.** `debtDashboardPeriod` is already reused by S23.
- **Drill-downs.** The S19 facets (asset, debt-related, wallet cash, person, tag, event, merchant) make every figure open a list that adds up to it.
- **Charts.** A donut, trend bars and bar rows are drawn by hand in `premium.tsx`, on web and Android.

What is missing:
- **One "financial position" function.** Each screen adds up its own part, so net worth would add up a fifth time.
- **A registry for more than one dashboard.** The dashboard registry knows only `'main'` (`DashboardId = 'main'`). S21, S22, S23 and S34 are standalone screens.
- **A shared filter bar.** Each dashboard builds its own period, currency and range controls.

**Proposal, one shared layer built first.**
1. **`financialPosition(asOf, currency)`** in `packages/domain` and `packages/application`.
   - It returns, per currency, every component of net worth with its valuation status:
     - wallets, with tracked investment wallets on their own line and credit balances as liabilities;
     - assets at your share;
     - gold holdings, by purity and form;
     - money owed to you and money you owe, from S21's rules.
   - Each component has a count of what is valued and what is not. A missing price, rate or valuation is never read as zero.
   - S27, S24, and later S02, S06, S23 and S34 read it instead of adding up their own. The existing figures must not change, and tests compare them field by field before any screen switches.
   - It checks INV-D10 (each wallet, asset, holding and debt counted once) as a test.
2. **Dashboard framework, version 2.**
   - `DashboardId` grows to S08, S10, S24, S25, S26 and S27.
   - One `DashboardFilters` model: period presets and a custom range, currency, wallets, and the facets above, written to the address fragment as ADR-046 requires.
   - The period helper, the filter bar and the charts move out of S21 and S23 into shared components on web and Android, with no visible change to S21 and S23.
3. **One history helper for "value over time".**
   - It builds month-end points from dated records only: valuations, prices, ownership changes, trades and ledger entries. Nothing is stored, as EP-037 decided: no summaries without evidence.
   - S27's trend and S24's performance history both use it.

## 3. Grouping: changes to the proposed batches

- **Batch 14, Financial position and dashboards.** It holds EP-117, EP-044, EP-054, EP-055, EP-060, EP-061 and EP-062, as you proposed. It runs as two streams, A and B below, rather than one queue.
- **EP-117 runs in parallel with EP-044, not before it.**
  - Net worth does not depend on it. A financed asset shows up as an asset (your share at its value) plus a debt (what is owed), and both already reach net worth through their own lines.
  - The only joint check is that such an asset is counted once and its debt once. It goes in the S27 PR as an integration test, so the S27 PR merges after the EP-117 core.
  - EP-117 is the only financial core change in the batch: ledger, `sync-push` replay and storage. It gets its own PR and the financial integrity suites before you review it.
- **EP-054 and EP-055 are small.** The backlog says "S10 and S08 move onto the framework, existing tests pass unchanged". They become the first consumers of the framework PR, which proves the framework on real screens. If you would rather drop them, the framework PR still proves itself on S21 and S23.
- **Batch 15, Platform and UX.** It holds EP-103, EP-087, the remaining gaps of EP-074, and EP-118.
  - EP-103 and EP-087 touch no dashboard file. They can start during Batch 14, in a second worktree, once stream A's core has merged; section 4 explains why.
  - EP-074 waits for the Batch 14 shared components; section 5 explains why.
- **Batch 16, AI and advanced.** No implementation. Section 7 has the list of what must be decided first. EP-067 stays on hold.

## 4. PR structure, parallel streams and order

| PR | Contents | Stream | Storage or sync change | Merge after |
|---|---|---|---|---|
| 14-1 | `financialPosition` core and tests; EP-044 net worth figures (no screen); the history helper | A | None | — |
| 14-2 | EP-117 core: a financed asset purchase command (cash part `ASSET_BUY`, debt for the rest, reusing the EP-038 installment purchase), its correction, `sync-push` replay, history upload check | B | Optional asset field; asset schema version up (ADR-051); backup format 14; no new table expected | — |
| 14-3 | Dashboard framework v2: registry, `DashboardFilters`, shared filter bar and charts on web and Android; S21 and S23 moved onto them unchanged; S10 (EP-054) and S08 (EP-055) on the framework | A | None | 14-1 |
| 14-4 | S27 Net worth (EP-044), S24 Investment dashboard with performance history (EP-060), EP-117 screens (the "Buy in installments" form gains "This is an asset"), and the financed-asset integration test | A | None | 14-2, 14-3 |
| 14-5 | S25 Events & Trips (EP-061, with F-10.04 and F-10.05) and S26 price analytics (EP-062) | A | None | 14-3 |
| 15-1 | EP-103 settings sync | C | New synced record kind or settings class, cloud migration | 14-2 (migration numbers) |
| 15-2 | EP-087 contact import (Android) | C | None (people records as today) | — |
| 15-3 | EP-074 gaps and EP-118 | A | None | 14-5 |
| V | One verification PR: full web, Android and cloud suites, catalog counts, backlog | — | — | All |

How the work runs:
- **Streams.**
  - A (aggregation and screens) and B (EP-117 core) run side by side in separate worktrees.
  - C starts in the second worktree once 14-2 has merged: it needs the next migration numbers after EP-117, and it should not race with EP-117 for `sync-push`.
- **Shared files.** The places where streams can collide are:
  - `packages/application/src/index.ts` and the message catalog in `packages/ui`, which only gain lines;
  - `MoreHub` and `MORE_ITEMS`, where S24 to S27 are added in one place, in 14-4 and 14-5;
  - `sync-push`, touched by 14-2 and 15-1, in that order;
  - migration and backup format numbers, taken in merge order.
  Every PR rebases on `main` before review, as done for the stacked Batch 13 PRs.
- **Where the real time saving is.** It is less in running several coding agents at once and more in overlapping coding with machine time:
  - the full web suite takes about 1.3 h, and the Maestro suite about 4 to 5 h on the one emulator;
  - targeted Maestro flows and the cloud tests run in the background while the next PR is written.
  Separate subagents for each stream would each have to relearn the repository, which costs more tokens than it saves. I recommend one agent working two worktrees, unless you ask for subagents.
- **Critical path.** Your approval of this plan → 14-1 → 14-3 → 14-4 (also waiting on 14-2) → verification. EP-117's core (14-2) is the riskiest piece, so it starts on day one in its own stream.

## 5. EP-074 and EP-101

**EP-074.** The redesign (EP-088 to EP-099) has already built `WalletCard`, `TransactionRow`, the category picker, the bottom sheet, toast and success feedback, and moved every screen onto the shared components. What is left:
- several errors at once on a form (gap G16);
- a shared amount and currency input;
- a table for wide screens;
- tablet layouts on Android (G3).
It starts after 14-3 and 14-5, which add the shared filter bar and charts, so that the two do not edit the same components at the same time. Before code, a one-page audit lists each gap with the screens it touches, and you choose which ones go in.

**EP-101.** I recommend **keeping the documented limitation**.
- The cause is React Native's prebuilt Android text field holding the touch until its first move.
- A fix means building React Native from source, or writing our own native text field. Either is a large build and maintenance cost for every later Expo upgrade.
- Only a flick of about 40 ms that starts on a field is lost, and nobody has reported it in use.
- Check it again on your Xiaomi during the EP-025 phone run. It comes back as its own plan only if you can feel it there.

## 6. Testing and acceptance

- **While building:** targeted unit, integration and affected end-to-end tests, as now.
- **Before review of a financial core PR (14-1, 14-2, 15-1):**
  - the domain and application suites, IndexedDB conformance in three browsers, and the cloud suites on the local stack (RLS and sync);
  - for 14-2, the ADR-021 invariants with a financed asset, a correction, a payment, an early settlement and a write-off, plus a two-device conflict test.
- **Every PR:** the required CI checks (`verify` and `e2e-web`). They are never bypassed.
- **Once, at the end of Batches 14 and 15 together:**
  - the full web suite in three browsers, the full Maestro suite and the cloud suites;
  - one screenshot set for the new dashboards (English and Arabic, light and dark, phone and desktop);
  - one hands-on checklist for you.
  The combined run saves one full run, about 6 h of machine time. The cost is that a regression from an early PR is found later; the stop rule below still applies the moment one is seen. If you prefer, Batch 14 gets its own run before Batch 15 merges.
- **Always kept:**
  - real offline tests;
  - ADR-047 binding and the four moves on every new record screen or action: S24, S27 and the financed-asset forms;
  - sync tests;
  - and every skipped, failed or flaky test named in the report.
- **Stop rule:** any financial integrity, data loss, account isolation or sync defect stops the work and goes to you.

## 7. Release 1 and Batch 16 (outside the code)

- **Release 1** runs as its own stream and does not wait for R2:
  - EP-025 PR B: your screen-reader passes and the Xiaomi run (the reminder to benchmark on that phone stands);
  - EP-110: the legal review, the cloud project, the Google Play account and listing, web hosting;
  - EP-023 just before the cloud project; EP-086 on a Mac; then EP-026.
  No R2 PR blocks them.
- **Batch 16** needs these before any plan:
  1. the ADR-008 legal review, whose scope already includes any AI provider;
  2. a choice between on-device processing, for example Android's on-device text recognition (a Google library, but nothing leaves the phone), and a server provider (paid, and needs a data processing agreement);
  3. ADR-034 accepted;
  4. for EP-067, a Google Cloud project with an OAuth client and a sign-in dependency, plus a superseding ADR.
  One shared design is possible: a "draft" pipeline that turns text, speech or a receipt photo into an S04 or S18 draft the user confirms (ADR-034, never posting by itself). It is written when items 1 to 3 are settled.

## 8. Estimate

The estimate is based on the repository's history:
- Batch 13: 4 PRs and a verification, 2026-12-20 to 2026-12-23;
- Batch 12: 2 PRs and a verification, 2026-12-16 to 2026-12-21;
- each feature PR took about one working day with its targeted tests, and each full verification half a day to a day of machine time.

| | Sequential (one plan, PR pair and full run per item, as before) | Accelerated (this plan) |
|---|---|---|
| Plans and approval rounds | 10 plans, about 10 approval rounds before code | 1 plan, 1 approval round, short check-ins only where open |
| Feature PRs | about 16 (core and screens per item) | 8 |
| Full verification runs | 3 to 4 | 1 (or 2) |
| Working time | about 16 to 20 working days | about 9 to 12 working days |
| Tokens | baseline | roughly 30 to 40% less, mostly from planning, verification and reports done once |

The largest unknown is the time PRs wait for your review. The estimate assumes merges are approved within a day of each PR becoming ready.

## 9. Decisions for approval (one request)

1. **Grouping and order** as in sections 3 and 4: Batch 14 in streams A and B, Batch 15 in stream C after 14-2, EP-074 after the shared components, 8 PRs and one verification PR.
2. **Shared layer:** `financialPosition`, dashboard framework v2 and the history helper, with S02, S06, S21, S23 and S34 keeping their figures exactly; they move onto the shared layer only where tests prove the figures are the same.
3. **Net worth (S27):**
   - per currency, never converted, with an optional combined estimate using ADR-038 rates, labelled as S06's is;
   - assets at your share, gold and investment wallets at their latest dated price or rate, money owed to you as an asset and money you owe as a liability;
   - missing values counted apart, never zero;
   - as of a date, with a 12-month trend of month-end points.
4. **EP-117:**
   - the asset's known cost is the full price, the down payment plus the financed principal;
   - financing charges are expenses (ADR-021) and are not part of the cost;
   - the cash part is an `ASSET_BUY`, and the rest is a debt with the EP-038 schedule and correction rules.
   This is written as a short ADR (ADR-054) with PR 14-2, proposed until you accept it.
5. **EP-060 performance:**
   - per holding and per investment wallet: cost, value, realized and unrealized gain, by month;
   - simple gain over cost only, with no time-weighted or money-weighted return.
6. **EP-061:**
   - S25 compares events (budget against actual, net of refunds), with spending by participant from EP-040's shares and event history.
   - F-10.04 and F-10.05 move from Proposed to Accepted with it, which raises the catalog version.
7. **EP-062:** S26 shows price trends per product, per unit and per currency, never converted (ADR-053), and lowest prices by merchant.
8. **EP-103:**
   - start of week, budget warning, balance-excluded entries and Hijri dates sync;
   - language, theme and the app lock stay on each device;
   - base currency stays on each profile as today.
   On a clash the newer change wins with no review, as Batch 8 D5 did for Home preferences. Older apps keep their own settings.
9. **EP-087:** approve `expo-contacts` at the Expo SDK 58 version, pinned. Android only; web unchanged.
10. **EP-074:** a one-page gap audit first, and you choose its scope.
11. **EP-101:** keep the documented limitation, and check it again on the Xiaomi.
12. **EP-118:** add it to the backlog (P2, R2) and fix it in 15-3: the test, or the app if the app is the cause, stopping for you first if it is the app.
13. **Testing:** one integrated full run for Batches 14 and 15, or one per batch.
14. **Batch 16:** no implementation. EP-067 stays on hold.
15. **Documents:** this plan is the single R2 plan. Catalog counts only, no PDF and no review page. One DECISIONS entry per batch.

No PR merges without your explicit approval.

## 10. Approval and clarifications (owner, 2026-12-23)

D1 to D15 approved, with these clarifications, which bind the implementation:
- D13: one combined full web, Android and cloud run for Batches 14 and 15; one screenshot set, verification report and hands-on checklist.
- D3: historical net worth uses the balances, valuations, prices and rates that applied at each date; today's prices are never used for a past date unless the figure is labelled an estimate. Missing values are shown as incomplete, never zero. Wallets, investments, assets, receivables and liabilities are each counted once.
- D4: ADR-054 approved. Acquisition cost is the down payment plus the financed principal; financing charges stay separate expenses (ADR-021). Asset, debt, wallet and installment links stay exact; acquisition cost, principal repayments and charges are never counted twice.
- D5: simple gain over cost, never presented as an annualized return; realized and unrealized gains kept apart.
- D6 and D7: the events scope and the catalog version change approved. Prices compare only by product, compatible unit and currency; no conversion, no incompatible quantities.
- D8: the latest valid change wins, deterministically; account isolation, offline sync, and no stale update overwriting a newer setting.
- D9: `expo-contacts` approved. Permission only when the user starts an import; only the chosen contacts and the fields needed; denial, cancel and duplicates handled; the contact list is never uploaded.
- D10: the gap audit first. Minor, non-breaking inconsistencies may be fixed without asking; major visual, navigation or architectural changes are presented together. Design questions never block other work.
- D11: EP-101 kept as a documented limitation.
- D12: EP-118 registered in the backlog only; no implementation authorized.
- D14 and D15 as proposed.

Execution: independent streams in parallel, ready PRs presented together, no stop for routine decisions covered by accepted ADRs and this approval; open questions gathered into one request; no merge without the owner's explicit approval; a critical defect stops its stream, and other work continues only once it is confirmed unaffected.
