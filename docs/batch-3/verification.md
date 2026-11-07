# Batch 3 verification (EP-049 to EP-052)

Date: 2026-11-08. Branch `batch-3-dashboard`. iOS not tested (no Mac). Android figures are emulator-only.

## Commands and results

| Command | Result |
|---|---|
| `pnpm turbo run typecheck lint test` | 33 of 33 tasks passed: contracts 46, config 19, ui 102, domain 299, data-access 16, application 217, mobile 106 (Jest), spike 6; Prettier clean |
| `pnpm test:e2e` in apps/web (Chromium, Firefox, WebKit) | 408 passed, 12 skipped, 0 failed (12.7 min) |
| `npx playwright test test/indicators.spec.ts` (new) | 15 passed in 3 browsers |
| `pnpm test:browsers` in packages/data-access | 3 passed (IndexedDB conformance, 46 cases each) |
| `pnpm --filter @expense-planner/data-access bench:browsers` | 6 passed; balances matched the ledger in all 6 runs |
| Android benchmark, `maestro test -e ENTRIES=… apps/mobile/e2e/benchmark/run.yaml` | 10,000 and 50,000 entries, both passed, balances matched the ledger (emulator `ep-spike`, emulator-only) |
| Maestro flows on a release build | 7 of 7 passed: dashboard, statistics, budgets-at05, wallets, history, indicators (new), indicators-ar (new). The release bundle has no benchmark code (`grep -ac EP037` prints 0). Other flows were skipped: no native code or shared navigation changed |

## Benchmark against EP-037

The S02 figure now includes the widgets: wallet holdings, savings and the current month's budgets, read once with the period. Every target is still met.

The tables are in [docs/ep-037/results.md](../ep-037/results.md), "Batch 3 rerun". At 50,000 entries on Android: S02 157 ms, S08 21 ms, S10 73 ms, S10 this year 905 ms, Save expense 84 ms. S08 got faster because it now reads one month through the shared loader instead of every refund.

## Screenshots

`web-S02-before-*` (main, `0d12323`) and `web-S02-after-*` (this branch), Chromium at 400 px, with one wallet, an 85 SAR expense and 300 SAR of income. The existing sections are unchanged; Balances and Savings follow them. `android-indicators.png` and `android-ar-indicators.png` come from the Maestro flows.

## EP-053 evaluation (dashboard preferences)

The approval says EP-053 joins R1 only if it is low risk, does not delay sync and passes its tests. **Recommendation: do not build it in R1; leave it in R2, after EP-021.**

- **Little to arrange yet.** S02 has seven widgets, and all but the tiles hide themselves without data. Choosing the order or hiding some saves little until the R2 modules add more.
- **Sync is the hard part.** Its done-when requires that two devices cannot create duplicate records. That needs a deterministic id per profile, dashboard and form factor, and a merge rule for two devices that reorder at once. Both belong in EP-021's design; built now, they would be designed twice or migrated later.
- **A new stored record.** Preferences need a table or store (a migration on both adapters) or a settings entry with a versioned shape. Either way, the cloud schema (EP-019) must carry it.
- **What exists already.** `dashboardWidgets(dashboardId, preferences)` takes stored preferences, ignores unknown ids without dropping them, and leaves hidden widgets out, with tests. EP-053 only needs storage, a screen and sync.
