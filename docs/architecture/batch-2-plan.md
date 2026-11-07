# Batch 2 plan: EP-070, EP-071 and EP-072 (R1 parts)

Date: 2026-11-07. Status: **approved by the product owner on 2026-11-07, with the recommended decisions D1 to D4. Built and merged as PR #42 (2026-11-07).** Follows ADR-035 and docs/design/UI-UX-GAP-ANALYSIS.md. One PR (DECISIONS.md, 2026-11-07, batching). No ledger, schema, migration or dependency change, and no redesign.

## Scope

**EP-070, design system R1 part (web first)**
- Tokens in `packages/ui/src/tokens.ts`: `link` and `disabled`, light and dark, with contrast tests. Web CSS variables and mobile `Button` use them.
- Category colours added to the contrast tests (see D1).
- Web components in `apps/web/src/components`: `SegmentedControl`, `Button` and `LinkButton`, `Field` (label, hint, error, `aria-invalid`, `aria-describedby`) and `Card`. Used in the screens this batch touches; other screens move when next touched (ADR-035: no big-bang rewrite).
- `AmountText` container rule written down and kept under the EP-069 guards.
- Written contracts (props, states, accessibility, RTL) in `docs/design/DESIGN-SYSTEM.md` for those components and the two below.

**EP-071, UX states R1 part (web and Android)**
- `ScreenError` on both platforms: the message plus a Retry button that reloads the screen's data. Replaces the 16 plain "Something went wrong" screen errors on web and their Android equivalents.
- `ConfirmDialog` on web, on the native `<dialog>` element: translated, focus trapped, Escape cancels, focus returns to the button that opened it. Replaces the 4 `window.confirm` calls (S11, S12, S20 twice). Android keeps `Alert.alert`, which is already native and translated.
- Focus on errors: after a failed save, web forms move focus to the first invalid field; Android announces the error to TalkBack.
- Translated `app/error.tsx`, `app/global-error.tsx` and `app/not-found.tsx` instead of the Next.js defaults, in English and Arabic.
- Offline, sync and conflict states stay in EP-021 and EP-022.

**EP-072, responsive R1 part (web)**
- Layout guards extended to 600, 768, 1440 and 1920 px (today 320, 375, 400, 800, 1024 and 1280), in both languages: no sideways scroll, no clipped amount, targets at least 24 px.
- Fix what the guards find in the 600 to 1023 px range. The wide dashboard grid stays optional and is not built (see D3).

## Decisions for the owner (recommendations)
- **D1, category colours:** yellow `#F9A825` is 1.97:1 on the light surface, and purple, pink and brown are under 3:1 on the dark one. They are stored on categories, so changing their values would change users' data. **Recommended:** keep the values; give every swatch a 1 px outline in the text colour so it meets 3:1 in both themes; the test checks the outline. The colour name stays in the label, so nothing depends on colour alone.
- **D2, Android confirmations:** keep `Alert.alert` (native, translated, already used). **Recommended.**
- **D3, desktop width:** keep the current 720 px content column for R1. "Usable" means nothing scrolls sideways or clips. A wider column or dashboard grid comes with EP-050 or EP-074. **Recommended.**
- **D4, success feedback** (G5) is optional in the gap analysis. **Recommended:** not in this batch.

## Risks
- Swapping CSS classes for components could change how screens look. Existing tests and the four visual baselines must pass unchanged; any baseline change is explained in the PR.
- The web `<dialog>` element: focus and Escape behaviour differ slightly across Chromium, Firefox and WebKit, so it is tested in all three.

## Tests
- `packages/ui`: contrast tests for `link`, `disabled` and the category swatch outline, in both themes.
- Web Playwright: Retry after a forced read failure; `ConfirmDialog` with keyboard (Escape, Tab, focus return) in English and Arabic; focus moves to the first invalid field; the translated not-found and error pages; layout guards at the new widths in both languages. All existing specs unchanged.
- Mobile Jest: `ScreenError` Retry and the TalkBack announcement.
- Maestro: only flows whose screens change (decided once the changed screens are known); no new flow unless a screen's behaviour changes.

## Commands
`pnpm turbo run typecheck lint test`; `pnpm test:e2e` in apps/web (three browsers); the affected Maestro flows on an Android release build; `node scripts/build-catalog.mjs --check`, and `--pdf` once at the merge.

## Documentation
DESIGN-SYSTEM.md contracts, UI-UX-GAP-ANALYSIS.md statuses, CHANGELOG, backlog and catalog at the merge, with before and after screenshots where a screen changes.
