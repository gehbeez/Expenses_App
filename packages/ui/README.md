# @expense-planner/ui

Platform-free UI foundations shared by `apps/web` and `apps/mobile` (ADR-009: ui-tokens is
merged into ui). Plain TypeScript with ECMAScript types only; React, React Native, Next.js,
Expo and storage SDKs are banned here by the EP-004 lint boundary. Components live in the apps.

| Module          | What it holds                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tokens.ts`     | Light and dark colour tokens (ADR-012), spacing, radii, type scale, 48 dp touch target, wide-layout breakpoint, `contrastRatio` and the pairs that must meet WCAG AA. |
| `locale.ts`     | `en` / `ar`, direction, `Intl` locale (`ar-SA-u-nu-latn`: Western digits, ADR-011), `LanguagePreferenceStore` port and `planLanguageChange` (ADR-013). |
| `messages/`     | Typed English and Arabic catalog (`translate`). `en.ts` defines the keys; tests check that Arabic has the same keys and placeholders.                  |
| `amount.ts`     | `formatAmount`: the one amount formatter (EP-003a spike 4). Digits come from integer minor units, layout from `Intl.formatToParts`. `toIsolatedText` for React Native. |
| `navigation.ts` | Screen catalog S01–S20 with the delivering backlog item, the tab order (Home, Budget, Add, Wallets, More) and the More destinations.                 |

## Rules for screens

- Show amounts only through `formatAmount` (web: `<bdi>` per segment; mobile: `toIsolatedText`).
  Never render `Intl` output or a float directly.
- Use logical layout only: start/end, `margin-inline-*`, `flexDirection: 'row'` (mirrors in RTL).
- Income and expense always have a text label or sign besides the colour.
- Plural strings are not supported yet: Hermes lacks `Intl.PluralRules` (EP-003a), so the first
  screen that needs them raises the polyfill decision.

## Commands

```
pnpm --filter @expense-planner/ui typecheck
pnpm --filter @expense-planner/ui lint
pnpm --filter @expense-planner/ui test
```
