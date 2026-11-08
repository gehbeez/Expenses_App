# EP-027 verification (CSV export and import)

Date: 2026-11-08. Branch `ep-027-export`. iOS not tested (no Mac). Android results are from the emulator `ep-spike`.

## Commands and results

| Command | Result |
|---|---|
| `pnpm turbo run typecheck lint test` | 33 of 33 tasks passed; Prettier clean. Application 245 tests (9 new for export and import, including the D1 round trip in SAR, KWD and JPY), mobile Jest 116 |
| `pnpm test` in packages/data-access | 17 passed (48 conformance cases on SQLite, 1 new for the export status) |
| `pnpm test:browsers` in packages/data-access | 3 passed (48 cases each). A run alongside the full E2E suite timed out in Firefox at 30 s; rerun alone, all 3 passed |
| `npx playwright test test/data.spec.ts` (new) | 15 passed in 3 browsers |
| `pnpm test:e2e` in apps/web, first full run | 419 passed, 19 skipped, 33 failed: with the web "Export a backup" step required, Getting started stayed on S02 and hid its figures. The step was made optional (DECISIONS.md, EP-027 implementation notes) |
| The 5 affected specs after the change, 3 browsers | 95 passed, 1 skipped |
| `pnpm test:e2e`, second full run | 451 passed, 19 skipped, 1 failed: Firefox, `refunds.spec.ts` "a transfer with fee refunds…", where a tap on the transfer row in S03 was lost. It also fails on `main`: run 30 times each with 4 workers, 1 failure on `main` and 2 on this branch; earlier sets were 0 of 20 on `main` and 2 of 20 here. An existing intermittent failure, cause not established |
| Android prebuild for the new native modules, then a release build | Passed; installed on the emulator |
| Maestro on the release build | 5 of 5 passed: `export-import` (new: export with the share sheet, then import from the system picker after `adb push` of `e2e/files/maestro-import.csv`), `settings`, `wallets`, `dashboard`, `onboarding-arabic` |

## Not tested, and why
- The share sheet's destinations (saving to Drive or Files) are system UI; the flow checks that the sheet opens and the export is recorded.
- iOS.

## Screenshots
`android-export.png` and `android-import-preview.png` come from the Maestro flow.
