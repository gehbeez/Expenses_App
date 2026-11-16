# Premium Fintech design system

Date: 2026-11-16. Status: Phase 1 on `main` (PR #60); [ADR-040](../adr/ADR-040.md) accepted. Source of every value: [packages/ui/src/tokens.ts](../../packages/ui/src/tokens.ts) and [icons.ts](../../packages/ui/src/icons.ts). This document replaces the colour and type sections of [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) once ADR-040 is accepted; that document's component contracts and layout rules still hold.

Direction: modern private banking. Navy carries trust, gold marks what matters, and the money is the largest thing on a screen.

## Colour

Text pairs are checked by `packages/ui/test/tokens.test.ts` at 4.5:1 on background, surface and elevated surface in both themes; category tints and chart colours at 3:1 (`icons.test.ts`).

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` | #FAF9F6 | #071221 | Page |
| `surface` | #FFFFFF | #101F33 | Cards, inputs, navigation |
| `surfaceAlt` | #F2F4F7 | #182A40 | Elevated surface: unselected controls, tracks |
| `text` | #101828 | #F8FAFC | Primary text |
| `textMuted` | #596275 | #A8B4C5 | Secondary text |
| `border` | #D0D5DD | #3A4D66 | Borders, dividers |
| `primary` | #0B1730 | #D4AF37 | Brand: navy in light, gold in dark (spec 3.1) |
| `onPrimary` | #FFFFFF | #071221 | On `primary` |
| `income` | #0E7A4C | #35C98A | Income, with a sign or label |
| `expense` | #C42020 | #FF7676 | Expense and errors |
| `warning` | #9A5800 | #FBBF24 | Warnings, budget approaching |
| `focus` | #0B1730 | #E5BD60 | Focus ring |
| `link` | #7D5F0E | #E5BD60 | Links ("See all") |
| `disabled` | #7E8796 | #7C8BA0 | Disabled text and borders (3:1) |
| `accent` | #D4AF37 | #D4AF37 | Gold fill: primary buttons, Add, selected controls |
| `onAccent` | #0B1730 | #071221 | On gold (8.5:1 light, 8.9:1 dark) |
| `accentText` | #7D5F0E | #E5BD60 | Gold that is readable as text |
| `accentSoft` | #F7EFD6 | #2B2A22 | Gold tint behind selected navigation and chips |
| `hero` | #0B1730 | #14263D | The balance card |
| `onHero` | #F8FAFC | #F8FAFC | Text on the balance card |
| `onHeroMuted` | #C2CBDA | #B3BFD0 | Labels on the balance card |
| `heroAccent` | #E5BD60 | #E5BD60 | Gold on the balance card |
| `incomeSoft` | #E6F4EC | #12352A | Income badge |
| `expenseSoft` | #FCE9E9 | #3A1D24 | Expense badge |
| `warningSoft` | #FDF1DC | #3A2E12 | Warning badge |
| `shadow` | #0B1730 | #000000 | Card shadow, at low opacity |

**Changes from the spec's base palette**, all for WCAG AA as text: light income #159A63 → #0E7A4C (3.6 → 5.4:1 on white), expense #DC2626 → #C42020 (fails on the elevated surface), warning #D97706 → #9A5800 (3.2 → 5.6:1), secondary text #667085 → #596275 (fails on the elevated surface); dark expense #FF6868 → #FF7676; light border #E5E7EB → #D0D5DD so controls stay visible. Gold (#D4AF37) is 2:1 on white, so in light it is never text: it is a fill with navy text, and `accentText` is the readable gold.

**Gold rules (spec 3.2).** Gold is for the primary action on a screen, the Add button, the selected navigation item and selected controls, the current bar of a trend, and the balance card's icon. Nothing else. No gradients, no glow.

### Category tints

**Decided 2026-11-16 (ADR-040, point 5), built in Phase 2:** a category is drawn in its S11 colour everywhere, each S11 colour having a designed light and dark badge tint, icon colour and chart colour. Without a colour it uses its main category's colour, then a tint from its icon. Phase 1 has the icon tints only: eight per theme (gold, blue, violet, green, rose, teal, orange, slate), with the icon at 3:1 or more on its tint. Stored colours are never changed.

### Chart colours

Light: #B08A1C, #1E3A8A, #3B82F6, #7C3AED, #0E7A4C, #C2410C, #7E8796. Dark: #E5BD60, #7FA6FF, #4FB3F6, #B69CFF, #35C98A, #FF9F5A, #8C99AD. Gold leads; the last is "Other". Every chart has its values in text beside it or in a hidden table.

## Typography

Readex Pro, one family for Arabic and Latin (ADR-040). Web: `@fontsource/readex-pro` weights 400 to 700, bundled, with system fonts as fallback. Android: the four weight files embedded at build time; `apps/mobile/src/components/Text.tsx` maps `fontWeight` to the family of that weight, so Android never fakes a bold. Amounts use tabular figures. Sizes scale with the device's text size.

| Token | Size / line height | Use |
|---|---|---|
| `caption` | 12 / 16 | Meta lines, chart labels |
| `label` | 14 / 20 | Field labels, buttons, legends |
| `body` | 15 / 22 | Text, row titles |
| `cardTitle` | 16 / 22 | Card titles |
| `section` | 18 / 26 | Section titles, empty states |
| `title` | 24 / 32 | Screen titles |
| `amount` | 24 / 32 | Main amounts |
| `hero` | 36 / 44 | The balance card's figure |

Weights: 400 text, 500 secondary emphasis, 600 titles, buttons and amounts, 700 rarely.

## Spacing, radius, elevation, targets

- Spacing: 4, 8, 12, 16, 24, 32 (`xs` to `xxl`).
- Radius: `sm` 8, `md` 12 (inputs, buttons), `lg` 16 (cards), `xl` 20 (balance card), `pill`.
- Elevation: one level, `0 4px 16px` shadow at 6% (light) or 30% (dark); Android `elevation: 1`. Cards keep a 1 px border, so they read in both themes.
- Touch targets: 48 × 48 (owner, 2026-11-16). Controls stay visually compact: a button may be drawn 40 px high, an icon button smaller, inside a 48 target.

## Icons

Lucide outline icons, 1.8 stroke. `packages/ui/src/icons.ts` names every icon the app uses (navigation, actions, wallet types, categories) and maps built-in categories' stored icon names and S11's emoji to them. Icons are decorative beside a label, or carry a spoken name when alone. Back, forward, list and transfer mirror in Arabic; others never do.

## Themes

Light, dark and system, as today (EP-024): the choice is a device setting. Web applies it before first paint through `data-theme`; Android through `Appearance.setColorScheme`. Every component reads tokens, so dialogs, charts, badges and validation states follow the theme. Tints and chart colours are drawn per theme, not inverted.

## Direction

Layout uses logical properties (web) and direction-following rows (Android), so Arabic mirrors without separate layouts. Amounts are isolated left to right inside a right-to-left line, so digits never reverse (ADR-011, EP-003a). Negative amounts keep the minus sign with the number.

## Layout

- Phone: one column, bottom navigation with icons, gold Add in the centre.
- Wide web (1,024 px and up): sidebar navigation. The 720 px column stays until Phase 2 redesigns each screen with a wider grid (ADR-040, point 7).
