# EP-035 verification

Date: 2026-11-05. Code under test: this branch, rebased on `649b58c`. A later amend changed only `backlog.csv`, and the final rebase onto `2b0796b` brought in documentation only, so the tested code is the same as the merged code. CI reran format, lint, typecheck and unit tests on the final commit. iOS was not tested, because no Mac is available.

| Check | Command | Result |
|---|---|---|
| Format | `pnpm format:check` | Passed |
| Typecheck, lint, unit and component tests | `pnpm exec turbo run typecheck lint test --force --continue` | Passed: 33 of 33 tasks, none cached; 441 tests |
| Browser storage conformance | `pnpm --filter @expense-planner/data-access test:browsers` | Passed: 3 of 3 (Chromium, Firefox, WebKit) |
| Web build | `pnpm --filter @expense-planner/web build` | Passed |
| Web E2E, 3 browsers | `pnpm --filter @expense-planner/web test:e2e` | 239 passed, 7 skipped, 0 failed |
| Android upgrade from migration 6 to 7 | See below | Passed |
| Android Maestro, 11 flows | `maestro test apps/mobile/e2e/<flow>.yaml` | All passed on the emulator; one needed a rerun, see below |

**The 7 skips** are all on WebKit: reload and multi-tab tests, because Playwright WebKit here loses storage between page loads. The same tests ran on Chromium and Firefox.

## Android upgrade with existing data

Both builds were made for this test. The `main` build has no capital-movement code in its bundle, and the EP-035 build has it, checked by searching each bundle for `HOLDING_BUY`.

1. Installed the `main` build, at migration 6.
2. Ran `transactions-chaos.yaml` on it, which leaves an opening balance, 5 expenses, 2 edits and 1 delete, ending at SAR 890.00.
3. Installed the EP-035 build over it, keeping the data, with `adb install -r`.
4. Ran `apps/mobile/e2e/upgrade/verify-after-chaos.yaml`: no onboarding; SAR 890.00 on S06 and S07; reversal rows still in history; a new 10.00 expense saved; SAR 880.00 after a restart.

![S06 after the upgrade and one new expense](android-upgrade-after.png)

## Maestro flows

`budgets-at05`, `categories-templates`, `dashboard`, `history`, `onboarding-arabic`, `onboarding-offline`, `statistics`, `transactions-at01`, `transactions-at02`, `transactions-chaos` and `wallets`.

`wallets` first failed after 11 seconds with `device 'emulator-5554' not found`, because the emulator process had exited. Its log ended in graphics errors. It passed after restarting the emulator with the same build, so this was not an app failure by the evidence available. The cause of the emulator's exit was not established.

## What was verified, and how

| Requirement | Evidence |
|---|---|
| Migration safety and historical data | SQLite migration tests, browser conformance, and the Android upgrade above |
| Posting and reversals | Domain tests in `packages/domain/test/movements.test.ts`: revise, void, moving wallets |
| Ledger integrity | The same tests, including generated sequences that compare the balance with the record model |
| Wallet reconciliation | `packages/application/test/movements.test.ts`: wallet, S06 totals and S02 closing move by the amount |
| No double counting | The same file: S02, S03, S08 and S10 stay the same through record, revise, void and retry |
| Retry | Domain and application tests: the same key replays, and different content is rejected |
| Browser compatibility | Conformance and web E2E on Chromium, Firefox and WebKit |

## Limits

- **No screen creates a movement yet.** On web, E2E writes a movement's entry directly, as a module will, to check the S07 label and balance.
- **On Android, no movement was written on the device,** because no screen can create one. The upgrade proves migration 7 runs with data and that the app keeps working. Posting movements is proved by unit tests on SQLite without encryption, so a movement written to the encrypted database on a device is unverified until a module exists.
- The database is encrypted, so the upgrade check reads results through the app rather than inspecting tables.
- An emulator is not a physical device. Playwright WebKit is not Safari. iOS has not been run.
