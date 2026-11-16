# Roadmap: redesign, new features and release readiness

Date: 2026-11-15. Status: **approved by the product owner on 2026-11-15, with R1 to R15 as
recommended** (DECISIONS.md). The items are in BACKLOG.md, backlog.csv and the Master Feature
Catalog (version 1.5). Each batch still gets its own plan, approved before coding.

ADR-040 and ADR-041 are written with their plans.

## 1. Why

The owner asked for a rating of the app and for recommendations (2026-11-15). Summary of the
rating: money accuracy, offline use, privacy and Arabic are strong; look and feel, speed of entry
and release readiness are the weak areas. The owner agreed with the redesign direction, on the
understanding that no feature is removed and no data, balance, sync or report changes.

## 2. Proposed order

| Step | Content | Items | Release |
|---|---|---|---|
| A | Finish the app lock: full web E2E run, PR, merge | EP-029 | R2 item, already built |
| B | Redesign: visual design step, ADR-040, then the whole app in five PRs | EP-088 to EP-093, EP-098, EP-099, EP-073 | Owner decides: R1 or R2 (R1) |
| C | Bill photos on a transaction | EP-094 (first part of EP-017) | R2 |
| D | Reminders, then savings goals | EP-033, EP-095 | R2 |
| E | Backup to the user's own Drive, Excel export, Hijri dates, Android widget | EP-067, EP-066, EP-096, EP-097 | R2 |
| F | Release readiness | EP-025 PR B, EP-023, EP-026, EP-086 | R1 |
| Later | Assets, gold, net worth, tags and events, as already planned | EP-039, EP-042 to EP-044 | R2 |

Step F does not wait for B to E: the phone run, the screen-reader passes and the first cloud
project can happen whenever the owner is ready. If the redesign is in R1, the manual passes should
come after it, or they are done twice.

## 3. Step B: redesign

### ADR-040 (to propose): visual redesign
It would supersede, in part:
- **ADR-012:** "system fonts on every platform in R1" becomes one bundled font with Arabic and
  Latin. The rest stays: the app's own design, light and dark themes, AA contrast, and income and
  expense never shown by colour alone. The redesign uses layout patterns common to this kind of
  app; it copies no other app's colours, icons, artwork or screens.
- **ADR-035:** "no redesign" and "screens migrate only when touched" are lifted for the screens
  listed below. "No new UI framework" stays. Tokens stay in `packages/ui`, components stay native
  on each platform, and `AmountText` stays the only way to show money.
- **DECISIONS.md, 2026-11-07, D3:** the 720 px column may widen on desktop.

### Items

- **EP-088 Redesign foundation.** New tokens (surfaces, shadows, larger numeric type, category
  colours), one icon set (takes over EP-073), one font, and the shared components the screens
  need: icon badge, hero card, wallet card, transaction row, progress bar, bottom sheet, toast.
  **Done when:** the components exist on web and Android with contracts in DESIGN-SYSTEM.md;
  contrast tests pass in both themes; icons have spoken names and mirror in Arabic; existing
  screens are unchanged.
