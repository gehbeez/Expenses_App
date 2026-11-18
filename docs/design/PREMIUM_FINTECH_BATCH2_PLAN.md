# Premium Fintech Batch 2 plan: Settings, remaining screens and motion

Status: approved by the owner on 2026-11-18, with B2-1 to B2-5 as recommended. Built and merged as PR #67 (2026-11-18).

Batch 2 is the last batch of the redesign (DECISIONS.md, "Redesign batching", 2026-11-17): the rest of EP-093, the rest of EP-098 and EP-099, in one PR. Rules from the Phase 2 plan, section 2, apply: no feature, field, route, schema, ledger, calculation or sync change; no new dependency; English and Arabic, light and dark, phone and desktop; 48 px targets.

## 1. Scope

### 1.1 Settings as a grouped list (S16, EP-093 rest)

S16 becomes one page of grouped rows (icon, label, current value, chevron), as spec section 5.7:

| Group | Rows |
|---|---|
| General | Language, Theme, Base currency, Exchange rates (existing sub-page) |
| Financial preferences | Start of week, Budget warning threshold, Include balance-excluded entries |
| Data and privacy | App lock, Cloud and sync (S17), Export and import (CSV), Backup and restore, Storage (web only), Install the app (web, Chromium only), Privacy, Reset data |

- Date and number formats are not shown: left out of R1 (Batch 4, D6), and the spec says to show only supported settings.
- Sub-pages are new routes beside the existing ones (web `/more/settings/<name>/`, Android `more/settings-<name>`); `/more/settings/` and the rates route stay where they are.
- Every card on S16 today moves to a row or a sub-page; none is removed. Reset data stays behind its checkbox and Erase.

### 1.2 Remaining screens (EP-098 rest)

Moved to the shared components (cards, `TransactionListItem`, summary cards, compact buttons, segmented controls, selectors, `EmptyState`):

- S01 Welcome and its steps (profile, first wallet, web storage notice, restore).
- S05 Transaction details, and the refund form. S05 is not in EP-098's list, but R13 covers the whole app.
- S11 Categories: keeps the EP-083 compact tree and its row menu; only the look changes.
- S12 Templates and S13 Edit template.
- S14 People, person detail and edit; S15 Debts, debt detail, edit and payment.
- S17 Cloud and sync, with its review list.
- S20 Recurring: list, Upcoming, rule detail and rule editor.
- The lock screen, and the More hub.

### 1.3 Empty states and the Android button label (EP-093 rest)

- An empty list shows `EmptyState` with one action: S06 (Add wallet), S08 (Create budget), S12 (New template), S14 (Add person), S15 (Add debt), S20 (New rule), S03 with no transactions (Add transaction). The S17 review list says there is nothing to review, with no action.
- The Android button whose label wraps (roadmap, EP-093): I will find it in the screenshot pass and fix it by the tab-label rule: a label never breaks or is cut inside a word.

### 1.4 Motion and feedback (EP-099)

- 150 to 250 ms: pressed states, sheets and dialogs opening, bars and the donut filling on first show, wrong PIN shake (with the existing message).
- A short "Saved" message (new shared `Toast`, web and Android) after a successful save on S04, the refund form, S09, S13, the S20 editor, the wallet forms and the people and debt forms. It shows on the screen the save returns to, is announced (`role="status"` on web, `announceForAccessibility` on Android), leaves after about 3 s, and never holds up the save or the navigation.
- Web: CSS only. Android: React Native's built-in `Animated`; `react-native-reanimated` stays excluded (DECISIONS, EP-008).
- Off when the device asks for reduced motion (`prefers-reduced-motion`; Android `AccessibilityInfo.isReduceMotionEnabled`). The Toast still shows, without movement.

## 2. Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| B2-1 | One PR for all of Batch 2, as agreed for batching, or two (screens and Settings, then motion) | One PR, as agreed, committed by screen group; I stop and report if it grows past what you can review |
| B2-2 | On the Settings list, short choices (language, theme, start of week, the balance-excluded switch) stay inline in their group; longer flows (rates, app lock, CSV, backup and restore, storage, reset) open sub-pages | Yes: fewer taps for one-tap settings, sub-pages only where there is a flow |
| B2-3 | S13, the S20 rule editor and the refund form use the category and wallet pickers (as S04 and S09), instead of their lists | Yes: the same controls everywhere; the test helpers already exist |
| B2-4 | "Saved" message on the saves listed in 1.4 only; settings changes and deletes get none (a setting shows its new value at once, and a delete already confirms) | Yes |
| B2-5 | No page-to-page transitions on web (the View Transitions API is not in every ADR-010 browser); Android keeps its native screen transitions | Yes |

## 3. Acceptance criteria

- Every setting on today's S16 can still be reached and changed, in English and Arabic, on web and Android (a new test walks the grouped list and each sub-page).
- Every remaining screen uses the shared components; every field and action stays; existing tests pass with updated selectors (EP-098 done-when).
- AT-05 passes; no screen scrolls sideways at the tested widths; 200% text passes on web and Android with no label broken inside a word.
- With reduced motion on, no element animates (web test with `reducedMotion: 'reduce'`; Android unit test); no animation delays a save or a navigation (EP-099 done-when).
- The Toast is announced and keeps no focus.

## 4. Tests and commands

- During the batch: the affected web specs (settings, backup, data, app-lock, sync, recurring, templates, people, debts, categories, onboarding, refunds, layout, a11y) in three browsers, and the affected Maestro flows.
- At the end, once: `pnpm build` then the full web E2E in Chromium, Firefox and WebKit; the full Maestro suite on the release APK; `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- Screenshots of every changed screen in English and Arabic, light and dark, phone and desktop, plus 200% text; visual baselines updated only after you approve the look.
- New: settings reachability (web spec and Maestro flow), reduced motion (web spec, Android unit test), Toast (web and Android unit tests).

## 5. Risks

- **Size.** About a dozen web screens and their Android twins: the biggest batch so far. Commits go by screen group so each can be read alone.
- **Settings tests.** Many specs and flows open a card on S16; moving cards to sub-pages changes them all. One shared helper per platform (`openSetting`) is updated once.
- **Animation on Android.** `Animated` runs on the JS thread without the native driver for some properties; only transform and opacity are animated, with `useNativeDriver`.
- **Emulator.** Long Maestro runs are started with the emulator detached (`setsid`), with a device check before each flow.

## 6. Afterwards

At merge: EP-093, EP-098 and EP-099 Done, catalog update, and the redesign is complete. Then release readiness when you are ready: EP-025 PR B (manual screen-reader passes, the Xiaomi run), EP-023, EP-026, EP-086.
