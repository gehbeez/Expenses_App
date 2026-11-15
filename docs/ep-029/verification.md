# EP-029 verification (Batch 6 PR B, 2026-11-15)

Plan: docs/architecture/batch-6-plan.md (approved 2026-11-15, D11 to D14). Branch `ep-029-app-lock`.
All results below are from this branch, in this session.

## Commands and results

| Command | Result |
|---|---|
| `pnpm typecheck` | 14 of 14 tasks pass |
| `pnpm lint` | 14 of 14 tasks pass |
| `pnpm test` | 10 of 10 tasks pass: application 316 (11 new in `appLock.test.ts`), mobile 132 (5 new in `appLock.test.tsx`), domain 348, ui 104, contracts 46, data-access 21, config 19, sync 6, spike 6 |
| `pnpm format:check` | Clean |
| `test/app-lock.spec.ts` with `settings`, `a11y` and `layout` specs | 98 passed, 7 skipped (Chromium, Firefox, WebKit) |
| `pnpm --filter @expense-planner/web build`, then `pnpm test:e2e` | 525 passed, 49 skipped, 2 failed (17.8 min), both in Firefox: `statistics.spec.ts:29` and `transactions.spec.ts:79` (AT-02). The run crossed midnight; the statistics failure shows a daily average halved (two days counted instead of one). Rerun after midnight: 6 of 6 pass (each test 3 times in Firefox). The cause of the AT-02 failure was not established beyond that |
| CI on PR #58 (`verify`, `e2e-web` in Chromium) | First run: both pass. Second run (status commit): `e2e-web` failed on the two `app-lock.spec.ts:39` tests, where turning the lock on took more than the 5 s wait (PIN hashing on the CI machine). The spec now waits up to 20 s; the result of the next run is in the PR |
| `pnpm run prebuild:android`, `pnpm run android:release` | Build successful (21 min), installed on emulator `ep-spike` |
| Maestro `app-lock.yaml` | Passes |
| Maestro `settings.yaml`, `onboarding-offline.yaml`, `backup-restore.yaml` | 3 of 3 pass (`settings.yaml` scrolls longer, as S16 grew) |
| `node scripts/build-catalog.mjs --pdf` | 184 features |

## What the tests show

- PIN of 4 to 8 digits, entered twice; never stored as typed (salted PBKDF2-SHA256, 600,000 iterations in the app).
- On start nothing of the app mounts before the first unlock: the web test finds no screen and no amount behind the lock; the Android test finds no app text.
- On return, "Immediately" locks when the app goes to the background; 1 minute locks after 60 s away, not after 30 s. The app opens where it was.
- After 5 wrong PINs a 30 s wait starts, doubling to at most 1 hour; the count survives a restart; nothing is erased.
- Turning the lock off and changing the PIN need the current PIN.
- "Forgot your PIN?" leads to Reset data, after the checkbox; the app restarts at S01 with "Restore from a backup", and the lock is gone.
- Android: FLAG_SECURE while the lock is on. Maestro's screenshots of S16 and the lock screen are black (`android-s16-lock-on.png`, `android-locked.png`), which is the expected effect.
- Biometrics (D12): the unlock path is tested with a mocked `expo-local-authentication` in Jest; the emulator has no enrolled fingerprint, so S16 shows "This device has no fingerprint or face unlock set up."

## Not done or not tested

- A real fingerprint unlock on a device: needs an enrolled fingerprint (emulator or the owner's phone).
- The Recents preview checked by eye; FLAG_SECURE is shown by the black screenshots, not by opening Recents.
- Arabic on Android has no Maestro flow of its own; the lock texts are in the Arabic catalog and the web tests run in Arabic.
- iOS, VoiceOver and real Safari (EP-086).
- On Android the "Turn on app lock" label wraps onto two short lines; this is the shared Button's text measuring, not changed here.
