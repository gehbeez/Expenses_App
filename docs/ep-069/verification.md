# EP-069 verification

Date: 2026-11-05. Code under test: `2b60d95`. Later commits on this branch change documentation only. No domain, application, contracts, data-access, ledger or schema file changed.

## Commands and results

| Check | Command | Result |
|---|---|---|
| Format | `pnpm format:check` | Passed |
| Typecheck, lint, unit and component tests | `pnpm exec turbo run typecheck lint test --force --continue` | Passed: 33 of 33 tasks, 442 tests |
| Browser storage conformance | `pnpm --filter @expense-planner/data-access test:browsers` | Passed: 3 of 3 |
| Web build | `pnpm --filter @expense-planner/web build` | Passed |
| Web E2E, Chromium, Firefox, WebKit | `pnpm --filter @expense-planner/web test:e2e` | 269 passed, 10 skipped, 0 failed |
| Android emulator, 12 Maestro flows | `maestro test apps/mobile/e2e/<flow>.yaml` | All passed |

**The 10 skips:** 7 existing WebKit reload and multi-tab tests; the keyboard test on WebKit, which by default tabs through form controls only; and the screenshot comparison on Firefox and WebKit, as baselines are kept for one engine.

## Defect-to-test mapping

| Defect | Fix | Automated test |
|---|---|---|
| D1 Amounts overflow | Amount rows wrap, tiles use wider tracks, and the main area cannot grow past the screen | `layout.spec.ts`: "amounts fit", every route at 320, 375, 400, 800, 1024 and 1280 px, English and Arabic, large positive and negative values in SAR, KWD and JPY; "largest supported amounts" at 320 px |
| D2 Selection invisible | Selected style covers `aria-checked`, plus a check mark and heavier text; disabled options are dashed | `layout.spec.ts`: "selected option" on S01, S04, S11 and S13; "focused, disabled and error states" |
| D3 Sideways scroll | D1, plus flexible segments | `layout.spec.ts`: "amounts fit" checks scroll width on every route and width |
| D4 Links and targets | Token link colour; standalone links, history rows and move buttons at target size, on web and mobile | `layout.spec.ts`: "links use the token colour" |
| D6 Developer ids | Removed from More, placeholders and the language hint, on web and mobile | `layout.spec.ts`: "no screen or backlog id"; `messages.test.ts`: catalog check; `screens.test.tsx`; `layout-long-amounts.yaml` |
| Found here: wallet name squeezed away by a long amount, on S06 | The amount takes its own line on mobile; web keeps a minimum name width | `layout.spec.ts`: name width check; Android by screenshot review |

**Visual regression:** four Chromium baselines at 400 px (S04, S06, S11, More), in `apps/web/test/layout.spec.ts-snapshots/`.

**Before and after:** the `before-*` and `after-*` images in this folder, and `android-*` for Android.

## Coverage

| Area | Status |
|---|---|
| Chromium, Firefox, WebKit | Run |
| Android emulator, English and Arabic, long amounts | Run. Fit reviewed by eye from screenshots, because assertions only prove text is present |
| Keyboard | Run on Chromium and Firefox for More and S04 |
| Dialogs and states | S05 and S07 confirmations through existing E2E and flows; states through `layout.spec.ts` |
| Axe | Existing checks in the E2E suite still pass. **This does not prove accessibility** |
| TalkBack and other screen readers | **Not run** |
| iOS | **Not run:** no Mac |
| Real Safari | **Not run:** Playwright WebKit is not Safari |
| Physical Android device | **Not run** |
| CI | Runs format, lint, typecheck and unit tests only, so E2E and Android results are from local runs |

## Found and not fixed here

- **D7:** near the largest supported amounts (about SAR 90 trillion), the S10 monthly average exceeds the safe integer range and the screen crashes. This is a calculation in `packages/domain`, so it stays out of this PR, and is tracked in EP-049. SAR 100 billion works.
- **Error page:** a crashed screen shows Next.js's default English page, even in Arabic. Tracked in EP-071.

## Other limits

- WebKit allows 100 `history.pushState` calls per 10 seconds, so `layout.spec.ts` paces navigation there.
- The emulator exited in two earlier runs, and the affected flow passed after a restart. It did not happen on the final run. The cause was not established.
- Android ran on `2b60d95`'s code. Disabled move buttons remain faint, which WCAG exempts.
