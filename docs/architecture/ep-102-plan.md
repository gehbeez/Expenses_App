# EP-102 plan: make CI's web end-to-end job trustworthy again

Status: approved by the owner on 2026-12-01, D1 to D3 as recommended. Done: PR #82 merged 2026-12-01 (ce39800).

## Problem

`e2e-web` (Chromium on pull requests, EP-025 D8) has failed on every PR since at least #75. On PR #81 it failed twice, each time on one test only, with 256 others passing: "EP-029: set a PIN, lock on return, unlock, axe", English in the first run and Arabic in the rerun. The test turns the app lock on and waits 20 s for "Lock is on", which never appears.

Locally it doesn't fail:
- the spec 5 times (35 runs);
- the test on one CPU core, 12 runs;
- the CI build (design gallery on) and the CI file order with 2 workers, 21 runs.

CI keeps no trace, screenshot or page log when a test fails, so the cause can't be seen.

## Steps

1. **Keep evidence on failure (CI only).**
   - Playwright records a trace and a screenshot only for a failing test, on CI (`trace: 'retain-on-failure'`, `screenshot: 'only-on-failure'` when `CI` is set).
   - The workflow uploads `apps/web/test-results/` as an artifact only when the job fails, kept for 7 days.
   - Locally nothing changes.
2. **Run once and read the trace.** I push the change on a PR that is ready for review, so `e2e-web` runs, then open the trace (`playwright show-trace`): console errors, network, and what the Security card showed at 20 s.
3. **Fix the cause in the app or the test, whichever the trace points to**, with a test that would have caught it. If the cause is in the app (EP-029 lock on web), I stop and report before changing financial or security behaviour.
4. **Confirm:** `e2e-web` passes twice in a row on the PR.

## Scope and risks

- Files: `apps/web/playwright.config.ts`, `.github/workflows/ci.yml`, then whatever the fix needs. No new dependency (`actions/upload-artifact` is GitHub's own action, like `actions/checkout`).
- CI minutes: about 18 minutes per `e2e-web` run, so 3 to 4 runs, about 60 to 75 minutes. Artifacts only on failure, a few MB each.
- Traces hold only the test's own data (test profiles, made-up amounts), never real data. The artifact is private to the repository.
- If the trace doesn't explain it, I stop and report, rather than raise the timeout to hide it.

## Decisions for the owner

- **D1:** capture traces and screenshots on failure in CI only, kept 7 days. *Recommended.*
- **D2:** spend about 60 to 75 CI minutes on this. *Recommended.*
- **D3:** one PR. It also carries the EP-065 Done docs, which are already committed on this branch.

## Result (2026-12-01)

- Two CI runs with evidence capture passed (the race is occasional), so the cause was found by reading the code and reproduced locally: a probe that ran the card's late focus frame just as the test focused "Enter the PIN again" failed in English and Arabic at the same step as CI, with New PIN holding "24682468" and the confirmation "2469".
- Fix (owner, option B): `SecurityCard.tsx` uses `useFocusFirstInvalid` instead of `requestAnimationFrame`; the test waits for focus after the mismatch and runs with animation frames switched off. With the old card the test fails every time; with the fix the spec passes 60 of 60 runs (3 repeats in Chromium, Firefox and WebKit).
