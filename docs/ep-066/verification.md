# EP-066 verification: Excel export

Plan: docs/architecture/ep-066-plan.md (approved 2026-11-29, D1 to D7). Run on 2026-11-29, branch `ep-066-plan`, PR #75.

## Commands and results

| Command | Result |
|---|---|
| `pnpm -s format:check` | pass |
| `pnpm -s turbo run lint typecheck test` | pass, 36 of 36 tasks. Tests: domain 384, application 380 (+1 skipped: the LibreOffice file writer below), ui 199, mobile (Jest) 169, contracts 46, data-access 23, config 19, sync 9, spike-portable-core 6 |
| `pnpm -C packages/application exec vitest run test/xlsx.test.ts test/dataExchange.test.ts` | 20 passed |
| `apps/web`: `pnpm -s build`, then `npx playwright test test/data.spec.ts` | 18 passed (Chromium, Firefox, WebKit), including the new English and Arabic Excel checks and axe on the export card |
| `apps/web`: `npx playwright test test/layout.spec.ts` | 30 passed, 3 skipped (as before) |
| `apps/mobile`: `npx jest test/settings.test.tsx` | 12 passed |
| `apps/mobile`: `pnpm run android:release`, then `maestro test` `e2e/export-excel.yaml`, `e2e/export-excel-ar.yaml`, `e2e/export-import.yaml` | all 3 passed (emulator, airplane mode) |
| `node scripts/build-catalog.mjs --pdf`, then `--check` | current: 188 features, all references resolve |

## Figure for figure (acceptance)

- Unit test: for the export fixture (every row type, voided records, a transfer with fee and rate, refunds across currencies, a movement; SAR, KWD and JPY), every cell of the workbook equals the CSV export's field, column by column and row by row. Amounts keep their currency's decimals (0, 2 and 3 seen).
- LibreOffice 26.2 (headless, offline): `EP066_XLSX_OUT=<dir> npx vitest run test/xlsx.test.ts -t LibreOffice` writes the fixture's CSV and workbook; `soffice --headless --convert-to csv` (values as shown, UTF-8) of the workbook compared with the CSV: **15 rows, 405 cells, 0 differences** (amounts compared without thousands separators; the CSV's `'` formula guard removed). The headless conversion ran without an error (headless mode shows no repair prompt, so a repair would not be visible here).
- Not tested here: Microsoft Excel, Google Sheets and Numbers (none installed). The owner opens one file at the hands-on test.
- Not tested: opening a file made on Android in a spreadsheet app. The file stays in the app's cache and goes to the share sheet; Android runs the same writer as the unit tests.

## Size and time

The first version (inline strings) made 50.2 MB at 50,000 rows in Node, about 6 times the CSV. A shared string table, within D1 (no dependency), brought it to the plan's estimate, so `fflate` was not needed.

| Where | Rows | Time | File |
|---|---|---|---|
| Node, writer only (synthetic rows) | 10,000 | 217 ms | 5.1 MB (CSV 1.7 MB) |
| Node, writer only (synthetic rows) | 50,000 | 1,036 ms | 26.1 MB (CSV 8.7 MB) |
| Android emulator, whole export (read, rows, workbook; not saving or sharing), EP-037 benchmark seed | 10,000 entries | p50 1,716 ms, p95 1,734 ms (3 runs) | not logged |
| Android emulator, same | 50,000 entries | p50 8,989 ms, p95 9,206 ms (3 runs) | not logged |

Android figures are emulator-only. The export reads every record first, as the CSV export does; the CSV export's time was not measured, so the share of the 9 s that is the workbook is not known. The button shows as busy meanwhile and nothing else waits on it. Chromium was not measured; Node uses the same engine (V8).

## Screenshots

- docs/ep-066/android-export-en.png, android-export-ar.png: S16 export page with Export Excel.
- docs/ep-066/android-share-sheet-en.png: the share sheet with `expense-planner-2026-11-29.xlsx`.

## Notes

- The EP-067 spike screen (throwaway, never committed) was moved out of the repository to keep lint clean; it is kept outside the repo for spike S1.
- The emulator now has the EP-037 benchmark build installed; a normal build is reinstalled before the next Maestro run.
