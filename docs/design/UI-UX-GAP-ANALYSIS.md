# UI and UX Gap Analysis

Date: 2026-11-05. Status: draft for product owner review. Nothing here changes the app.

**Summary:** a real foundation exists. Colours, spacing and type come from one set of tokens on web and mobile. It is not yet a complete design system, because web has no component layer and web and mobile differ in several patterns. The audit found 4 user-facing defects on web that automated accessibility scans did not catch. The most serious clips financial amounts on the dashboard.

## How this was checked

| Method | Coverage | Result date |
|---|---|---|
| Code review | All of `apps/web/src`, `apps/mobile/src`, `apps/web/app/globals.css`, `packages/ui/src` | 2026-11-05 |
| Web, measured in Chromium | 13 routes (S02, S03, S04, S06, new wallet, S08, S09, S10, S11, S12, S13, More, S16), at 1280, 800 and 400 px, in English and Arabic, with invented data, built from `main` | 2026-11-05 |
| Web axe scan (WCAG 2.0, 2.1 and 2.2 A and AA tags) | The same 13 routes at 400 px, English and Arabic, light and dark | 2026-11-05: 0 violations |
| Web screenshots | Taken for this review; see [screenshots](screenshots/) | 2026-11-05 |
| Android screenshots | Existing images from EP-004 to EP-015, not retaken. They may predate later changes | 2026-11-03 to 2026-11-04 |

**Not checked:**
- **iOS** has never been run.
- **Android** was not measured or re-run for this review.
- **Web:** Firefox and WebKit were not measured. Open dialogs, S01, S05, S07 detail and S19 were not in the axe run; the existing E2E suite has checks of its own, which were not rerun.
- **Screen readers:** TalkBack and VoiceOver have never been tested. No such test exists in the repository.

**Accessibility: no compliance is claimed.** A clean axe result covers only what a scanner can detect. Defect D2 below is a clear example: axe reports nothing, yet a sighted user cannot see the selected option.

## Defects: user-facing, in merged code

| ID | Defect | Evidence | Severity | Fix |
|---|---|---|---|---|
| D1 | **S02 and S10 amounts overflow their tiles** at every width, in both languages. With realistic values they overlap the next tile or run off the edge. | Measured: `SAR 1,400.75` over by 62 px at 1280 px and 55 px at 400 px; Arabic over by up to 60 px. `.tile` has no wrap for the amount row, and the tile repeats the kind label ("Total income" and "Income"). | **High: a financial figure is unreadable** | EP-069 |
| D2 | **The selected option is invisible** on web in S01 language, S04 and S13 type, and the S11 kind switch. | Measured: selected and unselected options have the same colours. These use `aria-checked`, while [globals.css](../../apps/web/app/globals.css) styles only `.segment[aria-pressed='true']`. Android shows the selection. | **High: the user cannot see the transaction type** | EP-069 |
| D3 | **The page scrolls sideways at phone width.** | Measured at 400 px: S02 and S10 by 37 to 39 px, from D1; S04 and S13 by 8 px, because three `.segment` buttons each have a 120 px minimum. | Medium | EP-069 |
| D4 | **Some links ignore the design tokens and the touch target.** | Measured: "See transactions" and "Add from template" use the browser default `rgb(0, 0, 238)`, with no link token, and are 20 px tall against the 48 px project target. Android shows "See transactions" as a button. | Medium | EP-069 |
| D5 | **Credit wallets show a negative-balance warning.** | Code on web and mobile; already recorded. | Medium | EP-064, ADR-026 |
| D6 | **Developer screen ids appear to users.** | "S10", "S03" and so on show on the More menu, on web and mobile. | Low | EP-069 |

![S02 amounts clipped, English](screenshots/defect-web-s02-clipped-en.png)

![S02 amounts clipped, Arabic at phone width](screenshots/defect-web-s02-clipped-ar.png)

![S04 with no visible selected type](screenshots/defect-web-s04-type.png)

## Web and mobile inconsistencies

