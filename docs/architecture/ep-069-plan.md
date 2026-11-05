# EP-069 implementation plan: UI defect corrections

Date: 2026-11-05. Status: **plan approved by the product owner on 2026-11-05. Nothing here is implemented.** It starts after EP-035 is verified and merged, in its own PR, and merges only with the owner's approval.

**Goal:** fix the five defects below, without a redesign. No financial logic, ledger, schema or stored data changes.

## Defects, causes and fixes

| ID | Defect | Cause in the code | Fix |
|---|---|---|---|
| D1 | Amounts overflow tiles on S02 and S10 | `.amount` is a flex row with no wrap, and a 24 px value sits in tiles that can be 160 px wide, beside a repeated kind label | Let the row wrap, set `min-inline-size: 0`, and widen the narrowest tile track. The number stays whole and wraps only as a last resort for extreme values. Never clip or truncate |
| D2 | Selected option looks unselected on web | `.segment[aria-pressed='true']` is styled, while S01, S04, S11 and S13 use `aria-checked` | Style both attributes, and add a cue beyond colour, such as a check mark or heavier text. Review focused, disabled and error states against it |
| D3 | Sideways scroll at phone width | D1, plus `.segment { min-inline-size: 120px }` | Fixed by D1, plus equal flexible segments that can wrap |
| D4 | Links use the browser's blue; small targets | No base link style; standalone links are 20 px tall; `.icon-button` is 28 px tall | Base link colour from tokens. Standalone links meet the target. Move buttons meet it too |
| D6 | Developer references shown to users | Screen ids on More and placeholders, on web and mobile. `placeholder.body` shows a backlog id, and `language.temporary` says "S16" | Remove them from the display. Replace with localized text in English and Arabic. `data-screen-id` and `testID` stay for tests |

**Corrections from re-reading the code:** web checkbox rows already meet the target, as the whole label is clickable. The `.screen-id` class is also used for non-id text on S01 and S07, so it is renamed rather than removed. D5 (credit wallets) stays in EP-064.

## Affected files

| Area | Files |
|---|---|
| Web styles | `apps/web/app/globals.css` |
| Web screens | `apps/web/src/components/MoreHub.tsx`, `PlaceholderScreen.tsx`, `HomeScreen.tsx`; `apps/web/src/statistics/StatisticsScreen.tsx`; markup only where a link or class must change |
| Mobile | `apps/mobile/src/components/MoreHub.tsx`, `PlaceholderScreen.tsx`; other files only if the Android run finds the same defects |
| Messages | `packages/ui/src/messages/en.ts`, `ar.ts`: `placeholder.body`, `language.temporary` |
| Tests | New `apps/web/test/layout.spec.ts`; additions to `apps/mobile/test/` and a new Maestro flow; updates to any test that expects a visible screen id, listed in the PR |
| Evidence | `docs/ep-069/`: before and after screenshots; updates to `docs/design/` and the catalog |

**Migrations:** none. **New dependencies:** none. **Domain, application, contracts, data-access:** unchanged.

## Risks

| Risk | Control |
|---|---|
| A CSS change affects another screen | One rule at a time, with the full web E2E suite and screenshots of every delivered screen |
| Wrapping looks poor with an extreme value | Test the largest supported amount at 320 px, and accept wrapping over clipping |
| Mobile has the same overflow with long values | Measured on Android rather than assumed |
| Test ids or links break | `data-screen-id` and `testID` stay; existing tests must pass |
| A financial figure changes | No calculation code is touched, and the diff is checked for it. Existing unit tests must pass unchanged |

## Test plan

**Test values:** typical amounts, the largest supported amount, large negative balances, and SAR (2 decimals), KWD (3) and JPY (0).

**Web widths:** 320, 375, 400, 800, 1024 and 1280 px, in English and Arabic, light and dark.

### Defect-to-test mapping

| Defect | Automated test | Where |
|---|---|---|
| D1 | Every `.amount-value` stays inside its container, on each delivered screen, at each width, language and test value | `layout.spec.ts` |
| D2 | A selected option's computed style differs from an unselected one's, on S01, S04, S11 and S13; the same for focused and disabled | `layout.spec.ts` |
| D3 | Document scroll width equals its client width, on each route at each width and language | `layout.spec.ts` |
| D4 | Links use the token colour. Standalone links and buttons are at least 48 px tall on phone widths, and an exception list states why | `layout.spec.ts` |
| D6 | No text matching `S\d\d` or `EP-\d+` appears on any delivered or placeholder screen, in either language | `layout.spec.ts`, mobile Jest tests |
| All | Screenshots of key screens compared to baselines, on Chromium only | `layout.spec.ts` |

### Coverage

| Coverage | Plan | Expected status |
|---|---|---|
| Chromium, Firefox, WebKit | Full web E2E and `layout.spec.ts` | Run |
| Android emulator | All Maestro flows, plus a flow with large values in both languages | Run. An emulator is not a physical device |
| Arabic RTL and English LTR | All of the above | Run |
| Narrow screens and long amounts | As above | Run |
| Keyboard | Tab through S01, S04, S05, S11 and More: order, visible focus, activation by key | Run on web |
| Dialogs and states | Inline delete confirmations and `window.confirm` behave as before; states are checked by D2 | Run on web and Android |
| Visual regression | Screenshots on Chromium; before and after images in the PR | Run |
| Axe | Rerun on all routes. A pass supports the result and does not prove accessibility | Run |
| Screen readers | TalkBack on the emulator, if it can be installed there | **May stay unverified.** The PR will say |
| iOS | Not available: no Mac | **Unverified** |
| Real Safari | Playwright WebKit is not Safari | **Unverified** |
| CI | Runs format, lint, typecheck and unit tests only, so `layout.spec.ts` runs locally | Stated in the PR |

## Protected work

The PR does not touch EP-034 forward compatibility, EP-035 capital movements, ledger entries, migrations, or wallet, transaction, category and budget logic. Recurring and refund requirements are unaffected.

## Commands

```bash
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm --filter @expense-planner/web build
pnpm --filter @expense-planner/web test:e2e
cd apps/mobile && pnpm run android:release
~/.maestro/bin/maestro test apps/mobile/e2e/<each flow>.yaml
node scripts/build-catalog.mjs --pdf
```

## Done when

- Every test in the mapping passes, and existing tests pass, with any changed expectation listed.
- Before and after screenshots are in the PR.
- The report lists what was run and what remains unverified.
- It is merged only with the owner's approval.

**Effort:** small. A judgment rather than a measurement: mostly CSS and a few markup and message changes, plus one new test file. The Android and three-browser runs take the most time.

## Result

Built and verified; see `docs/ep-069/verification.md`. Beyond the plan: history row links and mobile move buttons also needed the target size, and a long amount squeezing the wallet name on S06 was fixed. D7, a crash in a domain calculation, was found and left for EP-049.