- **EP-089 Home (S02).** A balance card (total, with this period's income and expenses), a row of
  wallet cards, the latest transactions, budgets this month, then the existing indicators.
  **Done when:** every figure equals today's S02 figure for the same data; a widget with no data
  is not shown; the Getting started checklist still works.
- **EP-090 Add transaction (S04).** A large amount first, a grid of category icons where a main
  category opens its subcategories, wallet and date in view, and the other fields under "More
  details". **Done when:** every field of today's S04 can still be set; saved records are
  identical to today's; AT-01, AT-02 and AT-06 pass; an expense with a category takes at most
  4 taps after the amount.
- **EP-091 Transactions tab and rows (S03).** Tabs become Home, Transactions, Add, Budgets, More;
  Wallets move to Home and stay reachable as a full list. Rows show an icon, category, note and a
  signed, coloured amount. **Done when:** filters, search, day totals and drill-downs work as
  today; every existing route still opens.
- **EP-092 Charts.** A donut for spending by category and bars for the trend, on S02 and S10.
  **Done when:** each chart's numbers equal the table beside it; every chart has a text
  alternative; charts never show a currency mix.
- **EP-093 Settings, budgets and polish.** S16 as a grouped list with sub-pages; S08 with thicker
  progress bars and "left to spend"; a short "Saved" message; empty states with one action; the
  Android button whose label wraps. **Done when:** every setting is still reachable; AT-05 passes;
  no screen scrolls sideways at the tested widths.

- **EP-098 Remaining screens.** Onboarding (S01), wallet list and detail (S06, S07), budget
  editor (S09), categories (S11), templates (S12, S13), people and debts (S14, S15), cloud and
  sync with the review list (S17), recurring (S20), and the lock screen move to the new
  components and style, so no screen keeps the old look. **Done when:** every screen in
  docs/design/SCREEN-INVENTORY.md uses the shared components; each screen's existing tests pass
  with updated selectors; no feature or field is lost.
- **EP-099 Motion and feedback.** Screen transitions, a pressed state on every control, progress
  bars and charts that fill once, a "Saved" message, and a gentle shake on a wrong PIN. Short
  (150 to 250 ms) and never blocking input. **Done when:** every animation is off when the device
  or browser asks for reduced motion; no animation delays a save or a navigation; nothing moves
  while a screen reader is reading it.

### Visual quality bar
Look and feel was the lowest score in the rating, so it gets its own rules. They apply to every
redesign PR, as well as each item's "done when".
- **A style guide before code** (in docs/design/, approved by the owner): colour palette for both
  themes with the category colours, type scale with the Arabic and Latin font, spacing and radius
  scale, shadows, icon style, chart style, motion rules, and the tone of empty states.
- **One look everywhere:** a screen uses only tokens and shared components; no colour, size or
  spacing value written in a screen.
- **Money first:** the main figure of a screen is the largest thing on it; amounts align at the
  end edge and use tabular digits.
- **Both languages and both themes are designed, not derived:** Arabic and dark mode are drawn in
  the mockups and reviewed, not left to mirror or invert.
- **Phone first, desktop considered:** web at desktop width gets a real layout (side navigation
  and a wider grid), not a stretched phone column.
- **Look-and-feel gate:** each redesign PR carries before and after screenshots of every changed
  screen in English and Arabic, light and dark, at phone and desktop widths, and merges only
  after the owner approves how it looks. Automated checks (contrast, layout guards, axe, targets)
  stay required and are not proof of good looks or of accessibility.

### How it runs
1. **Visual design step, no app code.** A style guide and mockups in two or three clearly
   different directions, each shown on Home, Add transaction, Transactions, a list screen, a
   form, Settings and an empty state, in English and Arabic, light and dark, phone and desktop.
   The owner picks one direction and asks for changes.
2. ADR-040 and the batch plan for approval, with the dependency list.
3. Five PRs, each passing the look-and-feel gate: EP-088 (foundation); EP-089 to EP-091 (Home,
   Add, Transactions and tabs); EP-092 and EP-093 (charts, settings, budgets); EP-098 (remaining
   screens, possibly in two PRs); EP-099 (motion and feedback).

### Cost and risk
- No ledger, schema, migration or sync change. Records saved by the new screens are the same.
- Nearly all web E2E specs, Maestro flows and the visual baselines must be updated, because they
  find today's controls. This is the largest part of the work, and it grows with EP-098.
- New dependencies, each needing approval: an icon set, a font, and a chart library or
  hand-written SVG.
- Any accessibility pass done before the redesign has to be repeated for the changed screens.

## 4. Step C: bill photos (EP-094)

Split EP-017: EP-094 is the photo part, and EP-017 keeps receipts with line items, quantities,
unit prices and duplicate warnings (which need EP-048).
- Attach up to a few photos to a transaction from the camera or the gallery on Android, and from
  a file or the camera on web; view, zoom and remove them on S05.
- Stored on the device first (ADR-008); attaching or removing a photo posts nothing (ADR-020).
- **Done when:** photos are added and viewed offline; removing a photo or its transaction leaves
  no orphan file; balances and reports never change; the backup format decision below is applied.
- New Android dependencies to approve: a camera and image picker, and an image resizer.

## 5. Step D: reminders and savings goals

- **EP-033 Reminders** (existing item, moved forward): local notifications for recurring
  occurrences and debts due; no reminder for skipped, paused or stopped rules. Needs
  `expo-notifications` (approval) and, on web, the installed app.
- **EP-095 Savings goals** (new). A goal has a name, a target amount and currency, and an optional
  date. **ADR-041 (to propose)** decides how progress is counted. Recommended: a goal follows the
  balance of one or more chosen wallets, or amounts the user sets aside by hand; it never posts,
  and never counts as income or expense. **Done when:** progress equals the chosen wallets'
  balances or the set-aside total; deleting a goal changes no balance; goals sync like other
  settings records.

## 6. Step E

- **EP-067** automatic encrypted backup to the user's own Google Drive (existing; needs its own
  ADR, a privacy review and sign-in approval).
