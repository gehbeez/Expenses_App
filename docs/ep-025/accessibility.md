# EP-025 accessibility audit (D5), PR A part

Target: WCAG 2.2 AA (docs/design/UI-UX-GUIDELINES.md). This records what was tested, how, and what
was found. **No compliance claim is made.** Automated checks cannot judge whether the app makes sense
when heard; the owner's manual screen-reader passes (`manual-checklist.md`) follow this PR, and their
results join this document in PR B. Passing axe is not proof of accessibility.

## What was tested

| Check | Platforms | Scope | Tool | Result |
|---|---|---|---|---|
| Automated rules | Chromium, Firefox, WebKit | Every screen reachable in-app (S02 to S13, S16, S17, S20, More), English and Arabic, light and dark | axe (`apps/web/test/a11y.spec.ts`), plus axe in each screen's own spec | No violations, in the three full runs |
| Keyboard only | Chromium, Firefox | Every screen, English and Arabic: Tab reaches every control once, in document order, with a visible focus, and moves on past the screen (no trap) | `apps/web/test/a11y.spec.ts` | Pass in Chromium and Firefox; WebKit skipped (it tabs through form controls only by default) |
| 200% text (WCAG 1.4.4) | Chromium, Firefox, WebKit | Every screen, English and Arabic, root text at 200% at 320, 375, 640 and 1280 px: no sideways scroll, no clipped text | `apps/web/test/a11y.spec.ts` | Pass after fixes A-1 to A-3 |
| Reflow at 320 px (WCAG 1.4.10) and amounts in their boxes | Chromium, Firefox, WebKit | Every screen at 10 widths from 320 to 1920 px, both languages, large and negative amounts | `apps/web/test/layout.spec.ts` (EP-069, EP-072) | Pass |
| Target size (WCAG 2.5.8) | Chromium, Firefox, WebKit | Every control in main at every width | `apps/web/test/layout.spec.ts` | Pass |
| Large text on Android | Android emulator, release build | Every tab and More screen at font scale 2.0, English and Arabic; Save on S04 must stay reachable | `apps/mobile/e2e/font-scale-200.yaml`, screenshots `docs/ep-025/android-fs200-*` reviewed by eye | Pass after fixes (A-4 to A-6) |
| Screen readers | TalkBack (Android), Orca with Firefox (Linux), VoiceOver with Safari (owner's iPhone, web app) | Core paths in `manual-checklist.md`, English and Arabic | Manual, by the owner | Not yet run (after PR A) |

Not tested: VoiceOver on the native iOS app and real Safari on macOS (EP-086); Windows screen readers
(NVDA, JAWS); speech input; Android Switch Access.

## Findings

| Id | Where | Finding | WCAG | Status |
|---|---|---|---|---|
| A-1 | Web, all screens, phone widths, 200% text | The bottom bar's labels did not wrap, so the last tab (More) was pushed partly off screen at 320 and 375 px, and fully off in Arabic at 320 px | 1.4.4, 1.4.10 | Fixed: labels wrap (`globals.css`, `.nav-item`, `.nav-link`) |
| A-2 | Web S08 | The month header did not wrap: the page scrolled sideways by 78 px at 320 px and 23 px at 375 px | 1.4.4 | Fixed: the month name wraps between the buttons |
| A-3 | Web S13 | The type choices did not wrap: sideways scroll of 77 px at 320 px | 1.4.4 | Fixed: segment labels may break at very large text; normal sizes unchanged |
| A-4 | Android S04 | At font scale 2.0 the type choices broke mid-word ("Expens/e", "Transf/er") | 1.4.4 | Fixed: at large font scales the four choices take two rows |
| A-5 | Android S03 | At font scale 2.0 the category name broke mid-word ("Groc/eries"), squeezed by the amount | 1.4.4 | Fixed: the amount moves below the name when both do not fit |
| A-6 | Android S07 | At font scale 2.0 the opening balance ran off the screen edge, in both languages | 1.4.4, 1.4.10 | Fixed: the amount moves below its label |
| A-8 | Web S03, S07 | Found by the new CI job, whose runner has wider fonts: at 200% text on a 320 px window the history rows' amounts ran off the right edge (23 px sideways scroll in CI) | 1.4.4, 1.4.10 | Fixed: when a list is narrower than 16em of its own text, the amount moves below the label (container query; no change at normal sizes) |
| A-9 | Web S03 | Same run: the sticky day heading grew tall enough at large text to cover the first rows, so they could not be clicked | 1.4.4, 2.4.11 | Fixed: under the same condition the heading stops sticking |
| A-10 | Web S10 | Same cause, found while reproducing A-8: the average facts and the category bars overflowed at large text | 1.4.4 | Fixed: facts wrap, bars stack under the same condition |
| A-7 | Web S03 | After a language change, S03 shows the previous language's category names for a moment, until its data refreshes | 3.1.2 (minor) | Recorded, not fixed: it lasts one refresh. Found by the AT-09 check |

Each fix has a regression check: A-1 to A-3 and A-8 to A-10 in `a11y.spec.ts` (200% text; A-8 to A-10 were also checked locally at 220% and 240% to allow for wider fonts), A-4 to A-6 in
`font-scale-200.yaml` with its screenshots. Normal text sizes and the visual baselines are unchanged
(`layout.spec.ts`).

## Method notes

- 200% text on web is applied as the browser's text-size setting does: the root size doubles, and the
  app's type sizes are in rem, so they follow it. Page zoom at 200% gives the same layout as a window
  half as wide, which `layout.spec.ts` covers.
- The keyboard pass counts a native radio group as one Tab stop, leaves out controls inside closed
  `<details>`, and treats the date and time input's own fields as that one control. Firefox keeps the
  last control focused when Tab moves on to the browser itself; that counts as leaving the page.
