# Premium Fintech UI audit

Date: 2026-11-16. Branch `ep-088-foundation`. Spec: [PREMIUM_FINTECH_REDESIGN.md](PREMIUM_FINTECH_REDESIGN.md), section 2. Reference images: [references/](references/).

This audit covers the application as merged on `main` at `a20ad25`. It is the starting point for the redesign phases in [PREMIUM_FINTECH_IMPLEMENTATION_PLAN.md](PREMIUM_FINTECH_IMPLEMENTATION_PLAN.md).

## 1. Stack and UI architecture

| Layer | What it is | UI role |
|---|---|---|
| Monorepo | pnpm workspaces and Turborepo, TypeScript | |
| `apps/web` | Next.js 16, static export (`output: 'export'`), installable PWA (EP-031) | React components with plain CSS (`app/globals.css`, about 1,200 lines, logical properties only) |
| `apps/mobile` | Expo SDK 58, Expo Router, React Native 0.88 | React Native components with `StyleSheet` |
| `packages/ui` | Platform-free: tokens, amount formatter, messages (English and Arabic), navigation model, category style choices | The single source of colour, type, spacing, radius and touch target (ADR-012, ADR-035) |
| `packages/application`, `packages/domain` | Use cases and financial rules | Supply every figure a screen shows; no screen computes money (ADR-024) |

There is no UI framework or component library (ADR-035), and none is added by this redesign. Web reads tokens as CSS custom properties generated in `apps/web/src/theme.ts`. Android reads them with `useTheme()` (`apps/mobile/src/theme/useTheme.ts`).

**Themes.** Light, dark and system already exist (EP-024). Web sets `data-theme` on `<html>` before first paint; Android calls `Appearance.setColorScheme`. The choice is a device setting in the app registry. The redesign keeps this mechanism.

**Localization and direction.** A typed catalog of about 1,150 messages in English and Arabic (`packages/ui/src/messages`). Arabic uses Western digits (ADR-011). Web layout uses logical CSS properties only (ADR-013); Android rows follow `I18nManager`. Amounts render through `formatAmount` and `AmountText` only, with the number isolated left to right.

## 2. Current design limitations

Measured against the spec and the reference images:

1. **Palette.** Teal on grey (ADR-012). Nothing reads as premium: no hero card, no accent, flat 1 px borders everywhere and no elevation.
2. **Typography.** System fonts only, so Arabic and Latin differ by device. Titles are 20 px; there is no hero size for the main figure.
3. **Icons.** None. Navigation is text with a "+" glyph; S11 categories use emoji, and built-in categories store an icon name that has never been drawn (EP-007).
4. **Density.** Every list row and wallet is a full bordered card; controls are 48 px with wide padding. Screens feel long and repetitive.
5. **Charts.** Bars only, written per screen; no donut, no shared chart component.
6. **Desktop.** A 720 px column inside a sidebar layout (EP-072 D3), so desktop is a stretched phone.
7. **Components.** Financial rows, wallet cards and budget meters are written per screen on each platform (DESIGN-SYSTEM.md, "Partial").
8. **Android text.** Labels were bold (700) to avoid Android's faked semi-bold clipping words.

## 3. Screen inventory

20 screen IDs (S01 to S20), 18 delivered on web and Android; S18 (receipts) is not built. S21 to S27 are planned dashboards. Full list with routes: [SCREEN-INVENTORY.md](SCREEN-INVENTORY.md). The redesign coverage per screen is in [PREMIUM_FINTECH_SCREEN_INVENTORY.md](PREMIUM_FINTECH_SCREEN_INVENTORY.md).

Navigation today: bottom tabs Home, Budget, Add, Wallets, More on phones; the same items in a sidebar from 1,024 px on web. More holds Transactions (S03), Statistics (S10), Categories (S11), Templates (S12), People (S14), Debts (S15), Recurring (S20), Settings (S16) and Cloud and sync (S17).

