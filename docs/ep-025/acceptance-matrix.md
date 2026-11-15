# EP-025 acceptance matrix

Acceptance scenarios AT-01 to AT-10 (blueprint §25) and OFFLINE-CHAOS-1 (DECISIONS.md, 2026-11-03),
against the platforms R1 supports for EP-025 (D1): Chromium, Firefox and WebKit (Playwright, ADR-010),
and Android (emulator `ep-spike`, release build, Maestro). Every test file named in a row carries the
row's id, checked by `node scripts/at-matrix-check.mjs`.

**Not covered here (D1):** iOS, VoiceOver and real Safari are EP-086, a gate before any iOS release.
Playwright WebKit on Linux is not Safari. Android results come from the emulator; the real phone run
(D9) follows PR A.

Results: RESULTS_PENDING.

| Scenario | Web test (Chromium, Firefox, WebKit) | Android test | Other evidence | Result |
|---|---|---|---|---|
| AT-01 offline expense | `apps/web/test/transactions.spec.ts` | `apps/mobile/e2e/transactions-at01.yaml` | `packages/domain/test/ledger.test.ts` | |
| AT-02 offline transfer | `apps/web/test/transactions.spec.ts` | `apps/mobile/e2e/transactions-at02.yaml` | `packages/domain/test/ledger.test.ts` | |
| AT-03 concurrent edit | `apps/web/test/sync.spec.ts` (two web profiles; Chromium and Firefox, see note 1) | `apps/mobile/e2e/conflict-review.yaml` (host plays the second device) | `scripts/e2e-cross-platform.mjs` (web and Android, D3) | |
| AT-04 opt-in sync | `apps/web/test/sync.spec.ts` (note 1) | `apps/mobile/e2e/cloud-sync.yaml` | `scripts/e2e-cross-platform.mjs` (web and Android, D3) | |
| AT-05 category budget | `apps/web/test/budgets.spec.ts` | `apps/mobile/e2e/budgets-at05.yaml` | `packages/domain/test/budgets.test.ts` | |
| AT-06 balance exclusion | `apps/web/test/transactions.spec.ts` | `apps/mobile/e2e/transactions-at06.yaml` | | |
| AT-07 currency exchange | `apps/web/test/settings.spec.ts` | `apps/mobile/e2e/settings.yaml` | `packages/domain/test/fx.test.ts` | |
| AT-08 debt partial settlement | R2 (EP-016, D2): no debt screens in R1 | R2 (EP-016, D2) | `packages/domain/test/movements.test.ts` (ledger effect only) | |
| AT-09 language switch | `apps/web/test/settings.spec.ts`, `apps/web/test/shell.spec.ts` | `apps/mobile/e2e/settings.yaml`, `apps/mobile/e2e/onboarding-arabic.yaml` | `packages/application/test/onboarding.test.ts` | |
| AT-10 cloud disabled | `apps/web/test/onboarding.spec.ts`, `apps/web/test/sync.spec.ts` | `apps/mobile/e2e/cloud-disabled-at10.yaml` with `scripts/check-at10-android.mjs` (note 2) | | |
| OFFLINE-CHAOS-1 | `apps/web/test/transactions.spec.ts` (offline part) | `apps/mobile/e2e/transactions-chaos.yaml` (offline part) | `packages/sync/test/sync.supabase.test.ts` (sync part) | |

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
