# Batches 14 and 15 verification (Release 2, D13)

One combined run of the full web, Android and cloud suites for Batches 14 and 15 (Release 2 plan, D13), on `main` 128d1a6, 2026-12-23 and 2026-12-24. `main` holds Batch 14 (PR #130 to PR #134: EP-044, EP-117, EP-054, EP-055, EP-060, EP-061, EP-062) and Batch 15 (PR #135 to PR #137: EP-074 G1 and G2, EP-103, EP-087). Targeted results for each PR are in its PR.

Run on the `batch-15-verification` branch, whose code is `main` 128d1a6 plus the test fixes below (the IndexedDB count and ten Maestro flows) and a new screenshot spec; no app code changed. The branch also carries PR #129 (Release 2 plan, ADR-054, EP-118), as the merged code cites ADR-054.

## Checks
- `pnpm typecheck` and `pnpm lint`: 14 of 14 tasks each. `pnpm format:check`: pass.
- `pnpm test`: 10 of 10 tasks: domain 710, application 622 passed and 3 skipped, ui 216, contracts 64, data-access 36, sync 9, config 19, mobile (Jest) 255, spike core 6.
- `node scripts/build-catalog.mjs --check`: current, 188 features.
- IndexedDB conformance, `pnpm test:browsers` in `packages/data-access`: first run 0 of 3. In Chromium and WebKit every one of the 66 cases passed but the test still expected 65 (Firefox hit its time limit in that run); EP-103 (#136) added the profile settings case and its targeted tests did not include this browser run. The expected count is now 66 (test only); rerun: **3 of 3**.

## Local Supabase stack
The stack was stopped and started from this branch first, so the edge function loaded `main`'s sources; every migration to 20261223000000 (profile settings) is applied.
- `packages/data-access` cloud tests (RLS), `pnpm test:supabase`: **25 of 25**.
- `packages/sync` cloud tests, `pnpm test:supabase`: **57 passed, 1 skipped**. Test 36 (EP-103): two devices converge on profile settings, the newer change wins, nothing goes to review and no entry is posted.

## Web E2E, full suite, three browsers
- Fresh build: `pnpm build` in `apps/web`, exit 0 (no server-side key in `out/`).
- `pnpm test:e2e --reporter=line` in `apps/web`: **1683 passed, 3 failed, 249 skipped** (1.2 h, Chromium, Firefox and WebKit). All three in WebKit, each a time limit while a screen was still drawing; none reached a check of stored data:
  - `batch11.spec.ts:179` (credit wallet, Arabic): waiting for the credit limit field during setup.
  - `record-identity-b2.spec.ts:680` (S08 member budget archive, address move): waiting for the person form's Name during setup.
  - `reminders.spec.ts:165` (pause until a date): the rule status within 5 s.
- The 3 rerun alone (`--last-failed`): **3 passed**. Then each 5 times in WebKit (`--repeat-each=5`, 35 runs, as line 680 covers four moves): **35 passed**.
- Result: three load flakes that pass when run alone. The Firefox S08 member budget flake (EP-118) did not show in this run.

## Android, full Maestro suite
- Release builds (`pnpm run android:release` in `apps/mobile`) on the emulator (`ep-spike`, labelled emulator only). The flows from `app-lock` to `installments-ar` (alphabetical) ran on a build of the local integration branch, whose code equals `main` 128d1a6; that pass stopped at three emulator crashes (exit 139, a host GPU fault). After a cold boot, the rest ran on a build of this branch.
- Every flow in `apps/mobile/e2e/` run on its own, one retry on failure.
- **101 of 101 runnable flows pass; 4 skipped** (none passed only on a retry):
  - Skipped by design: `cloud-signin`, `cloud-sync` and `conflict-review` need two signed-in devices on the local stack; `design-review-2a` needs a gallery build.
  - `restore-repeat` (EP-112, 10 restores, each over a later change) was stopped twice by the runner's 15-minute per-flow limit with every step passing; run alone without the limit it **passed** in 1,185 s.
  - `cloud-disabled-at10` through `node scripts/check-at10-android.mjs`, with the local stack up and nothing else using it: **0 gateway requests** from 21:28:32 to 21:30:13 UTC; the app sent nothing to the stack without sign-in (AT-10).
  - `contacts-import` (EP-087) with a contact seeded through `adb` (the commands are in the flow's header): passed.
- Test fixes (test only): Batch 14 added the dashboards to More, which pushes Categories, Statistics and Templates below the fold on the emulator. Ten flows tapped them without scrolling and failed at that tap, before any check of stored data: `categories-templates`, `category-move`, `category-move-ar`, `category-search`, `category-search-ar`, `category-tree`, `category-tree-ar`, `statistics`, `upgrade/verify-categories-after-chaos` and `subflows/b2-shots.yaml` (used by `design-review-b2`). Each now scrolls to the row first, as flows for lower rows already do, and passes.

## Screenshots
- Web: `test/batch15-shots.spec.ts` (on request, `BATCH15_SCREENSHOTS=1`, Chromium): S27 Net worth, S24 Investment overview, a financed asset on S33, S25 Events overview, S26 Price overview, S04 with the amount field (G2), S05 fact lines (G1) and S16, in English and Arabic, light and dark, phone and desktop: 80 files in docs/design/screenshots/batch-15. Each screen was also checked at 200% text at 320 px: none scrolls sideways. On the full-page phone shots the tab bar sits mid-page, as a full-page capture draws a fixed bar.
- Android: docs/design/screenshots/batch-14 (S25, S26, S27, the financed asset) and batch-15 (contacts import), from the Maestro flows.

## Hands-on
docs/batch-15/hands-on-checklist.md: one pass for both batches, web and Android, English and Arabic.

## Not run or not tested
- iOS (EP-086).
- The two-device cloud flows on Android; the cloud suites ran on the local stack, sync test 36 included.
- The owner's hands-on tests of Batches 12 to 15 stay pending.
