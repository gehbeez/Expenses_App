# Batch 11 verification (EP-040, EP-041, EP-058, EP-113)

Full suites run once at the end of Batch 11 (risk-based testing, owner 2026-12-11), on branch `ep-113-charge-returns` (Batch 11 PR C, on top of `main` 3cf7a30, which holds PR A #108, PR B #109 and EP-115 #110), 2026-12-14. Targeted results for PR A and PR B are in PR #108 and PR #109.

## Checks
- `pnpm turbo run typecheck lint test --continue`: 36 of 36 tasks successful. Unit tests: domain 554, contracts 55, ui 216, config 19, sync 9, data-access 29, application 490 passed and 1 skipped, mobile (Jest) 204, spike core 6.
- `pnpm format:check`: clean.
- `node scripts/build-catalog.mjs --check`: current (counts only; no PDF, no review page).
- IndexedDB conformance, `pnpm test:browsers` in `packages/data-access`: 3 of 3 (Chromium, Firefox, WebKit).

## Local Supabase stack
- Stack restarted (stop, start) so the edge runtime serves this branch.
- `packages/sync` cloud tests: 47 passed, 1 skipped, test 26 (EP-113) included: a return made before linking syncs whole; two devices each returning 200 of the 300 left, one goes to review.
- `packages/data-access` cloud tests: 25 passed.

## Web E2E, full suite, three browsers
- Fresh build: `pnpm build` in `apps/web`, exit 0.
- `pnpm test:e2e --reporter=line` in `apps/web`: **1365 passed, 0 failed, 207 skipped** (51.2 min, Chromium, Firefox and WebKit). Exit 0.
- An earlier full run on this branch, before the `fieldset` change and the 200% text tests, gave 1359 passed, 0 failed, 207 skipped (48.5 min).

## Android, full Maestro suite
- Release build installed on the emulator (`ep-spike`, labelled emulator only).
- Every flow in `apps/mobile/e2e/` run on its own, one retry on failure: **85 passed, 1 failed, 4 skipped**, over two emulator restarts (the emulator crashed twice with exit 139, a host GPU fault; the run resumed from the flow it was on).
  - Skipped by design: `cloud-signin`, `cloud-sync` and `conflict-review` need the local cloud stack; `design-review-2a` needs a gallery build.
  - `reminders-ar` failed twice at "tap Settings": since S22 joined More (PR B), Settings sits below the fold, and the Arabic flow did not scroll to it as the English flow does. Test fixed; run alone, it **passed**.
- Result: **86 of 86 runnable flows pass**, `ep113-charge-return` included.
- `ep113-charge-return` at font scale 1.3: passed; the return form, its review and Home's Gross, Returned and Net income lines lay out without clipping.

## Not run or not tested
- iOS (EP-086).
- The cloud flows on Android, here; the cloud suites ran on the local stack.
- Arabic at font scale 1.3 on Android for the new flow (English only); Arabic 200% text is covered on web.
- Seen, not changed: at font scale 1.3, Home's quick-action labels on Android show only their first word ("Add", "From"). This is on the Home quick actions, which EP-113 did not change.
