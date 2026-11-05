# EP-036 verification

Date: 2026-11-06. Code under test: this branch, on `b0602b1`. After the last code change only Maestro flows and documents changed. iOS was not tested, because no Mac is available.

| Check | Command | Result |
|---|---|---|
| Format | `pnpm format:check` | Passed |
| Typecheck, lint, unit and component tests | `pnpm exec turbo run typecheck lint test --continue --force` | Passed: 33 of 33 tasks, none cached |
| Browser storage conformance | `pnpm --filter @expense-planner/data-access test:browsers` | Passed: 3 of 3 (Chromium, Firefox, WebKit) |
| Web build | `pnpm --filter @expense-planner/web build` | Passed |
| Web E2E, 3 browsers, final run | `pnpm --filter @expense-planner/web test:e2e` | 275 passed, 10 skipped, 0 failed. Two earlier runs each had 1 failure, see below |
| Firefox alone, 3 runs each | `playwright test --project=firefox` | This branch: 94 passed, 1 skipped, every run. `main`: 92 passed, 1 skipped, every run |
| Android upgrade from migration 7 to 8 | See below | Passed |
| Android Maestro, 5 flows | `maestro test apps/mobile/e2e/<flow>.yaml` | All passed on the emulator |
| New code on Hermes and the encrypted database | Temporary probe, see below | Passed |

Unit and component tests in that run: 553 passed. Domain 199, application 111, ui 86, mobile 77, contracts 43, config 19, data-access 12, spike 6.

**The 10 skips** are existing engine-specific ones: 9 on WebKit (reload, multi-tab, keyboard and visual baseline tests, because Playwright WebKit here loses storage between page loads or tabs through form controls only) and 1 on Firefox (visual baselines are kept for Chromium only).

## Intermittent Firefox failures, cause not established

Three runs of the full 3-browser suite gave these results. Neither failing test was changed by EP-036.

| Run | Result | Failing test |
|---|---|---|
| 1 | 274 passed, 1 failed | `layout.spec.ts`, keyboard focus on More and S04: focus was on the page root while `main` was still empty |
| 2 | 274 passed, 1 failed | `statistics.spec.ts`: S05 did not appear within 5 seconds of Save |
| 3 | 275 passed, 0 failed | None |

Alone, the statistics test passed 15 of 15. The keyboard test failed 1 of 50 alone on this branch and passed 30 of 30 on `main`, which is too few failures to tell the two apart. The Firefox suite on its own passed all 6 runs above. The evidence points to timing under the load of three browsers in parallel, and shows no regression, but it does not prove the cause. The full 3-browser suite was not run on `main` for comparison in this session.

## Android upgrade with existing data

Both builds were made for this test. The `main` build has no `record_revisions` in its bundle, and the EP-036 build has it.

1. Installed the `main` build, at migration 7, on a clean emulator.
2. Ran `transactions-chaos.yaml` on it, ending at SAR 890.00.
3. Installed the EP-036 build over it, keeping the data, with `adb install -r`.
4. Ran `apps/mobile/e2e/upgrade/verify-metadata-after-chaos.yaml`: no onboarding; SAR 890.00 on S06 and S07; old reversal rows still in history; a note edit on the SAR 30.00 expense shows "Edited" and the note; SAR 890.00 after a restart.

The first two attempts stopped on mistakes in the new flow, not the app: it scrolled the wrong way through history, and it pressed Enter in the multiline note field, which leaves the keyboard open. Both flows now close the keyboard with `hideKeyboard`.

## Maestro flows

On the EP-036 build, each after clearing the app: `transactions-metadata` (new), `transactions-chaos`, `transactions-at01`, `transactions-at02` and `budgets-at05`. Other flows were not rerun, as no native code or shared navigation changed.

![S07 after note and category edits: no reversal rows](android-metadata-wallet.png)

## Hermes and the encrypted database

`hermesc` cannot run code on Linux, so a temporary uncommitted probe ran in the release build on the emulator during `transactions-metadata`. It was then removed, and the rebuilt bundle was checked to have no trace of it. After the restart in the flow it logged:

- `uuidV5` of `www.example.com` in the DNS namespace: `2ed6657d-e927-568b-95e1-2665a8aea6a2`, the expected value.
- Linking twice gave the same id at version 0, and the link was listed once.
- Unlinking removed it, and unlinking again changed nothing.
- The transaction had 2 revisions, its note and its category change, and the note was intact.

## What was verified, and how

| Requirement | Evidence |
|---|---|
| A category, note or priority change adds no ledger entries | `packages/domain/test/annotate.test.ts`, `packages/application/test/metadataEdits.test.ts`, web E2E on 3 browsers, `transactions-metadata` on Android |
| A save with no changes does nothing | The same application tests, web E2E and Maestro flow |
| A ledger field change still reverses and replaces | The same tests and flows |
| OFFLINE-CHAOS-1 still passes | `transactions-chaos` on Android and the web E2E scenario |
| Links are idempotent across retries | `packages/domain/test/recordLinks.test.ts`, conformance on SQLite and 3 browsers, the probe above |
| Existing data survives migration 8 | SQLite migration tests, conformance, and the Android upgrade above |

## Limits

- **No screen creates a link yet.** Links are proved by tests and the probe, not by use in the app.
- **Defect found, not fixed, outside this item:** on Android, with the keyboard open on S04, the form cannot scroll far enough to show the note field, so the text being typed is hidden behind the keyboard, and Save cannot be reached until the keyboard closes. EP-036 did not change this screen.
- An emulator is not a physical device. Playwright WebKit is not Safari. iOS has not been run.
