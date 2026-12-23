# Batch 13 verification (EP-042 part 2, EP-059, EP-043)

Full suites run once at the end of Batch 13 (risk-based testing, owner 2026-12-11), on `main` a9a4ce5 (PR A #123, PR B #124, PR C #125, PR D #127 and the status PR #126), 2026-12-22 and 2026-12-23. Targeted results for each PR are in its PR.

## Checks
Run on the `batch-13-verification` branch, whose code is `main` a9a4ce5 plus the test fixes below (the IndexedDB count and nine Maestro flows); no app code changed.
- `pnpm typecheck` and `pnpm lint`: 14 of 14 tasks each. `pnpm format:check`: pass.
- `pnpm test`: 10 of 10 tasks (8 from Turborepo's cache of the same code): domain 692, application 601 passed and 3 skipped, ui 216, contracts 64, data-access 35, sync 9, config 19, mobile (Jest) 238, spike core 6.
- `node scripts/build-catalog.mjs --check`: current, 188 features.
- IndexedDB conformance, `pnpm test:browsers` in `packages/data-access`: first run 0 of 3. Every one of the 64 cases passed in Chromium, Firefox and WebKit, but the test still expected 62: PR A (#123, "assets part 2") and PR C (#125, "holdings") each added a conformance case, and their targeted tests did not include this browser run. The expected count is now 64 (test only); rerun: **3 of 3**.

## Local Supabase stack
The stack was stopped and started first, so the edge function loaded `main`'s sources; migration 20261222000000 (holdings) was already applied.
- `packages/data-access` cloud tests (RLS), `pnpm test:supabase`: **25 of 25**.
- `packages/sync` cloud tests, `pnpm test:supabase`: **55 passed, 1 skipped**.

## Web E2E, full suite, three browsers
- Fresh build: `pnpm build` in `apps/web`, exit 0.
- `pnpm test:e2e --reporter=line` in `apps/web`: **1644 passed, 3 failed, 249 skipped** (1.3 h, Chromium, Firefox and WebKit). Each failure was a time limit during a test's setup, where a click that should open a screen left the page as it was; none reached a check of stored data:
  - Firefox, `layout.spec.ts:101` (D6, English): the Settings row on More.
  - Firefox, `record-identity-b2.spec.ts:697` (S08 member budget form): "Add a member budget" on S08.
  - WebKit, `record-identity-debts.spec.ts:262` (S15 rebate, older address): "Add a debt" on S15.
- The 3 rerun alone (`--last-failed`): **3 passed**. Then each 5 times in Firefox and WebKit (`--repeat-each=5`, 360 runs, as lines 101 and 262 cover several cases): 359 passed; the one failure was the S08 member budget case again, at the same step.
- The S08 member budget case, Firefox, `--repeat-each=10` on the current `main`: 2 of 60 runs failed (the 6 forms of line 697), both on that case. To see whether Batch 13 brought it, the member budget case alone, 30 runs each, on Batch 12's `main` 0d5b682 (a separate worktree and build) and on a9a4ce5: **4 of 30 and 3 of 30 failed**. It predates Batch 13.
  - Each time the link "Add a member budget" has focus after the click and S08 stays on screen; the member budget form never opens, and nothing is written. The cause is not established (Firefox, Next.js link, or the test clicking while S08 redraws). Proposed as its own backlog item, not changed here.
- Result: two load flakes that pass when run alone, and one Firefox case that fails about 1 in 10 runs on Batch 12's `main` too.

## Android, full Maestro suite
- Release build (`pnpm run android:release` in `apps/mobile`) installed on the emulator (`ep-spike`, labelled emulator only).
- Every flow in `apps/mobile/e2e/` run on its own, one retry on failure, over one emulator restart (the emulator crashed once with exit 139, a host GPU fault; the run resumed from the flow it was on): **87 passed, 9 failed, 4 skipped** (100 flows; none passed only on its retry).
  - Skipped by design: `cloud-signin`, `cloud-sync` and `conflict-review` need the local cloud stack; `design-review-2a` needs a gallery build.
  - All 9 failures were in the tests, not the app, with one cause: PR D added Investments to More (S34), which pushes the rows below it further down, and these flows tapped a row without scrolling to it. Each failed on both tries, at that tap, before any check of stored data:
    - Templates: `categories-templates` (twice in the flow) and `design-review-b2` (its `subflows/b2-shots.yaml`).
    - Recurring transactions: `home-b8`, `home-b8-ar`, `recurring` (twice), `recurring-ar`, `reminders`, `reminders-ar` and `reminders-fire`.
    - Each now scrolls to the row before tapping it, as the flows for rows lower on More already do. Targeted Android tests in PR D ran the new and affected flows only, so these were not run then.
  - Each fixed flow, run alone: **passed** (`maestro test`, exit 0 for each of the nine). No committed screenshot changed.
- Result: **96 of 96 runnable flows pass**.

## Not run or not tested
- iOS (EP-086).
- The cloud flows on Android, here; the cloud suites ran on the local stack.
- The owner's hands-on tests of Batch 12 and Batch 13 stay pending (owner, 2026-12-20 and 2026-12-22).