Spec modules that **do not exist** in the app and are not built by the redesign: assets and asset expenses, shared ownership, gold and currency wallets as wallet types, reminders, attachments and receipt capture, price comparison. They are backlog items (EP-033, EP-042, EP-043, EP-045, EP-094 and others) with their own plans.

## 4. Reusable component inventory (before Phase 1)

| Web (`apps/web/src/components`) | Android (`apps/mobile/src/components`) |
|---|---|
| `AmountText`, `Button`, `LinkButton`, `Card`, `Field`, `SegmentedControl`, `ConfirmDialog`, `ScreenError`, `IncompleteNotice`, `AppShell` (navigation), `HomeScreen`, `MoreHub` | `AmountText`, `Button`, `Card`, `Field`, `CheckList`, `ChoiceList`, `CurrencyPicker`, `DateField`, `DateTimeField`, `AlertText`, `ScreenError`, `IncompleteNotice`, `BottomBar`, `Screen`, `HomeScreen`, `MoreHub`, `LanguageSwitch` |

Screen-level copies that the redesign should replace with shared components: transaction rows (S02, S03, S07), wallet cards (S06), budget meters (S08), S02 tiles and bars, S10 bars.

## 5. Proposed improvements

- Navy and gold tokens for both themes, contrast-checked; a navy balance card; one subtle elevation level.
- Readex Pro for Arabic and Latin, with real weight files on Android.
- One icon set (Lucide) for navigation, actions, wallet types and categories, mapped from the stored icon names without changing data.
- Shared presentational components on both platforms (list in [PREMIUM_FINTECH_COMPONENTS.md](PREMIUM_FINTECH_COMPONENTS.md)), then screens moved onto them phase by phase.
- Denser rows: transactions as compact rows inside one card, not a card each.
- A real desktop layout (Phase 2): wider grid, multi-column cards.

## 6. Technical dependencies

Approved by the owner on 2026-11-16 (DECISIONS.md):

| Package | Version | Platform | Why |
|---|---|---|---|
| `@fontsource/readex-pro` | 5.3.0 | Web | Readex Pro bundled with the build, offline |
| `@expo-google-fonts/readex-pro` | 0.4.1 | Android | Readex Pro font files |
| `expo-font` | 58.0.12 | Android | Embeds the fonts at build time (config plugin) |
| `lucide-react` | 1.62.0 | Web | Icon set |
| `lucide-react-native` | 1.62.0 | Android | Icon set |
| `react-native-svg` | 15.16.0 | Android | Draws Lucide icons and the donut chart |

`react-native-svg` and the embedded fonts are native changes: Android needs `prebuild:android` and a new build. No chart library is added; charts are SVG by hand (R5).

## 7. Tests and CI

- CI on every pull request: format check, catalog check, lint, typecheck, unit tests, and a Chromium web E2E job (visual baselines excluded).
- Unit tests: packages (Vitest) and Android (Jest with React Native Testing Library, 22 suites).
- Web E2E: 23 Playwright specs in Chromium, Firefox and WebKit, including layout guards (320 to 1,920 px, both languages), axe, 200% text and visual baselines (`layout.spec.ts-snapshots`).
- Android E2E: 46 Maestro flows on the `ep-spike` emulator against release builds.

The redesign changes how screens look, so the visual baselines must be regenerated on the owner's machine, and selectors that matched text glyphs (the "+" on Add) may need updates.

## 8. Ongoing work and risks

- No uncommitted work on `main`. Open items: EP-025 PR B waits for the owner's manual passes; the redesign was moved ahead of them (R2) so they run once on the final screens.
- **Risk: visual baselines.** Every screenshot baseline changes in Phase 1. They are regenerated only after the owner approves the look (R14).
- **Risk: Android text layout.** Readex Pro has different metrics from Roboto; labels may wrap differently. Maestro flows that find text are unaffected; screenshot checks are.
- **Risk: gold contrast.** Gold is not readable as text on light surfaces (2:1). Gold is used as a fill with navy text, and `accentText` (dark gold) where gold text is needed.
- **Compatibility:** no schema, ledger, calculation, sync or ID change. Stored category icons and colours are read, never rewritten.