- **EP-066** Excel export (existing; needs a dependency approval).
- **EP-096 Hijri dates** (new; closes the open item). Recommended: display only, beside the
  Gregorian date, as a setting; stored dates do not change. **Done when:** every date shown can
  show its Hijri date; filters and reports still use Gregorian months unless separately decided.
- **EP-097 Android quick add** (new): an app shortcut and a home-screen widget that open Add
  transaction. The widget shows no balance unless the app lock is off. **Done when:** both open
  S04 offline; with the lock on, the PIN comes first.

## 7. Step F: release readiness (existing items)

- EP-025 PR B: the owner's TalkBack, Orca and iPhone Safari passes, and the Xiaomi run (exact
  model, USB debugging, agreement to replace the installed app).
- EP-023 admin portal, then the first cloud project; the ADR-008 legal review.
- EP-026 release checklist, recovery drill and rollback plan.
- EP-086 iOS and real Safari, before any iOS release.

## 8. Not recommended now

- **Reading bank SMS messages** to add expenses. It is close to the "no bank connectivity"
  non-goal, needs the SMS permission that app stores restrict, and has privacy weight. It needs a
  separate decision.

## 9. Decisions for the owner

- **R1: Order** as in section 2. Recommended.
- **R2: Redesign in R1 or R2.** Recommended: R1, before the manual accessibility passes and the
  phone run, so they are done once on the final screens.
- **R3: Supersede parts of ADR-012 and ADR-035** with ADR-040, as described. Recommended.
- **R4: Tabs** become Home, Transactions, Add, Budgets, More. Recommended.
- **R5: Dependencies in principle:** an icon set, one font with Arabic and Latin, and charts as
  hand-written SVG first (no chart library). Exact packages and versions come with the plan.
- **R6: Split EP-017** into EP-094 (photos) and the rest. Recommended.
- **R7: Photos in backups.** Recommended: backup format 3 includes photos, with a size shown
  before creating it; CSV never includes them.
- **R8: Photos in sync.** Recommended: device only at first; uploading to private storage is a
  later item within the ADR-008 legal review.
- **R9: Savings goals** as tracking only (ADR-041). Recommended.
- **R10: Hijri** as display only. Recommended.
- **R11: EP-097 Android quick add.** Recommended, after the redesign.
- **R12: Bank SMS reading.** Recommended: not now.
- **R13: The whole app is redesigned** (EP-098), not only the main screens. Recommended.
- **R14: The visual quality bar and the look-and-feel gate** in section 3: a style guide first,
  two or three directions to choose from, and the owner's approval of the screenshots before each
  redesign PR merges. Recommended.
- **R15: Motion and feedback** (EP-099), off under reduced motion. Recommended.
