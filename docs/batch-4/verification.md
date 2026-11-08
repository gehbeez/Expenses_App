# Batch 4 verification (EP-030, EP-024, EP-031)

Date: 2026-11-08. Branch `batch-4-settings`. iOS not tested (no Mac). Android results are from the emulator `ep-spike`.

## Commands and results

| Command | Result |
|---|---|
| `pnpm turbo run typecheck lint test` | 33 of 33 tasks passed; Prettier clean. Unit tests: domain 310, application 236, contracts 46, data-access 17 (47 conformance cases on SQLite), mobile Jest 113 |
| `pnpm test:e2e` in apps/web (Chromium, Firefox, WebKit) | 433 passed, 19 skipped, 4 failed (11.2 min). The 4 failures came from this batch: the S04 exclusion hint now ends with a Settings link (3 browsers), and the More baseline lost the language card (Chromium). Both were updated and rerun: 4 passed, 2 skipped |
| `npx playwright test test/settings.spec.ts` (new) | 8 passed in Chromium |
| `npx playwright test test/pwa.spec.ts --project=chromium --repeat-each=4` (new) | 16 passed |
| `pnpm test:browsers` in packages/data-access | 3 passed (IndexedDB conformance, 47 cases each, migration 12) |
| Maestro on a release build | 14 of 14 passed: `settings` (new: rate, S06 estimate, AT-07, AT-09, Reset data), `wallets`, `dashboard`, and the 11 Arabic flows that now switch language from S16 (`onboarding-arabic`, `recurring-ar`, `category-tree-ar`, `category-search-ar`, `refunds-ar`, `transaction-date-audit-ar`, `s04-arabic`, `wallets-credit-ar`, `budget-breakdown-ar`, `category-move-ar`, `indicators-ar`). Other English flows were skipped: no native code or shared navigation changed |

## What was not tested, and why
- **PWA in Firefox and WebKit:** Playwright routes a service worker's own requests only in Chromium, so offline opening, updates and install run in Chromium only. The manifest test runs in all three. Real Safari, iOS "Add to Home Screen" and a real Chromium install prompt need a hand check.
- **Theme after a reload in WebKit:** WebKit here drops storage on a full page load (EP-010), so that one check is skipped there.
- **Reset data on Android with an Arabic layout:** the flow resets from English. Resetting from Arabic restarts into English (ADR-013); covered by reading the code, not by a flow.
- **The EP-037 benchmark** was not rerun: report settings add three small key reads per load, and no query changed.

## Screenshots
`android-settings.png`, `android-ar-settings.png` (S16, English and Arabic) and `android-estimate.png` (S06 estimate) come from the Maestro flow. The web More baseline (`apps/web/test/layout.spec.ts-snapshots/More-400-chromium-linux.png`) changed only by losing the language card, which moved to S16.