| ID | Pattern | Web | Mobile | Recommendation |
|---|---|---|---|---|
| I1 | Picking from a list | Native `<select>` | `ChoiceList`, a fully expanded list that makes S04 very long | Keep native on web. Use a compact field that opens a sheet on mobile |
| I2 | Confirmations | Three patterns: `window.confirm` (S11, S12), inline panels (S05, S07) | Native `Alert.alert` | One dialog pattern per platform. `window.confirm` cannot follow the app's design and its buttons are in the browser's language |
| I3 | Secondary navigation | Plain links | Buttons | One rule: links navigate, buttons act, both at target size |
| I4 | Amount preview on S04 | Plain text | In a card | Pick one |
| I5 | Screen header action | Beside the title | Wraps below the title | Shared header layout |
| I6 | Type switch | CSS `.segment` | Styles repeated inside the screen | One `SegmentedControl` on each platform |
| I7 | Checkboxes | 20 px native box with label | `CheckList` rows | Make the whole row the target on web |
| I8 | Move up and down | 48 by 28 px on web | Larger on mobile | Meet the target on both |
| I10 | S02 trend | Bars with text | Text only | Bars with text on both, EP-050 |
| I11 | Delivered screen width | Content capped at 720 px on a wide screen | Full width | Wide layouts, EP-072 |
| I9 | Numeric keyboards | `inputMode="decimal"` | `decimal-pad`, or `numbers-and-punctuation` for signed amounts | Intentional; keep, inside one `CurrencyInput` |

## Missing or partial foundations

| ID | Gap | Today | Priority | Backlog |
|---|---|---|---|---|
| G1 | **No web component layer** | 895 lines of CSS classes used directly: `.field` 60 times, `.input` 51, `.button-secondary` 52. Mobile has 14 shared components | P1 | EP-070 |
| G2 | **Financial components are not named or shared** | Wallet cards, transaction rows and bars are written per screen and per platform; `HomeScreen` is 361 and 386 lines | P1 | EP-070, EP-050 |
| G3 | **One breakpoint and no tablet layout** | Only 1024 px; content stops at a fixed width, leaving unused space on desktop; mobile has no tablet layout | P1 | EP-072 |
| G4 | **Generic error states with no retry** | "Something went wrong. Please try again." with no action | P1 | EP-071 |
| G5 | **No success feedback** | Saving navigates away with no confirmation | P2 | EP-071 |
| G6 | **No offline or sync indicators** | None exist; the app is local-first, so this matters from EP-021 | P1 | EP-071, EP-021, EP-022 |
| G7 | **Conflict and recovery states** | Only a version-conflict message with reload | P1 | EP-022, EP-071 |
| G8 | **No manual theme choice** | Follows the device, as ADR-012 allows | P2 | EP-024 |
| G9 | **No icon system** | Navigation is text only, with one "+" glyph. Categories use 16 emoji, which look different per platform; built-in categories store an icon name that is never shown | P2 | EP-073 |
| G10 | **Tokens incomplete** | No link, info, disabled, overlay, border-width, breakpoint or elevation tokens. The 10 category colours are outside the contrast tests | P1 | EP-070 |
| G11 | **Loading is text only** | "Loading…" everywhere, which is consistent and accessible. Skeletons are optional, only if EP-037 shows waits | P3 | None |
| G12 | **No automated layout checks** | Nothing catches D1 to D4 | P0 | EP-069 |
| G13 | **Accessibility evidence is partial** | Web axe only. No mobile scanner, TalkBack, VoiceOver, 200% zoom or complete keyboard pass | P0 | EP-025 |
| G14 | **Focus management** | Handled in onboarding and the filter sheet only; not checked on route changes or inline panels | P1 | EP-071, EP-025 |
| G15 | **Temporary language switch on More** | Known, until S16 | P1 | EP-024 |
| G16 | **Forms report one problem at a time** | A single `problem` value per form, and focus does not move to it | P2 | EP-071 |

## What works and should be preserved

- Tokens as a single source for both platforms, with no hard-coded hex colours in web CSS or mobile screens, apart from the category palette and 2 mobile glyph sizes.
- Contrast pairs checked by a unit test in both themes.
- Logical layout only: the only directional value is a deliberate left-to-right amount field on Android.
- One amount formatter, `formatAmount`, with `AmountText` on both platforms, and Western digits in Arabic.
- Income and expense always have a text label as well as a colour.
- A typed message catalog, with a test that English and Arabic have the same keys.
- Consistent loading text and field-level validation messages on both platforms.
- Next.js and Expo Router, with no third-party UI framework. Nothing here needs one.

## Recommended order

1. **EP-069: fix D1 to D4 and D6, and add layout guards.** Small and low risk, in front of other work because financial figures are affected. No redesign.
2. **EP-064: credit wallet display** (D5).
3. **EP-070: tokens and components,** before EP-050, so the dashboard framework reuses them rather than adding a third pattern.
4. **EP-072: responsive layouts,** before EP-051 adds indicators.
5. **EP-071: UX states,** with sync states delivered by EP-021 and EP-022.
6. **EP-025: full accessibility audit,** before release.
7. **EP-073: icons,** R2, needing approval for any new dependency.
