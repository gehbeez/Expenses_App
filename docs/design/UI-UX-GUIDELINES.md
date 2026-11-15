# UI and UX Guidelines

Date: 2026-11-05. Status: part of requirements baseline v1.0 (2026-11-05). These are the rules for new and changed screens. **Exists** means current code follows it; **Target** means it does not fully yet.

## Accessibility

**Target: WCAG 2.2 AA. No compliance is claimed.** Compliance can be stated only after EP-025's audit, with its evidence.

| Rule | Status |
|---|---|
| Text contrast at least 4.5:1, non-text at least 3:1 | **Exists,** by unit test for token pairs. Category colours are not covered |
| Colour is never the only signal | **Exists** for income, expense and selected options |
| Every control has a name; state is exposed | **Exists** on delivered screens by code review |
| Touch targets at least 48 px, never under 24 | **Exists** on delivered web and mobile controls checked by EP-069 |
| Full keyboard use, visible focus, skip link | **Exists on web** (EP-025): an automated pass on every screen, English and Arabic, in Chromium and Firefox, reaches every control once in document order with a visible focus and no trap (`apps/web/test/a11y.spec.ts`). WebKit skips links on Tab by default. A manual keyboard-only pass is part of the owner's Orca pass |
| Focus moves to the new heading on a step or route change | **Partial:** onboarding and filter sheet only |
| Errors are announced and linked to their field | **Exists** on delivered forms: announced on web and Android, `aria-invalid` on web, and focus moves to the first invalid field after a failed save (EP-071) |
| Content works at 200% text size | **Exists** (EP-025): web at 200% text from 320 to 1280 px with no sideways scroll or clipped text, every screen, both languages, three engines; Android at font scale 2.0 on every screen, both languages, reviewed from screenshots (`docs/ep-025/`). Defects found were fixed |
| Motion respects the reduced-motion setting | **Exists:** the app has no animations or transitions, so nothing to reduce |
| Tested with TalkBack, VoiceOver and a desktop screen reader | **Target:** the owner's manual passes (TalkBack, Orca with Firefox, VoiceOver with Safari on iPhone for the web app) follow EP-025 PR A (`docs/ep-025/manual-checklist.md`). VoiceOver on the native iOS app is EP-086 |

## Localization

- **Arabic RTL and English LTR on every screen.** **Exists** on delivered screens.
- **Logical layout only:** start and end, never left and right. **Exists,** and CSS comments and review enforce it.
- **Mirrored navigation.** The order follows the language. **Exists.** Directional icons will mirror, and the digits of an amount never reorder.
- **Money.** Always through `formatAmount`. The number runs left to right in its own isolate, the currency follows the locale, and Arabic uses Western digits (ADR-011). Amount inputs type left to right in both languages. **Exists.**
- **Dates** use the locale, Gregorian only in v1 (ADR-005). **Exists.**
- **Strings** only come from the typed catalog. **Exists.** Plurals need the polyfill decision.
- **Length.** Arabic and English differ in length, so layouts wrap and never truncate money. **Exists** since EP-069.

## UX states

Every screen and component specifies each state that applies.

| State | Rule | Today |
|---|---|---|
| Loading | Short text, `role="status"`. Keep the previous content when refreshing | **Exists** |
| Empty | Says what is missing and offers the next action | **Exists** on lists |
| Success | Show the result, for example the new balance. A short confirmation where nothing else changes | **Partial:** navigation only |
| Field error | Next to the field, saying how to fix it, focus moves to the first error | **Partial:** the message and its announcement exist. Forms report one problem at a time and focus does not move |
| Screen error | Says what happened, with a Retry action | **Target:** text only, G4 |
| Offline | Local work continues, so no blocking. A quiet indicator only where sync is on | **Target,** with EP-021 |
| Sync pending | Count of unsent changes and last sync time on S17 and a quiet status | **Target,** with EP-021 |
| Conflict | A visible banner on the record and in reports, and a way to resolve it (ADR-007, ADR-020). Conflicted amounts are clearly marked | **Target,** with EP-022 |
| Recovery | Reload after a tab conflict, update prompt when data is newer, restore from backup | **Partial:** reload and update prompts exist |
| Incomplete report | "This report may be incomplete", with a request to update (ADR-024) | **Target,** with EP-049 |

## Forms and financial input

- Label every field. Mark optional fields, not required ones. **Exists.**
- Validate on save and never lose what was typed. **Exists.** Show every problem at once. **Target:** forms report one at a time.
- An amount has more decimals than its currency allows: reject and explain, never round. **Exists.**
- One save, one posting: disable while saving, and use idempotency keys. **Exists.**
- Say the financial effect before anything hard to undo, such as a debt settlement or refund reversal. **Target,** with those modules.
- Destructive actions need a confirmation that names the thing and the result. **Partial:** the pattern differs, I2.

## Interaction patterns

- **Links navigate, buttons act.** Both meet the target size and use tokens. **Partial:** styles fixed by EP-069; S02 still differs by platform (I3).
- **One primary action per screen.** **Exists.**
- **Lists:** newest first, stable order, drill-down from every summary figure (ADR-024). **Exists** from S02.
- **Pickers:** short choices as a segmented control, long choices native on web and in a sheet on mobile. **Target:** I1.
- **Platform conventions:** native date pickers and system back. A custom control only where the platform has none. **Exists.**
- **Developer details such as screen ids never appear to users.** **Exists** since EP-069.

## Navigation architecture

**Exists:** five destinations in one logical order, a bottom bar below 1024 px and a sidebar above, with the same destinations on web and mobile.

```text
Home S02 ── See transactions S03 ── S05 ── S04
Budget S08 ── S09; card ── S03 filtered
Add S04 ── Add from template S12 ── S13
Wallets S06 ── S07 ── S03 filtered, adjust, transfer S04
More ── S10, S03, S11, S12, S16, S17
       Planned: S14, S15, S18, S20, S21 to S27
```

**Planned:** the More list grows from 6 to about 18 destinations once modules ship, so it needs grouping. **Target:** decided in the EP-050 plan with the dashboard list: group by Money, Planning, People and Assets, Tools.

**Main journeys:** first run (S01 to S02), add expense (S04 to S05), monthly check (S02 to S10), budget (S08 to S09), correct a mistake (S05 to S04), and later: refund (S05), recurring confirm (S20), sync conflict (S17).

## Customization

| Item | Status |
|---|---|
| Theme selection | **Target,** EP-024 |
| Language | **Exists** (temporary switch), S16 in EP-024 |
| Dashboard widgets, order, default period | **Target,** EP-053, only if confirmed |
| Display currency | **Partial:** base currency at onboarding, choice per report |

## Definition of done for a screen

A new or changed screen needs:
- token use only, and shared components where they exist
- English and Arabic, light and dark
- every applicable state
- no sideways scroll at 400 px
- amounts never clipped
- targets at size
- axe clean on web, plus the mobile checks once they exist
- screen id and test ids recorded in [SCREEN-INVENTORY.md](SCREEN-INVENTORY.md)
