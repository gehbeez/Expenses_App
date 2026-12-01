# EP-025 manual checks: screen readers and the real phone (D5, D9)

For the product owner. Refreshed on 2026-12-01 for the redesign (EP-088 to EP-099) and the items
merged since 15 Nov: photos (EP-094), savings goals (EP-095), reminders and calendar (EP-033), Excel
export (EP-066), Hijri dates (EP-096), quick add (EP-097), split transactions (EP-048), template
favourites (EP-065), people and debts (EP-016) and the app lock (EP-029).

Automated checks (axe, keyboard order, 200% text, Android font scale 2.0, the full Maestro and web
suites) are done; they cannot tell whether the app makes sense when heard, or how it behaves on a
real phone. Write each finding in the table at the end. A finding needs only the screen, the step and
what you heard or saw.

Time: about 1 hour per screen-reader pass, and about 1.5 hours for the phone run (most of it the
benchmark, which runs by itself).

## Core paths (every screen-reader pass)

First in English, then in Arabic (More, Settings, General, Language):

1. **Onboarding (S01):** from a fresh start, choose a language and currency, create a wallet named
   Cash with an opening balance of 100.
2. **Home (S02):** hear the balance card, then the quick actions. Open "About these figures".
3. **Add an expense (Add tab, S04):** amount 12.50, category Groceries through the category picker
   (search for it), a note. Save, hear "Saved", then open it from Transactions and hear the detail
   (S05).
4. **Split (S04):** add an expense of 30, "Split across categories", two lines of 20 and 10. Hear what
   is left as you type, then Save.
5. **Transfer (S04):** add a second wallet (More, Wallets, Add wallet), then move 20 from Cash to it,
   choosing both wallets through the wallet picker.
6. **Transactions tab (S03):** search for the expense, open the filters sheet, choose a category,
   hear the filter chips, clear them.
7. **Budgets tab (S08, S09):** create a monthly budget of 200 for Groceries with the category
   checkboxes; hear its status and "Left to spend".
8. **Statistics (More, Statistics, S10):** hear the donut and trend charts' text alternative and the
   ranking list.
9. **Settings (S16):** move through the three groups, open a sub-page and come back; change the
   theme, then the language, and back.
10. **App lock (Settings, App lock):** set a PIN, leave the app and return, unlock. Enter a wrong PIN
    once and hear the message.

For every step, check:

- Every control says what it is and what it does ("Save, button"; "Amount, edit box"), and its
  state when it has one (selected, checked, expanded, disabled). Tabs say which one is selected.
- Pickers and sheets: focus goes into the sheet when it opens, the search box is named, rows say
  whether they are chosen, and focus comes back to the field when the sheet closes.
- Amounts are read as amounts, in the right currency, with the minus sign where there is one.
- Errors are announced when they appear (try saving S04 with no amount), and focus goes to the
  first wrong field. The S04 error sits in the bar beside Save.
- "Saved" is read once, and does not move focus.
- Headings let you jump between sections; the order you hear things matches what is on screen.
- Nothing is read twice, and nothing on screen is skipped. Icons alone are not read as noise.
- In Arabic: the reading order runs right to left, and amounts and dates still read correctly.

If time allows, also listen to: a photo on S05 (Add photo, open the viewer, zoom, close), a savings
goal (More, Savings goals), a person and a debt payment (More, People and Debts), the S20 calendar,
and the Hijri date (Settings, General) on S04.

## Pass 1: TalkBack on Android

- Device: your Xiaomi, with the build from the phone run below (or the emulator).
- Turn on: Settings, Accessibility, TalkBack. Swipe right and left to move, double-tap to activate,
  swipe down then right for the reading controls (headings).
- Also try Settings, Accessibility, Font size at the largest, then the core paths again. Tab labels
  must stay on one line and never be cut inside a word.

## Pass 2: Orca with Firefox on Linux (web)

- I build the web app (`pnpm --filter @expense-planner/web build`) and serve `apps/web/out` on your
  computer.
- Turn on Orca: Super+Alt+S. Use Tab and Shift+Tab, H for the next heading, Enter and Space to
  activate, arrow keys in choice groups, Escape to close a sheet or dialog.
- Keyboard only: never touch the mouse during this pass.

## Pass 3: Safari and VoiceOver on your iPhone (web)

- I serve the built web app on your computer's home network address; you open the address I give
  you in Safari. Nothing is published outside your home network.
- Turn on VoiceOver: Settings, Accessibility, VoiceOver (or triple-click the side button if you set
  that up). Swipe right and left to move, double-tap to activate, use the rotor (two-finger turn)
  for headings.
- Also try: Add to Home Screen, open it from there, turn on Airplane mode and use the app (EP-031).
- This covers real Safari and VoiceOver for the web app only. The native iOS app waits for EP-086.

## Phone run on the Xiaomi (D9)

Before it starts:

- The exact model, from Settings, About phone. A Redmi Note 11 Pro is mid-range and a real check of
  the targets. A Mi 11 Pro is a flagship, so a pass on it would not prove them.
- Developer options and USB debugging turned on, and the phone connected to your computer by USB.
  On Xiaomi phones also turn on "Install via USB" and "USB debugging (Security settings)", which may
  ask you to sign in to a Mi account.
- Your agreement that the builds replace any Expense Planner on the phone, and erase its data. The
  Maestro flows also reset the app's data.

What I run (from your computer, over USB):

1. **Benchmark (EP-037):** the benchmark build at 10,000 and 50,000 entries:
   `cd apps/mobile && EXPO_PUBLIC_BENCH=1 pnpm run android:release`, then
   `maestro test -e ENTRIES=50000 apps/mobile/e2e/benchmark/run.yaml`. Targets: save at most 500 ms
   p95, dashboard at most 2 s p95. Results go into docs/ep-037/results.md beside the emulator's.
2. **Normal release build** installed over it, then the core Maestro flows: onboarding-offline,
   transactions-at01, transactions-at02, transactions-at06, transactions-chaos, history,
   budgets-at05, debts-at08, wallets, split, photos, quick-add, reminders, app-lock and
   backup-restore.

What you check by hand, on the normal build:

- **Camera photos (EP-094):** on S04, add a photo with the camera, save, open it on S05 and zoom.
  The emulator's camera froze, so this has never run on a real phone.
- **Widget and shortcuts (EP-097):** long-press the app icon for the Expense, Income and Transfer
  shortcuts; add the widget to the home screen and tap each button. With the app lock on, the PIN
  comes first and the widget shows no balance. Also in Arabic.
- **Reminders (EP-033):** turn on a reminder "On the day" for a recurring rule due a few minutes
  from now, close the app (don't force stop it), and wait. Try it once with battery saver on. If it
  doesn't come, check Settings, Apps, Expense Planner, Battery ("No restrictions") and Autostart.
- **App lock (EP-029):** with the lock on, open Recents: the app's preview must be blank. Try
  fingerprint or face unlock if you set it up.
- **Quick flick (EP-101):** on a long form such as S04, flick quickly upward starting on a text
  field. Tell me if the screen fails to scroll often enough to notice.
- **Large text and dark mode:** the largest font size and the phone's dark mode, on Home, S04 and
  Transactions.

## Findings

| Pass | Language | Screen and step | What happened | Severity (blocks use / hard / minor) |
|---|---|---|---|---|
| | | | | |
