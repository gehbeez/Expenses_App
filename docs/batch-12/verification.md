# Batch 12 verification (EP-045, EP-042 part 1)

Full suites run once at the end of Batch 12 (risk-based testing, owner 2026-12-11), on `main` 0d5b682 (PR A #118, PR B #120 and their status PRs #119 and #121), 2026-12-19 and 2026-12-20. Targeted results for PR A and PR B are in PR #118 and PR #120.

## Checks
Run on 2026-12-19 on the PR B branch, whose code is identical to `main` 0d5b682 (the status PR #121 changed documents only); not rerun on `main`.
- Typecheck, lint and `pnpm format:check`: pass.
- `pnpm test`: domain 642, application 553 passed and 2 skipped, ui 216, contracts 60, data-access 32, sync 9, config 19, mobile (Jest) 224, spike core 6.
- `node scripts/build-catalog.mjs --check`: current.
- IndexedDB conformance, `pnpm test:browsers` in `packages/data-access`: 3 of 3 (Chromium, Firefox, WebKit).

## Local Supabase stack
Same run as the checks.
- `packages/data-access` cloud tests (RLS): 25 of 25.
- `packages/sync` cloud tests: 53 passed, 1 skipped.

## Web E2E, full suite, three browsers
- Fresh build: `pnpm build` in `apps/web`, exit 0.
- `pnpm test:e2e --reporter=line` in `apps/web`: **1502 passed, 13 failed, 231 skipped** (1.3 h, Chromium, Firefox and WebKit). All 13 failures were in Firefox, each a 30 s time limit or a step still waiting when it ran out; the idle Android emulator was running on the same machine.
- The 13 rerun alone (`--last-failed`): 12 passed. The one left, `batch11.spec.ts:179` (credit wallet and cards, English), failed again, then passed 10 of 10 with `--repeat-each=5`.
- Result: classed as load flakes in Firefox; no failure reproduced when run alone.

## Android, full Maestro suite
- Release build (`pnpm run android:release` in `apps/mobile`) installed on the emulator (`ep-spike`, labelled emulator only).
- Every flow in `apps/mobile/e2e/` run on its own, one retry on failure, over one emulator restart (the emulator crashed once with exit 139, a host GPU fault; the run resumed from the flow it was on): **88 passed, 5 failed, 4 skipped**.
  - Skipped by design: `cloud-signin`, `cloud-sync` and `conflict-review` need the local cloud stack; `design-review-2a` needs a gallery build.
  - All 5 failures were in the tests, not the app; each failed on both tries:
    - `categories-templates`: after "Save as template" the template form opens at the end of S04, below the fixed Cancel and Save bar, so `tpl-title` was not found. The flow now scrolls to it.
    - `split` and `split-ar`: the first split line's amount sits below the fixed bar, so `split-amount-0` was not found. The flows now scroll to it.
    - These three come from S04 growing with "Pay from several wallets" (EP-017 PR B, run with targeted tests only, after Batch 11's full run).
    - `ep113-charge-return`: on the second visit to S15, Omar's debt sat below the fold. The flow now scrolls to it.
    - `design-review-b2`: the flow checked the 3 s "Saved" message after the expense subflow had already gone back to S04, by which time it had gone. The steps are now inline and check it right after the save, on S05; its screenshot (`android-saved-en-light`) now shows S05.
  - Each fixed flow, run alone: **passed** (`maestro test`, exit 0 for each of the five).
- Result: **93 of 93 runnable flows pass**.

## Not run or not tested
- iOS (EP-086).
- The cloud flows on Android, here; the cloud suites ran on the local stack.
- Unit tests, checks and cloud suites were not rerun on `main` itself (see Checks).
- Seen, not changed: on S04, "Save as template" opens its form below the fixed Cancel and Save bar, out of view until the user scrolls. A possible usability item for the owner; the app is unchanged here.
- The owner's hands-on test of Batch 12 is postponed (owner, 2026-12-20), with no date set.
