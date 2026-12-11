# Batch 10 verification (EP-104, EP-105)

Full suites run once before Batch 10 is accepted (plan D9). Branch `batch-10-pr-b` at c3be8ce (PR B, stacked on PR A), 2026-12-10 and 2026-12-11. Targeted results for each PR are in PR #106 and PR #107.

## Web E2E, full suite, three browsers
- Fresh build: `pnpm turbo run build --filter=@expense-planner/web`, exit 0.
- `pnpm test:e2e --reporter=line` in `apps/web`: **1310 passed, 2 failed, 200 skipped** (46.8 min, Chromium, Firefox and WebKit). Exit 1.
- Both failures were in Firefox, in event tests outside Batch 10's code:
  - `events.spec.ts:55` "EP-039 (ar): an event with a budget, linked expenses, archive and delete": after Save on S04, the form stayed open with the alert "Something went wrong. Try again." (Arabic), so S05 did not show. Cause not established.
  - `offline-navigation-b2.spec.ts:186` "T2: after one event was opened online, another opens offline": the click on the "Wedding" link left the Events list on screen.
- Rerun of both spec files in Firefox, `--repeat-each=10`: **110 passed, 0 failed** (6.2 min).

## Android, full Maestro suite
- Release build installed on the emulator (`ep-spike`, labelled emulator only): `pnpm run android:release`, BUILD SUCCESSFUL, "Installing" seen.
- Every flow in `apps/mobile/e2e/` run on its own, one retry on failure: **81 passed, 1 failed, 4 skipped**.
  - Skipped by design: `cloud-signin`, `cloud-sync` and `conflict-review` need the local cloud stack; `design-review-2a` needs a gallery build.
  - `restore-repeat` (EP-112, 10 restores in a row) failed twice under the runner's 15-minute limit per flow (`timeout 900`). Both logs stop after its first restore, with every check passed. Run alone with no limit: **passed** in 1,053 s (exit 0). It is longer than the limit, not failing.
- Result: **82 of 82 runnable flows pass**, Batch 10's `batch10`, `debts-at08` and the installment flows included.

## Not run or not tested
- iOS (EP-086).
- The cloud flows on Android, here; the cloud suites ran on the local stack in PR A.
- The single Firefox S04 save error above is not explained; it did not recur in 110 runs.
