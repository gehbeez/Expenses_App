# EP-048 verification: split a transaction across categories (PR A, core)

Plan: docs/architecture/ep-048-plan.md (approved 2026-11-30, D1 to D10). Run on 2026-11-30, branch `ep-048-plan`, PR #78. PR A has no screens; S04, S05 and S03 follow in PR B.

## Commands and results

| Command | Result |
|---|---|
| `packages/domain`: `vitest run test/allocations.test.ts` | 19 passed. Largest remainder is exact, also near the largest safe amount, with ties to the earlier line. A split posts one entry, the same as one category would, and is stored at schema version 3 (a plain record stays at 2). Lines that don't add up, repeat a category, stand alone or sit beside a category are refused. A lines-only edit posts nothing and a retry changes nothing more. Back to one category returns to version 2. A new amount is a ledger edit that carries the new lines. Roll-ups, budgets (nested ones too), statistics and the S03 filter count each line once. A 10.00 refund of a 30/12 split comes back as 7.14 and 2.86 (D3). Report code reads no transaction's `categoryId` directly (plan, risk 1) |
| `packages/contracts`: `vitest run` | 49 passed. A split record parses only with lines that add up and no category. 2 to 200 lines, one per category. The domain's copies of the limits equal the contracts'. The stored-schema snapshot is updated for `transactions` version 3 |
| `packages/application`: `vitest run test/allocations.test.ts` | 11 passed. S04 saves a split and S05 lists the lines. Incomplete, repeated or unbalanced lines give the `split` problem, and what is left to allocate is shown, negative when over. Split on and off keeps the chosen category. A lines-only edit shows Edited and posts nothing. A new amount waits until the lines add up (D8). A copy keeps the lines. S03 shows a split once, with the matching part under a category filter (D9). The budget counts only its lines, and a refund is spread. CSV escapes `;`, `=` and `\`, and a round trip into an empty profile gives the same lines and notes, creating a missing category by path. A `split` cell that doesn't add up, or sits beside a category, is an error row |
| `packages/sync`: `pnpm test:supabase` (local stack) | 35 passed, 1 skipped (19, run only on request). New test 21: a split made before linking uploads with the history. A line edit on the second device is replayed on the server and reaches the first. Different line edits on both devices wait for review, with balances unchanged and server entries equal to the device's |
| `pnpm -s turbo run lint typecheck test --force` | pass, 36 of 36 tasks. Tests: domain 403, application 380, ui 199, mobile (Jest) 168, contracts 49, data-access 23, config 19, sync 9, spike-portable-core 6 |
| `pnpm -s format:check` | pass |
| `node scripts/build-catalog.mjs --pdf`, then `--check` | current: 188 features, all references resolve |

The local stack was restarted (`supabase stop`, `supabase start`) before the sync run. The function's container sees only files that existed when it started, so the new `packages/domain/src/allocations.ts` was missing until then.

## Not tested

- **Screens:** S04 Split, S05 lines and S03 rows, on web and Android, in both languages, with Maestro and screenshots. They come in PR B.
- **An older app at version 2 receiving a split:** not run against a real older build. The read-only path is the general ADR-018 one (a `schemaVersion` above what the app knows), which existing tests cover with other tables and versions.
- **Excel export (EP-066):** not on `main` yet; it gets the `split` column once PR #75 is merged.
- **iOS.**

# PR B: screens (S04, S05, S03 on web and Android)

Run on 2026-11-30, branch `ep-048-screens`, PR #79 (stacked on #78).

## Commands and results

| Command | Result |
|---|---|
| `apps/web`: `pnpm -s build`, then `npx playwright test test/split.spec.ts` | 18 passed (Chromium, Firefox, WebKit), English and Arabic, offline. S04 splits 42 into 30 and 11; what is left (1.00) shows, Save is refused with the split message and focus moves to the first line's amount; "Put the rest here" fills 12.00, and "The whole amount is allocated." shows. axe finds nothing in `main` with the split open. "Make recurring" is hidden on S04 and S05, and S04 says why. S05 lists both lines; S03 shows "Split" and "Categories: 2". A Groceries budget counts 30.00 of the 42.00. An edit of the lines shows Edited; "Don't split" keeps the first line's category. At 320 px in Arabic a three-line split does not scroll sideways |
| `apps/web`: transactions, history, add-layout, refunds, templates, recurring, data, budgets, dashboard and transactions-layout specs | first run: 216 passed, 6 failed. EP-078's refused currency move was below the fold at phone width once S04 grew a Split button (all three browsers, both languages). The refused message now shows in the fixed Cancel and Save bar. Rerun of transactions, add-layout, split and refunds: 120 passed |
| `apps/mobile`: `npx jest test/transactions.test.tsx` | 17 passed. A split on S04 keeps the chosen category as line 1, shows what is left, "Put the rest here" fills line 2, template and recurring are hidden, and the save sends both lines. A refused split is said next to Save in Arabic. S05 lists the lines and hides "Make recurring" |
| `apps/mobile`: `pnpm run android:release`, then Maestro `e2e/split.yaml` and `e2e/split-ar.yaml` | both passed, offline. The split is made through the pickers, "Put the rest here" and the save; S05 lists the lines; S03 shows "Categories: 2"; the Groceries budget shows 30.00. The first run of `split.yaml` failed because "Left to allocate" was below the screen; the flow now scrolls to it. The app was then rebuilt after the S05 line layout fix, and both flows passed again |
| Maestro, existing flows: `transactions-at01`, `s04-arabic`, `s04-keyboard`, `history`, `refunds`, `budgets-at05`, `transactions-metadata` | all 7 passed |
| `pnpm -s turbo run lint typecheck test --force` | pass, 36 of 36 tasks. Tests: domain 403, application 380, ui 199, mobile (Jest) 171, contracts 49, data-access 23, config 19, sync 9, spike-portable-core 6 |
| `pnpm -s format:check` | pass |

## Screenshots

- Web (`SPLIT_SCREENSHOTS=1 pnpm exec playwright test split-shots --project=chromium`): `web-s04-split-*`, `web-s05-split-*` and `web-s03-split-*`, each in English and Arabic, light and dark, phone and desktop.
- Android (Maestro): `android-split-{en,ar}.png`, `android-detail-{en,ar}.png`, `android-history-{en,ar}.png`.
- The S05 lines first showed each amount as large as the record's own; they now sit on one row with their category at body size, on web and Android.

## Not tested (PR B)

- **Font scale 2.0 on Android, and 200% text on web, with a split open:** not run. The lines use the shared field and picker components, which are already checked at large text elsewhere.
- **TalkBack and screen readers:** a manual pass waits for EP-025.
- **Android dark theme screenshots.**
- **iOS.**
