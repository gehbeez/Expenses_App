# EP-034 verification

Date: 2026-11-05, on `ep-034-forward-compatibility`. The final changes affect tests only; no application code changed after the earlier PR #18 CI pass.

## Causes of the unstable tests

| Test | Cause | Fix | Evidence after the fix |
|---|---|---|---|
| Web, "records a fee and a transfer between currencies" (WebKit) | Test bug: the check also matched the form, so the test moved on during the save. It could also pass the 30 s per-test limit under load | Waits for S05; WebKit's per-test limit is 60 s. Each assertion still fails after 5 s | 32 of 32 at 16 workers on 8 CPUs, where 60 of 60 had timed out before the limit change |
| Web, "applies the saved direction" (WebKit) | Test browser: a temporary probe read the stored value back, then saw null, in 9 of 60 runs. The app's preload script is correct | WebKit reads a stubbed value; Chromium and Firefox still use real storage | 300 of 300 across the three browsers |
| Web, "archives, deletes, restores and reorders wallets" | Test bug: the heading check for wallet "A" also matched the form's title | Exact name match | No repeat of this failure in 90 runs |
| Maestro `wallets.yaml` | Scrolling with the keyboard open could stop inside the currency list | Closes the keyboard first | 3 of 3 runs, 48 steps each |

## Remaining flaky test

**Web, "archives, deletes, restores and reorders wallets":** failed 1 of 90 runs, on WebKit, at 8 workers.

- **Cause:** this looks like a real app race, not a test problem. The trace was not captured; the page snapshot and code support it. Reordering raises the version of the wallets it moves. Reopening one shows its cached details while they refresh, and tapping Archive in that moment sends the old version.
- **Effect:** the save is refused with "This wallet changed on another screen or device. Reload". Nothing is overwritten and no balance changes.
- **Origin:** the reorder, cache and version code are not EP-034 changes. This was read from the code and not tested separately on `main`.
- **Not fixed here:** it is outside EP-034. Recommended follow-up: disable or refresh the wallet actions while the details are refreshing, on web and mobile.

## Skipped and unsupported

| Item | Reason | Covered by |
|---|---|---|
| 6 web tests on WebKit: two reload tests, one wallet reload test, one two-tab conflict test, and "asks to update when the database is newer" in English and Arabic | Playwright WebKit here drops storage between loads and tabs | The same tests in Chromium and Firefox; the newer-database refusal in `test:browsers` on WebKit |
| iOS | No Mac available | Nothing; not tested |
| Real Safari | Playwright WebKit is not Safari | Nothing; to be checked by hand (ADR-010) |

## SQLite save cost

EP-034 changed a SQLite save from reading `version` to reading and parsing the stored `data`, then checking it. This table compares the two paths per record, as measured with a temporary test.

| Note length | Before, p50 and p95 | After, p50 and p95 |
|---|---|---|
| Short | 0.207 ms, 0.691 ms | 0.351 ms, 1.180 ms |
| 2,000 characters | 0.270 ms, 1.429 ms | 0.454 ms, 2.349 ms |

These cover 9,000 samples per path on Node 22 `node:sqlite` with an i7-7700HQ, while other tests ran. They are not device figures and leave out the rest of a save. The cost is small against the 500 ms target, and EP-037 measures it on an emulator or device.

## Regression summary

| Area | Evidence | Result |
|---|---|---|
| Financial calculations | Domain ledger and invariant tests, application tests, compatibility fixtures | Pass |
| Wallet balances | `wallets`, `transactions-at01`, `transactions-at02` and `transactions-chaos` on Android; web wallet and transaction specs; storage suites | Pass |
| Category reports | `dashboard`, `budgets-at05`, `statistics`, `categories-templates` on Android; web specs | Pass |
| Transaction history | `history` on Android; web history specs | Pass |
| Incompatible records | FC-01, FC-02, FC-08 and the compatibility suite: unknown types still count in balances, stay out of reports, and show a neutral row | Pass |

The translation fallback only changes a displayed label. No calculation or classification reads it.

**Known limits:**
- A report that leaves out an unknown kind does not yet say so; EP-049 adds that warning before sync.
- A language change blocked by a newer profile is not explained on screen.
- An unknown currency code in an entry is deferred to EP-021.

## Final commands

| Command | Result |
|---|---|
| `pnpm format:check` | Pass |
| `pnpm typecheck` | Pass, 13 of 13 |
| `pnpm lint` | Pass, 13 of 13 |
| `pnpm test` | Pass, 9 of 9 tasks |
| `pnpm --filter @expense-planner/data-access test:browsers` | Pass, 3 of 3 |
| `pnpm --filter @expense-planner/web test:e2e` equivalent (`playwright test`) | Pass, 228 passed, 0 failed, 6 skipped |
| Maestro on a release build, emulator `ep-spike` | Pass, all 11 flows; `wallets` run 3 times |
