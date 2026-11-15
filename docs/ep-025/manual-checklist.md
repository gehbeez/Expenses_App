# EP-025 manual accessibility checklist (D5)

For the product owner. About 1 to 2 hours in all. Automated checks (axe, keyboard order, 200% text,
Android font scale 2.0) are done; they cannot tell whether the app makes sense when heard. Write each
finding in the table at the end. A finding needs only the screen, the step and what you heard or saw.

Each pass covers the same core paths, first in English, then in Arabic (S16, Language):

1. **Onboarding (S01):** from a fresh start, choose a language and currency, create a wallet named
   Cash with an opening balance of 100.
2. **Add an expense (S04):** 12.50 in Groceries, with a note. Save, then hear the detail (S05).
3. **Transfer (S04):** add a second wallet (S06, Add wallet), then move 20 from Cash to it.
4. **History (S03):** find the expense with the search, open it, go back.
5. **Budgets (S08, S09):** create a monthly budget of 200 for Groceries; hear its status.
6. **Settings (S16):** change the theme, then the language, and back.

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

## Findings

| Pass | Language | Screen and step | What happened | Severity (blocks use / hard / minor) |
|---|---|---|---|---|
| | | | | |
