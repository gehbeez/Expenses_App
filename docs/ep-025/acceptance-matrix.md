# EP-025 acceptance matrix

Acceptance scenarios AT-01 to AT-10 (blueprint §25) and OFFLINE-CHAOS-1 (DECISIONS.md, 2026-11-03),
against the platforms R1 supports for EP-025 (D1): Chromium, Firefox and WebKit (Playwright, ADR-010),
and Android (emulator `ep-spike`, release build, Maestro). Every test file named in a row carries the
row's id, checked by `node scripts/at-matrix-check.mjs`.

**Not covered here (D1):** iOS, VoiceOver and real Safari are EP-086, a gate before any iOS release.
Playwright WebKit on Linux is not Safari. Android results come from the emulator; the real phone run
(D9) follows PR A.

Results from branch `ep-025-quality-a` on 2026-11-15, with the app code of the commit that adds these
results (later commits change docs only):

- Web: `pnpm --filter @expense-planner/web build`, then the full suite three times in a row: 492
  passed, 48 skipped, 0 failed each time (12.5, 12.3 and 12.2 min). The skips are engine-specific
  (WebKit page loads and Tab, Chromium-only baselines) and the cloud tests, which need the stack.
- Web against the local stack: `build:local-cloud`, `CLOUD_E2E=1`, `sync.spec.ts`: 25 passed, 8
  skipped (WebKit). The first run had 2 failures (AT-03 in Chromium and Firefox), fixed in the test
  (DECISIONS.md, EP-025 PR A notes); one more failure in the first 6 repeats after the fix, not
  captured; then 20 of 20 passed.
- Android: release build, all 44 Maestro flows passed (two needed a fix or rerun, see note 3).
- Cross-platform: `scripts/e2e-cross-platform.mjs` passed (server: one posted expense of 3.00, 6
  entries, balance 22.00).

| Scenario | Web test (Chromium, Firefox, WebKit) | Android test | Other evidence | Result |
|---|---|---|---|---|
| AT-01 offline expense | `apps/web/test/transactions.spec.ts` | `apps/mobile/e2e/transactions-at01.yaml` | `packages/domain/test/ledger.test.ts` | Pass on all four |
| AT-02 offline transfer | `apps/web/test/transactions.spec.ts` | `apps/mobile/e2e/transactions-at02.yaml` | `packages/domain/test/ledger.test.ts` | Pass on all four |
| AT-03 concurrent edit | `apps/web/test/sync.spec.ts` (two web profiles; Chromium and Firefox, see note 1) | `apps/mobile/e2e/conflict-review.yaml` (host plays the second device) | `scripts/e2e-cross-platform.mjs` (web and Android, D3) | Pass: Chromium, Firefox, Android, and web with Android. WebKit not run (note 1) |
| AT-04 opt-in sync | `apps/web/test/sync.spec.ts` (note 1) | `apps/mobile/e2e/cloud-sync.yaml` | `scripts/e2e-cross-platform.mjs` (web and Android, D3) | Pass: Chromium, Firefox, Android, and web with Android. WebKit not run (note 1) |
| AT-05 category budget | `apps/web/test/budgets.spec.ts` | `apps/mobile/e2e/budgets-at05.yaml` | `packages/domain/test/budgets.test.ts` | Pass on all four |
| AT-06 balance exclusion | `apps/web/test/transactions.spec.ts` | `apps/mobile/e2e/transactions-at06.yaml` | | Pass on all four |
| AT-07 currency exchange | `apps/web/test/settings.spec.ts` | `apps/mobile/e2e/settings.yaml` | `packages/domain/test/fx.test.ts` | Pass on all four |
| AT-08 debt partial settlement | `apps/web/test/debts.spec.ts` (EP-016, R2) | `apps/mobile/e2e/debts-at08.yaml` (EP-016, R2) | `packages/domain/test/debts.test.ts`, `packages/application/test/debts.test.ts`, `packages/domain/test/movements.test.ts` | Pass: Chromium, Firefox, WebKit and Android (EP-016, open PR, 2026-11-15) |
| AT-09 language switch | `apps/web/test/settings.spec.ts`, `apps/web/test/shell.spec.ts` | `apps/mobile/e2e/settings.yaml`, `apps/mobile/e2e/onboarding-arabic.yaml` | `packages/application/test/onboarding.test.ts` | Pass on all four |
| AT-10 cloud disabled | `apps/web/test/onboarding.spec.ts`, `apps/web/test/sync.spec.ts` | `apps/mobile/e2e/cloud-disabled-at10.yaml` with `scripts/check-at10-android.mjs` (note 2) | | Pass on all four (Android: 0 gateway requests; sign-in control: 63) |
| OFFLINE-CHAOS-1 | `apps/web/test/transactions.spec.ts` (offline part) | `apps/mobile/e2e/transactions-chaos.yaml` (offline part) | `packages/sync/test/sync.supabase.test.ts` (sync part) | Offline part: pass on all four. Sync part: pass (local stack) |

## Notes

1. The tests against the local Supabase stack run with `CLOUD_E2E=1` on a `build:local-cloud` build.
   Playwright WebKit here cannot reach a server on the host's loopback, so they skip on WebKit; the
   cross-platform run uses Chromium.
2. AT-10 on Android: the plan proposed the emulator's `-tcpdump` capture (D4). It was tried and dropped:
   the capture stopped writing during the run (last packet at 10:15:08, the flow ended later) and never
   showed the app's traffic, even for a sign-in. The check now reads the local stack's API gateway
   (Kong) access log for the time the flow ran, on a build with cloud configuration. Every request to
   the stack passes the gateway. A sign-in right after the flow is the positive control: it shows in
   the same log.
3. `layout-long-amounts.yaml` still switched language on More, which moved to S16 in Batch 4 (PR #44);
   the flow was updated. The emulator crashed (graphics errors) during `statistics.yaml`; it and the
   12 flows after it were rerun after a restart, all passing on the first attempt.
