# EP-066 plan: Excel export

- Backlog: EP-066 (P2, R2), F-16.14. Roadmap R1 (2026-11-15) order: EP-067, EP-066, EP-096, EP-097. EP-067 waits for its spike S1 (the owner signs the emulator's Drive app in later), so EP-066 is planned now.
- Acceptance (F-16.14, BACKLOG): the workbook matches the CSV export figure for figure; export stays local.
- Settles OD-30 (library for Excel export).
- Status: proposed, waiting for the owner's approval. No application code is written before it.

## 1. Scope

### What the user can do
- **S16, Data and privacy, CSV and export** (the sub-page that holds "Export CSV" today, Batch 2): a new "Export Excel" button beside "Export CSV". On web the `.xlsx` file downloads; on Android it opens the share sheet, as the CSV export does.
- The file is named `expense-planner-YYYY-MM-DD.xlsx` and opens in Excel, LibreOffice, Google Sheets and Numbers.
- Making it records an export, as the CSV export does, so it resets the web export reminder (EP-005, EP-027).

### What is in the workbook
- **One sheet, "Transactions"** ("المعاملات" in Arabic): exactly the rows of the CSV export (`exportRows`), in the same order, with the same 27 columns. Nothing is added or left out, so "figure for figure" can be tested by comparing the two row by row.
- **Header row** in the profile's language (for example "Date (local)", "Wallet", "Amount"), bold, frozen, with a filter on every column. The CSV keeps its fixed English column names, because import reads them; the workbook is never imported (D4).
- **Arabic profile:** the sheet opens right to left.
- **Cell types (D3):**
  - Amounts (`amount`, `to_amount`, `fee`, `applied_amount`) are number cells, shown with their currency's decimals (2 for SAR, 3 for KWD, 0 for JPY). The number is written from the same decimal text the CSV holds ("12.50"), never computed from a float in our code.
  - An amount with more than 15 significant digits (beyond what a spreadsheet keeps exactly) is written as text, so it is never rounded.
  - `local_date` is a date cell (yyyy-mm-dd). `date_utc`, `rate` and every other column are text, exactly as in the CSV.
- **Values** are the CSV's values. Type, status and yes/no stay the CSV's codes (`expense`, `posted`, `yes`) so the two files match exactly; a translated label column is not added (D5).
- Text cells are inline strings, which a spreadsheet never runs as a formula, so the CSV's leading `'` protection is not needed and not added.

### What never happens
- No import of Excel files.
- No change to the CSV export, its columns or its import.
- No ledger, schema, sync or backup change. Nothing leaves the device.

## 2. Decisions for the owner

- **D1 (OD-30): no new dependency (recommended).** An `.xlsx` file is a zip of a few XML files. A small writer in `packages/application` (about 250 lines: the XML parts, plus a zip with stored, uncompressed entries and a CRC-32) produces it in pure TypeScript, on web and Hermes alike, and is unit tested. Files are larger than compressed ones (roughly the CSV's size plus the XML around each cell, about 3 to 4 times the CSV), which is acceptable for a local export.
  - Alternative A: `fflate` (pure JS, about 8 KB) added to compress the zip, making files about 5 to 10 times smaller. Needs approval.
  - Alternative B: a spreadsheet library. `xlsx` (SheetJS) on npm is stuck at 0.18.5 with known advisories (newer versions are published only outside npm); `exceljs` relies on Node streams and is large for Hermes. Not recommended.
- **D2:** one sheet with the CSV's rows, nothing more. A summary sheet (totals per wallet or per month) is left out: its figures would have no CSV to match, and S10 statistics export stays out (Batch 5, D3).
- **D3:** amounts as number cells with the currency's decimals, text above 15 significant digits; the local date as a date cell; all else text.
- **D4:** headers in the profile's language; the sheet right to left for Arabic.
- **D5:** values keep the CSV's codes (`expense`, `posted`, `yes`), so the files match cell for cell.
- **D6:** an Excel export counts as an export for the web reminder, as the CSV does.
- **D7:** one PR, committed in steps.

## 3. Affected modules and files

- `packages/application`:
  - `xlsx.ts` (new): `encodeXlsx(sheet)` returning the file as bytes; the zip writer and CRC-32; XML escaping (including characters XML 1.0 does not allow, which are dropped).
  - `dataExport.ts`: `exportXlsx(deps, open)` beside `exportCsv`, from the same `exportRows`; the header labels come from the caller's messages.
- `packages/ui`: English and Arabic messages (button, sheet name, 27 header labels).
- `apps/web/src/settings/DataCard.tsx`: the button and a download as `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
- `apps/mobile/src/settings/DataCard.tsx` and `src/services/files.ts`: the button; the bytes go through the existing `saveAndSharePieces`.
- Docs: DECISIONS.md, BACKLOG.md, CHANGELOG.md, the catalog (F-16.14, OD-30 settled), the screen inventories (S16), docs/ep-066/verification.md.
- No migration, no cloud change, no native dependency.

## 4. Risks

1. **A hand-written format.** A mistake gives a file Excel says needs repair. Covered by unit tests of the zip and XML, and by opening every test file in LibreOffice (installed here, run offline) and checking its cells. Real Excel is not installed here: the owner opens one file in Excel or Google Sheets at the hands-on test.
2. **Large profiles.** 50,000 rows make a file of roughly 25 to 35 MB uncompressed. The writer builds the sheet in pieces and Android writes them one by one (EP-094's `saveAndSharePieces`), so the file is never one string. The time for 50,000 rows is measured on the emulator and in Chromium and recorded; if it is too slow or large, `fflate` (D1, A) comes back to the owner.
3. **Floating point in the spreadsheet.** Excel stores numbers as doubles. Up to 15 significant digits a decimal such as 12.50 round-trips exactly; above that the cell is text (D3).

## 5. Tests

- `packages/application` (Vitest):
  - CRC-32 against known values; the zip's entries, offsets and central directory read back by a small reader in the test.
  - XML: escaping of `& < > " '`, dropped control characters, Arabic text, very long notes.
  - Figure for figure: for fixtures covering every row type (opening, adjustment, income, expense, transfer with fee and rate, refund across currencies, movement with debt, voided records, archived and deleted wallets) in SAR, KWD and JPY, the workbook's cells read back equal the CSV export's fields, column by column.
  - Amounts: 15 and 16 significant digits, negative, zero; the number format per currency.
  - Header labels and sheet direction in English and Arabic.
  - The export is recorded (reminder count reset).
- LibreOffice check (local, offline): `soffice --headless --convert-to csv` on the test workbooks; the result equals the CSV export's values.
- Web (Playwright, three browsers): S16 Export Excel downloads a file whose name and size are right, in English and Arabic; axe on the page.
- Android (Maestro): Export Excel opens the share sheet, in English and Arabic. Jest for the button.
- Benchmark: 10,000 and 50,000 rows, time and file size, Chromium and the emulator (labelled emulator-only).

## 6. Commands

- `pnpm -s format:check`
- `pnpm -s turbo run lint typecheck test`
- `soffice --headless --convert-to csv --outdir <scratch> <workbook>.xlsx` on the test workbooks
- Web: in `apps/web`, `pnpm -s build`, then `npx playwright test test/data.spec.ts` (the S16 export spec) in three browsers
- Android: `pnpm run android:release` (JS only), then `e2e/export-import.yaml` and a new Arabic export flow
- Catalog: `node scripts/build-catalog.mjs --pdf` and `--check`
- Proposed: only the affected web specs and Maestro flows run, as the change is limited to S16's export page and a new application module; the full web E2E suite and full Maestro suite run only if the owner asks.

## 7. Not in EP-066

- Importing Excel files.
- Summary or statistics sheets, charts and formulas.
- Excel export of single screens (S03 filtered history, S10).
- Photos in the workbook (never in CSV either, R7).
