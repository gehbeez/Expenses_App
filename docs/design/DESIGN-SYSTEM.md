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
4. **Money is always readable.** An amount never clips, wraps mid-number or relies on colour alone. **Partial:** see D1.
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

**Proposed additions:** in R1, `link` and `disabled`, and the category palette added to the contrast tests. In R2, `info`, `danger` (so errors stop borrowing `expense`) and `overlay`.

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
| System preference | **Exists** | The only mode today |
| Manual choice | **Proposed** | In S16, EP-024; ADR-012 already allows it |

## Core components

| Component | Web today | Mobile today | Target |
|---|---|---|---|
| Button | CSS classes | `Button` | **Partial.** Primary, secondary, danger, link; web component |
| Text input | CSS class | `Field` | **Partial.** `Field` on both, with label, hint and error |
| Dropdown or picker | Native `<select>` | `ChoiceList`, `CurrencyPicker` | **Partial.** `Select`: native on web, sheet on mobile |
| Checkbox and list | Native, `.check`, with a full-height row | `CheckList` | **Exists.** Keep |
| Segmented control | `.segment` (defect D2) | Styles per screen | **Partial.** `SegmentedControl` on both |
| Date and time | Native input | `DateField`, `DateTimeField` | **Exists.** Native on both |
| Card | CSS class | `Card` | **Partial.** `Card` on both |
| Dialog | Three patterns | `Alert.alert` | **Proposed.** One confirm pattern per platform |
| Bottom sheet | Inline section | Inline section | **Proposed** |
| Tabs | None | None | **Proposed,** only when a screen needs them |
| Table | None | None | **Proposed.** Web table, with a mobile list form, for dashboards |
| Navigation | `AppShell` | `BottomBar`, tabs | **Exists** |
| Notification or banner | None | None | **Proposed.** `Banner` for warnings, offline and conflict; a short confirmation for success |
| Screen frame | `.screen` | `Screen` | **Partial.** Shared header layout |

## Financial components

| Component | Today | Target |
|---|---|---|
| `AmountText` | **Exists** on both; the single way to show money | Keep. Add a rule that its container wraps or stacks, fixing D1 |
| `CurrencyInput` | **Partial.** Amount fields with a preview, written per screen | One component, with decimals from the currency and an isolated left-to-right number |
| `WalletCard` | **Partial.** Written per platform | Name, type, balance, status; "Amount owed" for credit (ADR-026) |
| `TransactionRow` | **Partial.** Written per screen | Type, amount, category, wallet, date, voided and refunded states |
| `CategoryPicker` | **Partial.** Main then sub in S04 | Shared, two-level, with archived handling (ADR-017) |
| Recurrence controls | **Proposed,** EP-018 | Schedule, end, mode, status |
| `KpiCard` | **Partial.** S02 tiles (defect D1) | Typed view data (ADR-024), EP-050 |
| Charts | **Partial.** Bars on both, written per screen | Bars with text values, EP-050. No chart library without approval |
| Filters | **Partial.** S19 sheet | `FilterSpec`, EP-052 |
| `BudgetMeter` | **Partial.** S08 | Text and meter, stops at 0% for display (ADR-025) |
| Refund, attachment, debt and asset rows | **Proposed** | With their modules |

The system must support all planned modules. Each new module reuses these components and adds only what is specific to it, as ADR-024 requires for dashboards.

## Layouts

| Class | Width | Today | Target |
|---|---|---|---|
| Compact (phone) | Below 600 | **Exists,** with D1 and D3 | One column, bottom bar |
| Medium (tablet) | 600 to 1023 | **Partial:** phone layout stretched | Bottom bar or rail, two-column cards |
| Wide (desktop) | 1024 and up | **Partial:** sidebar with a fixed narrow column | Sidebar, grid for dashboards, tables |

No page may scroll sideways. Only tables may scroll inside their own container. Values are proposed for EP-072.

## Where it lives

| Layer | Holds | Status |
|---|---|---|
| `packages/ui` | Tokens, formatter, messages, navigation model, component contracts | **Partial;** no React or React Native here (lint rule) |
| `apps/web/src/components` | Web components | **Proposed** |
| `apps/mobile/src/components` | Mobile components | **Exists,** to extend |

Sharing code between web and mobile through React Native Web or a framework was not chosen; see ADR-035.
