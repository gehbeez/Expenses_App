# EP-025 manual accessibility checklist (D5)

For the product owner. About 1 to 2 hours in all. Automated checks (axe, keyboard order, 200% text,
Android font scale 2.0) are done; they cannot tell whether the app makes sense when heard. Write each
finding in the table at the end. A finding needs only the screen, the step and what you heard or saw.

Updated 2026-12-24 for the final screens (redesign EP-088 to EP-099, and Batches 6 to 15). The tabs are Home, Transactions, Add, Budgets and More; Wallets, Settings and the newer screens are under More.

Each pass covers the same core paths, first in English, then in Arabic (More, Settings, General, Language):

1. **Onboarding (S01):** from a fresh start, choose a language and currency, create a wallet named
   Cash with an opening balance of 100.
2. **Add an expense (Add tab, S04):** 12.50, then Category opens a sheet with a search: find
   Groceries and choose it. Add a note under the amount. Save, then hear the detail (S05), with its
   label-above-value lines.
3. **Transfer (S04):** add a second wallet (More, Wallets, Add wallet), then on S04 choose Transfer
   and move 20 from Cash to it, choosing each wallet in its sheet.
4. **History (Transactions tab, S03):** search for the expense (Enter or the search icon), open the
   filter sheet and close it, open the expense, go back.
5. **Budgets (Budgets tab, S08, S09):** create a monthly budget of 200; choose Groceries in the
   category sheet (check boxes); hear its status and "Left to spend".
6. **Home (S02):** hear the balance card, the wallet cards, the charts' text and "Coming up".
7. **Settings (More, Settings, S16):** in General, change the theme, then the language, and back;
   open a sub-page (for example Backup) and go back.

For every step, check:

- Every control says what it is and what it does ("Save, button"; "Amount, edit box"), and its
  state when it has one (selected, checked, expanded, disabled).
- Amounts are read as amounts, in the right currency, with the minus sign where there is one.
- Errors are announced when they appear (try saving S04 with no amount).
- Headings let you jump between sections; the order you hear things matches what is on screen.
- Nothing is read twice, and nothing on screen is skipped.
- In Arabic: the reading order runs right to left, and amounts and dates still read correctly.

## Pass 1: TalkBack on Android

- Device: the emulator, or your phone with the build installed from this branch.
- Turn on: Settings, Accessibility, TalkBack. Swipe right and left to move, double-tap to activate,
  swipe down then right for the reading controls (headings).
- Also try Settings, Accessibility, Font size at the largest, then the same paths (the automated
  check covered font scale 2.0; this is how it feels to use).

## Pass 2: Orca with Firefox on Linux (web)

- Start the web app: `pnpm --filter @expense-planner/web build`, then serve `apps/web/out` (I start
  it for you on request).
- Turn on Orca: Super+Alt+S. Use Tab and Shift+Tab, H for the next heading, Enter and Space to
  activate, arrow keys in choice groups.
- Keyboard only: never touch the mouse during this pass.

## Pass 3: Safari and VoiceOver on your iPhone (web)

- I serve the built web app on this machine's home network address; you open the address I give
  you in Safari. Nothing is published outside your home network.
- Turn on VoiceOver: Settings, Accessibility, VoiceOver (or triple-click the side button if you set
  that up). Swipe right and left to move, double-tap to activate, use the rotor (two-finger turn)
  for headings.
- Also try: Add to Home Screen, open it from there, turn on Airplane mode and use the app (EP-031).
- This covers real Safari and VoiceOver for the web app only. The native iOS app waits for EP-086.

## Pass 4: the Xiaomi phone (EP-037 benchmark and core flows, EP-025 D9)

- First check the exact model: Settings, About phone. A Redmi Note 11 Pro is a mid-range phone and a fair test of the targets; a Mi 11 Pro is a flagship, and passing on it would not prove them.
- Turn on USB debugging (Settings, About phone, tap "MIUI version" or "OS version" 7 times; then Additional settings, Developer options, USB debugging) and connect the phone to this computer. On Xiaomi phones also turn on "Install via USB" and "USB debugging (Security settings)" in Developer options; they may ask you to sign in to a Mi account.
- The builds replace any Expense Planner already installed on the phone and erase its data, and the Maestro flows reset the app's data again. Say so first if it holds data you want to keep: make a backup (More, Settings, Backup) before.
- I run the EP-037 benchmark (10,000 and 50,000 entries: save at most 500 ms p95, dashboards at most 2 s p95) and the core Maestro flows on the phone, then the quick-add widget and shortcuts on its launcher (EP-097). You only connect the phone and unlock it.
- By hand, on the normal build: on S04 add a photo with the camera, save, open it on S05 and zoom (EP-094). The emulator's camera froze, so this has never run on a real phone.

## Findings

| Pass | Language | Screen and step | What happened | Severity (blocks use / hard / minor) |
|---|---|---|---|---|
| | | | | |
