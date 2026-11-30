# EP-096 verification: Hijri dates (display only)

Plan: docs/architecture/ep-096-plan.md (approved 2026-11-30, D1 to D7). Run on 2026-11-30, branch `ep-096-plan`, PR #76 (stacked on #75).

## Commands and results

| Command | Result |
|---|---|
| `node scripts/build-hijri-table.mjs --check` | current: 145 years, 1937-03-14 to 2077-11-16 |
| `pnpm -C packages/ui exec vitest run` | 205 passed, including every day from 1937-03-14 to 2077-11-16 (51,383 days) equal to Node's ICU `islamic-umalqura` |
| `pnpm -C packages/application exec vitest run test/settings.test.ts` | 10 passed: off by default, on and off, an unknown value reads as off; with it on, S02 and S03 results are identical |
| `apps/web`: `pnpm -s build`, then `npx playwright test test/hijri.spec.ts` | 9 passed (Chromium, Firefox, WebKit): S16 switch with axe, S03 day heading, S05, the S04 hint, off again; no sideways scroll at 320 px in Arabic |
| `apps/web`: settings, history, transactions, layout, debts, goals, recurring and refunds specs | 211 passed, 4 skipped (as before), 1 failed once: Firefox `settings.spec.ts:78` (ar). It passed on the rerun and 10 more runs (`--repeat-each=5`, en and ar); the first failure's message was not kept, so its cause is not established |
| `apps/mobile`: `npx jest test/settings.test.tsx` | 12 passed (the S16 switch included) |
| `apps/mobile`: `pnpm run android:release`, then Maestro `e2e/hijri.yaml`, `e2e/hijri-ar.yaml` | both passed; `hijri-ar.yaml` also passed at font scale 2.0 |
| `node scripts/build-catalog.mjs --pdf`, then `--check` | current: 188 features, all references resolve |
| `pnpm -s turbo run lint typecheck test` | pass, 36 of 36 tasks. Tests: domain 384, application 382 (+1 skipped), ui 205, mobile (Jest) 169, contracts 46, data-access 23, config 19, sync 9, spike-portable-core 6 |
| `pnpm -s format:check` | pass (the table generator now writes the layout Prettier expects, so `--check` and Prettier agree) |
| Maestro, existing flows for the screens touched: `settings`, `history`, `s04-arabic`, `recurring`, `goals`, `refunds` | all 6 passed |

## What shows the Hijri date (D4)

- With the switch on: S03 day headings, S05 (transaction date), the refund detail, S07 history rows, S15 debt dates, due dates and payments, S20 rule dates, occurrences, Upcoming rows and the calendar's selected day, S28 goal dates, S17 last sync and the review list, S16 last export and backup dates, rate dates, template last use, history filter chips.
- Under record date fields: S04, the refund form, debt and payment forms, goal forms, the S20 rule editor and pause date. On Android S04 and the refund form, the date text itself stays Gregorian and the Hijri date shows once, under it (a first build showed it twice; fixed).
- Stay Gregorian: month labels, period ranges ("1 Nov – 30 Nov" on Home, S10 and Upcoming), chart axes, the calendar grid, filter and period date inputs. Reminder notifications name no date ("due tomorrow"), so they are unchanged.

## Screenshots

docs/ep-096/: `android-settings-{en,ar}.png`, `android-history-{en,ar}.png`, `android-add-{en,ar}.png`, and the Arabic ones at font scale 2.0 (`*-font2.png`).

## Not tested

- iOS (no Mac).
- Web visual baselines: no S16 baseline image exists, so the new row changes none.
