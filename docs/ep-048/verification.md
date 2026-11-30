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
