# Design System

Date: 2026-11-05. Status: direction accepted in ADR-035 (2026-11-05). Components marked Proposed are not built.

Each item is marked:
- **Exists:** in merged code today.
- **Partial:** part of it exists.
- **Proposed:** not built, for approval.

This document changes no screen. The current look stays; the proposal adds to it. The owner limited work before cloud sync to essential R1 needs; the [gap analysis](UI-UX-GAP-ANALYSIS.md) classifies each deliverable as R1 Required, R1 Optional or R2. See the [gap analysis](UI-UX-GAP-ANALYSIS.md) for defects.

## Principles

1. **Tokens first.** Every colour, size and spacing value comes from `packages/ui`. **Exists.**
2. **One specification, two implementations.** A component has one written contract, and is built natively for web and for React Native. **Proposed.**
3. **No new UI framework** without approval. **Exists today, and stays.**
4. **Money is always readable.** An amount never clips, wraps mid-number or relies on colour alone. **Exists** since EP-069.
5. **Platform conventions win for interaction, tokens for look.** Date pickers and other system controls stay native, while colour, type and spacing stay consistent.

## Foundations

### Colour: Exists

Source: [tokens.ts](../../packages/ui/src/tokens.ts). Text pairs are checked by a unit test against WCAG 2.2 AA contrast values.

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` | #F6F7F9 | #0E1116 | Page |
| `surface` | #FFFFFF | #171B22 | Cards, inputs |
| `surfaceAlt` | #ECEFF3 | #21262F | Unselected controls |
| `text` | #151A21 | #E8EBF0 | Main text |
| `textMuted` | #4A5361 | #A9B2BF | Secondary text |
| `border` | #C8CFD9 | #3A424F | Borders |
| `primary` | #0E6A62 | #5FC9BC | Primary action, selection |
| `onPrimary` | #FFFFFF | #062B27 | Text on primary |
| `income` | #1A6B39 | #6FD293 | Income, with a label |
| `expense` | #B3261E | #FF8F86 | Expense, with a label, and errors |
| `warning` | #875200 | #F2BA4E | Warnings |
| `focus` | #1D4ED8 | #8DB6FF | Focus ring |
| `link` | #1A56C4 | #8DB6FF | Links (EP-070), at least 4.5:1 |
| `disabled` | #757E8A | #7D8794 | Disabled text and borders (EP-070), at least 3:1 |

`link` and `disabled` were added by EP-070 and are in the contrast tests. Disabled controls use the `disabled` token instead of opacity. **Category colours** keep their stored values (EP-070, D1): some are under 3:1 on a surface, so every swatch has a 1 px outline in the `text` colour (`CATEGORY_SWATCH_OUTLINE`), which the contrast test checks, and the colour's name is always in the label. **Proposed for R2:** `info`, `danger` (so errors stop borrowing `expense`) and `overlay`.

### Typography: Exists

System fonts only (ADR-012).

| Token | Size / line height | Use |
|---|---|---|
| `caption` | 12 / 16 | Metadata |
| `label` | 14 / 20 | Field labels, buttons |
| `body` | 15 / 22 | Text |
| `title` | 20 / 28 | Screen titles |
| `amount` | 24 / 32 | Main amounts |

**Proposed:** a `display` size for headline KPIs and a `subtitle` size, only if EP-050 needs them; tabular figures in amount columns.

### Spacing, radius and targets: Exists

Spacing: `xs` 4, `sm` 8, `md` 12, `lg` 16, `xl` 24, `xxl` 32. Radius: `sm` 6, `md` 10, `lg` 16, `pill` 999. Touch target: 48. Wide layout from 1024 px.

### Elevation and borders: Partial

The design uses 1 px borders and no shadows on any platform, which is consistent and works in both themes. **Proposed:** keep this, add a border-width token, and allow one overlay level for dialogs and sheets.

### Iconography: Partial

Navigation is text with one "+" glyph. Categories use 16 emoji with spoken names. **Proposed (EP-073):** one icon set for navigation, actions and built-in categories, drawn as SVG on both platforms. Icons always have a text label or spoken name, and directional icons mirror in Arabic. A new dependency needs approval.

## Themes

| Mode | Status | Notes |
|---|---|---|
| Light | **Exists** | |
| Dark | **Exists** | CSS media query on web, `useColorScheme` on mobile |
| System preference | **Exists** | The default |
| Manual choice | **Built, in review** (Batch 4) | S16, EP-024. Web: `data-theme` on `<html>`, set before first paint from the app registry; the dark tokens apply under `[data-theme="dark"]` and under the media query unless `[data-theme="light"]`. Android: `Appearance.setColorScheme`, so every `useColorScheme` follows it |

## Core components

| Component | Web today | Mobile today | Target |
|---|---|---|---|
| Button | `Button`, `LinkButton` (EP-070) | `Button` | **Partial.** Primary and secondary on both; danger later |
| Text input | `Field` (EP-070) | `Field` | **Partial.** `Field` on both; web screens move to it when next touched |
| Dropdown or picker | Native `<select>` | `ChoiceList`, `CurrencyPicker` | **Partial.** `Select`: native on web, sheet on mobile |
| Checkbox and list | Native, `.check`, with a full-height row | `CheckList` | **Exists.** Keep |
| Segmented control | `SegmentedControl` (EP-070) | Styles per screen | **Partial.** Web component; mobile in EP-074 |
| Date and time | Native input | `DateField`, `DateTimeField` | **Exists.** Native on both |
| Card | `Card` (EP-070) | `Card` | **Exists** on both |
| Dialog | `ConfirmDialog` on `<dialog>` (EP-071); inline confirm cards on S05 and S07 | `Alert.alert` (D2) | **Partial.** No `window.confirm` remains |
| Bottom sheet | Inline section | Inline section | **Proposed** |
| Tabs | None | None | **Proposed,** only when a screen needs them |
| Table | None | None | **Proposed.** Web table, with a mobile list form, for dashboards |
| Navigation | `AppShell` | `BottomBar`, tabs | **Exists** |
| Notification or banner | None | None | **Proposed.** `Banner` for warnings, offline and conflict; a short confirmation for success |
| Screen error | `ScreenError` (EP-071) | `ScreenError` (EP-071) | **Exists.** Message and Retry |
| Screen frame | `.screen` | `Screen` | **Partial.** Shared header layout |

## Financial components

| Component | Today | Target |
|---|---|---|
| `AmountText` | **Exists** on both; the single way to show money | Keep. Its container wraps or stacks (EP-069) |
| `CurrencyInput` | **Partial.** Amount fields with a preview, written per screen | One component, with decimals from the currency and an isolated left-to-right number |
| `WalletCard` | **Partial.** Written per platform | Name, type, balance, status; "Amount owed" for credit (ADR-026) |
| `TransactionRow` | **Partial.** Written per screen | Type, amount, category, wallet, date, voided and refunded states |
| `CategoryPicker` | **Partial.** Main then sub in S04 | Shared, two-level, with archived handling (ADR-017) |
| Recurrence controls | **Proposed,** EP-018 | Schedule, end, mode, status |
| `KpiCard` | **Partial.** S02 tiles; Batch 3 (PR #43) adds `Fact`, a labelled figure in the Balances and Savings widgets | Typed view data (ADR-024), EP-050 |
| Dashboard widgets | **Partial,** Batch 3 (PR #43): a registry in `packages/application/src/widgets.ts` (tiles, priorities, categories, trend, balances, savings, budgetsMonth); each platform renders an id with its own component (`apps/web/src/dashboard/widgets.tsx`, `apps/mobile/src/components/HomeScreen.tsx`); a widget with no data is not shown | Shared widget contracts for every dashboard, EP-053 onward |
| Incomplete-report notice | **Exists** on both, Batch 3 (PR #43): S02, S08, S10, not dismissible | Keep (ADR-022, INV-D17) |
| Charts | **Partial.** Bars on both, written per screen | Bars with text values, EP-050. No chart library without approval |
| Filters | **Partial.** S19 sheet; Batch 3 (PR #43) adds the currency facet | `FilterSpec`, EP-052 |
| `BudgetMeter` | **Partial.** S08 | Text and meter, stops at 0% for display (ADR-025) |
| Refund, attachment, debt and asset rows | **Proposed** | With their modules |

The system must support all planned modules. Each new module reuses these components and adds only what is specific to it, as ADR-024 requires for dashboards.

## Layouts

| Class | Width | Today | Target |
|---|---|---|---|
| Compact (phone) | Below 600 | **Exists** | One column, bottom bar |
| Medium (tablet) | 600 to 1023 | **Partial:** phone layout, guarded at 600, 768 and 800 px (EP-072) | Bottom bar or rail, two-column cards (EP-074) |
| Wide (desktop) | 1024 and up | **Partial:** sidebar and a 720 px column (EP-072, D3), guarded up to 1920 px | Sidebar, grid for dashboards, tables (EP-050, EP-074) |

No page may scroll sideways. Only tables may scroll inside their own container. `layout.spec.ts` checks 320, 375, 400, 600, 768, 800, 1024, 1280, 1440 and 1920 px in both languages: no sideways scroll, no amount outside its card, and every control at least 24 by 24 px (a checkbox counts with its label).

## Where it lives

| Layer | Holds | Status |
|---|---|---|
| `packages/ui` | Tokens, formatter, messages, navigation model, component contracts | **Partial;** no React or React Native here (lint rule) |
| `apps/web/src/components` | Web components | **Partial** (EP-070, EP-071) |
| `apps/mobile/src/components` | Mobile components | **Exists,** to extend |

Sharing code between web and mobile through React Native Web or a framework was not chosen; see ADR-035.

## Component contracts (EP-070, EP-071)

Each contract holds on web and, where the component exists there, on Android. Screens move to these components when they are next changed (ADR-035: no big-bang rewrite).

**AmountText.** The only way to show money. The number runs left to right in its own isolate, inside a box that takes the interface direction. Its container must let it wrap or stack: never a fixed width, never `white-space: nowrap` on the card, never `overflow: hidden` on an amount. The EP-069 guards check that no amount leaves its `.card`, `.wallet-card`, `.fact` or `.tile`.

**Button, LinkButton (web).** `kind` is `primary` or `secondary`; at least 48 px high. `busy` disables the button and sets `aria-busy`, so a second press cannot repeat a command. Disabled uses the `disabled` token. `LinkButton` navigates and never runs a command. RTL: logical padding only.

**Field (web).** A visible `<label>`, an optional hint and error, and a control given `id`, `aria-describedby` (hint and error) and `aria-invalid` while an error shows. The error has `role="alert"`.

**SegmentedControl (web).** A `radiogroup` of two to five short choices, each a `radio` with `aria-checked`. The selected choice shows a check mark and weight as well as colour (EP-069, D2). Every choice stays in the tab order; arrow keys also move and select, mirrored in Arabic. A disabled choice is dashed, in the `disabled` token. Tabs between views use `tablist` instead.

**Card.** A surface with an optional `h2` title; it holds no actions of its own.

**ScreenError.** Shown when a screen's data cannot load: the message (announced; `role="alert"` on web, `announceForAccessibility` on Android) and a Retry button that reloads only that screen's data and writes nothing.

**ConfirmDialog (web).** Replaces `window.confirm`. A native modal `<dialog>` with `role="alertdialog"`, named by its message; it is open while rendered. The page behind is inert, so focus cannot reach it; Tab may leave only for the browser's own controls. Focus starts on Cancel, Escape and Cancel cancel, and focus returns to the opening control, or to its menu button when the menu has closed. On Android, `Alert.alert` stays (D2).

**Focus on errors.** After a failed save, web forms move focus to the first field with `aria-invalid="true"`; a problem with no field leaves focus where it is and is announced. On Android, field and form errors (`Field`, `AlertText`, `ErrorText`) are announced to TalkBack when they appear.

**Error pages (web).** `app/error.tsx` (a screen that failed to render, with Retry and Home), `app/global-error.tsx` (the root layout failed; reads the saved language itself) and `app/not-found.tsx`, all in English and Arabic.
