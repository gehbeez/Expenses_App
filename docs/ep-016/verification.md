# EP-016 verification (Batch 6 PR A, 2026-11-15)

Plan: docs/architecture/batch-6-plan.md (approved 2026-11-15, D1 to D14). Branch `ep-016-debts`.
All results below are from this branch, in this session.

## Commands and results

| Command | Result |
|---|---|
| `pnpm turbo run typecheck lint test` | 36 of 36 tasks pass |
| Unit tests per package | contracts 46, domain 348, application 305, data-access 21 (with 52 SQLite conformance cases), sync 6, ui 104, mobile 127: all pass |
| `pnpm --filter @expense-planner/data-access test:browsers` | IndexedDB conformance passes in Chromium, Firefox and WebKit (52 cases each) |
| `pnpm supabase stop`, `start`, `db reset`, then `test:supabase` in data-access and sync | data-access 23 passed (RLS, new tables included); sync 30 passed (two new: two payments over one debt, and a debt voided while paid) |
| `pnpm --filter @expense-planner/web build`, then `pnpm test:e2e` | 507 passed, 48 skipped, 0 failed (13.8 min). Skips are the usual engine-specific and local-stack tests |
| `test/debts.spec.ts` alone | 15 of 15 (5 tests in Chromium, Firefox and WebKit) |
| `pnpm run android:release`, Maestro `debts-at08.yaml` | Passes (emulator `ep-spike`) |
| Maestro: dashboard, history, wallets, transactions-at01, transactions-metadata, refunds, settings, export-import, backup-restore, indicators | 10 of 10 pass |
| `node scripts/at-matrix-check.mjs` | 11 scenarios, 37 test files tagged |
| `node scripts/build-catalog.mjs --pdf`, `--check` | 184 features, current |

## AT-08

Receivable of 500 SAR with no cash moved, 200 received into Cash: 300.00 still owed, Cash +200,
income 0.00, S02 Debts widget 300.00 owed to me. Web (both languages, three browsers) and Android.
Screenshots: `android-at08-preview.png`, `android-at08-detail.png`, `android-at08-home.png`.

## Not done or not tested

- iOS, VoiceOver and real Safari (EP-086).
- Arabic on Android has no Maestro flow of its own; Arabic is tested on web and in the Android
  unit tests' message catalog.
- `CLOUD_E2E=1` web sync suite and the Maestro cloud flows were not rerun: the debt sync paths are
  covered by the sync `test:supabase` cases above.
- Address-book import (EP-087), schedules and financed purchases (EP-038) are out of scope.
- The owner's hands-on test.
