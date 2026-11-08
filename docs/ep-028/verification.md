# EP-028 verification (encrypted backup and restore)

Date: 2026-11-08. Branch `ep-028-backup`. iOS not tested (no Mac). Android results are from the emulator `ep-spike`.

## Key derivation timing (Android emulator, release build)

| Implementation | Iterations | Open a backup | Create a backup |
|---|---|---|---|
| `@noble/hashes` (pure JS on Hermes) | 200,000 | 38.1 s | 35.5 s |
| `react-native-quick-crypto` (native) | 600,000 | 0.26 s | 0.29 s |

Measured with temporary timing logs read from `adb logcat`, removed before the commit. The owner chose native derivation at 600,000 iterations (DECISIONS.md, 2026-11-08). Web uses WebCrypto; its time was not measured separately and stayed within the E2E timeouts.

## Commands and results

| Command | Result |
|---|---|
| `pnpm turbo run typecheck lint test` | 33 of 33 tasks passed. Application 256 tests (13 for backup: key derivation against a known vector and OpenSSL, a file whose key came from another implementation, encryption, wrong passphrase, changed byte or header, foreign file, newer format refused first, exact copy on a fresh install, replacing another profile, restoring over later changes, a failure midway changing nothing), mobile Jest 116, data-access 17 |
| `pnpm test:browsers` in packages/data-access | 3 passed (49 conformance cases each, 1 new for snapshot and replace) |
| `pnpm build && pnpm test:e2e` in apps/web | 458 passed, 19 skipped, 0 failed, in Chromium, Firefox and WebKit, including `backup.spec.ts` (backup, restore over later changes on S16, restore on a fresh start, and a file that is not a backup) |
| `node scripts/build-catalog.mjs --pdf`, then `--check` | Catalog current: 184 features |
| Android prebuild for the new native module, then a release build | Passed; installed on the emulator |
| Maestro on the release build | 5 of 5 passed: `backup-restore` (new: S01 restore of `e2e/files/maestro-backup.epbackup` from the system picker, wrong passphrase first, then S16 create with the share sheet), `export-import`, `settings`, `onboarding-offline`, `onboarding-arabic` |

Mobile Jest failed 4 or 5 tests in two runs under heavy load (an Android build or the full suite running alongside), and passed 116 of 116 on every run alone. `export-import` first failed after the emulator restarted, as the picker had not indexed the pushed CSV; it passed after a media rescan.

Run `adb push apps/mobile/e2e/files/maestro-backup.epbackup /sdcard/Download/` before the `backup-restore` flow. The fixture was made by the application code in Node with OpenSSL's PBKDF2; its passphrase is in the flow.

## Not tested, and why
- A backup made on web restored on Android, or the other way: both use the same file format and the same AES-GCM code, and the key derivation is checked across implementations in the application tests. The Android flow restores a file made outside Android.
- The share sheet's destinations (Drive, Files) are system UI.
- iOS.

## Screenshots
`android-restore-summary.png`, `android-restored-wallets.png` and `android-backup-created.png` come from the Maestro flow.
