# EP-097 plan: Android quick add (app shortcut and home-screen widget)

- Backlog: EP-097 (P2, R2), F-17.13. Next in the approved order after EP-067, EP-066 and EP-096 (DECISIONS.md, 2026-11-15, R1 and R11).
- Dependencies: EP-090 (S04 redesign, done) and EP-029 (app lock, done).
- Status: approved by the owner on 2026-11-30 with D1 to D8 as recommended.

## 1. Scope

### What the user can do
- **App shortcuts:** long-pressing the app icon on the launcher shows "Add expense", "Add income" and "Add transfer". Each can be dragged to the home screen as its own icon.
- **Home-screen widget:** a small widget, "Quick add", with an Add expense button and two smaller buttons, Income and Transfer. It is 2 × 1 cells by default and can be resized to 4 × 1.
- Each one opens S04 in the Add tab with that type already chosen, as the Home quick actions do (P2-8). Everything else on S04 works as usual.
- Both work offline. They need no network and no permission.

### What never happens
- **The widget shows no data:** no balance, amount, wallet, category or recent entry (the backlog's done-when). It is a static layout of buttons that reads nothing from the app, so it cannot leak anything, with or without the lock.
- Nothing posts from the widget or a shortcut. They only open S04, and the user still taps Save.
- No background work. The widget never updates itself (`updatePeriodMillis="0"`), so it runs no code until it is tapped.

### How it opens S04
- A shortcut or widget button opens a deep link on the existing scheme, for example `expenseplanner://add?type=expense`. Expo Router already sends that to the Add tab, and `requestFromParams` already reads `type`, so S04 needs no change.
- **App lock (EP-029):** links go through the existing gates.
  - On a cold start nothing mounts until the user unlocks.
  - From the background the lock follows its "when to lock" setting (D3). When the lock is due, the PIN or biometrics come first, and then S04 opens.
- **No profile yet:** S01 onboarding shows, as on any start. After onboarding the app opens on Home, not on S04 (D5).
- **A draft already on S04:** S04 has no "discard changes?" prompt today. When the Add tab already holds typed values, the link keeps them and only changes the type, as tapping a type on S04 does (D8). I'll check on the emulator what Expo Router does with new parameters on an open tab; if it resets the form, a small guard in the Add route keeps it.

### How it is built (no new dependency)
- `android/` is generated at build time and isn't committed, so everything native comes from a new config plugin, `apps/mobile/plugins/withQuickAdd.js`, written like `withLocalStackCleartext.js`. It writes:
  - `res/xml/shortcuts.xml`: three static shortcuts, each an `ACTION_VIEW` intent with its deep link, plus a `meta-data` entry on the main activity.
  - A widget provider `QuickAddWidget.kt`: an `AppWidgetProvider` that sets each button's `PendingIntent` (immutable) to the deep link. That is all it does.
  - `res/layout/quick_add_widget.xml`, `res/xml/quick_add_widget_info.xml` and a `<receiver>` entry in the manifest.
  - Icons as vector drawables taken from the Lucide icons the app already uses (plus, arrow-down-left, arrow-left-right), in the Premium Fintech navy and gold, with a dark-theme variant (`values-night`).
  - Strings in `values/` (English) and `values-ar/` (Arabic), see D2. Layouts use `start`/`end`, so the widget mirrors in Arabic.
- Shortcut and widget labels have content descriptions for TalkBack, and widget buttons are at least 48 dp.
- The Expo config gets the plugin; nothing in `packages/` changes, and the web app is unchanged (D6).

## 2. Decisions for the owner

| # | Question | Recommended | Alternative |
|---|---|---|---|
| D1 | How to build the native parts | Our own config plugin (Kotlin, XML), with no dependency | `react-native-android-widget` and `expo-quick-actions` (two new dependencies; the widget library runs JS in the background) |
| D2 | Language of the shortcut and widget labels | The phone's language (Android resources, English or Arabic, English for any other language). Static labels can't read the app's per-profile language | Follow the app's language: needs a small native module that rewrites dynamic shortcuts and redraws the widget on a language change |
| D3 | App lock when opened from the widget | Follow the lock's own "when to lock" setting, as for any return to the app | Always ask for the PIN when opened from the widget or a shortcut, even within the lock's grace time |
| D4 | Which actions | Expense, Income, Transfer on both | Expense only (one big button, one shortcut) |
| D5 | Opened before onboarding is done | S01 as usual, then Home | Remember the link and open S04 after onboarding |
| D6 | Web | Unchanged: no PWA `shortcuts` in the manifest for now | Add the three as PWA manifest shortcuts (Chromium only, a few lines) |
| D7 | PRs | One PR, committed in steps | |
| D8 | Typed values already on S04 when a link arrives | Kept; only the type changes | Start a fresh entry (typed values are lost) |

## 3. Affected modules and files
- New: `apps/mobile/plugins/withQuickAdd.js` with its native templates under `apps/mobile/plugins/quick-add/` (Kotlin, layout, XML, drawables, strings).
- `apps/mobile/app.json`: adds the plugin.
- Possibly `apps/mobile/app/(tabs)/add.tsx`: the draft guard, only if the check above needs it.
- Tests: `apps/mobile/test/quickAddPlugin.test.ts` (new), Maestro flows `apps/mobile/e2e/quick-add.yaml` and `quick-add-ar.yaml` (new).
- Docs: `docs/ep-097/verification.md` with screenshots; catalog F-17.13; BACKLOG, CHANGELOG, `docs/design/SCREEN-INVENTORY.md` (widget and shortcuts as S04 entry points).
- No migration, no schema, data or sync change, no Supabase change.

## 4. Risks
1. **Launcher differences.** Shortcuts and widgets look different on each launcher (Pixel, Xiaomi MIUI/HyperOS). I'll test on the emulator's Pixel launcher only; the Xiaomi run before release (EP-025) covers MIUI.
2. **Arabic labels follow the phone, not the app (D2).** A user whose app is in Arabic and phone in English sees English labels.
3. **A deep link while the lock is due.** The link must not mount S04 above the lock. The lock already hides the app and keeps it out of the accessibility tree on return; tested explicitly.
4. **Unsaved S04 drafts** (see above).
5. **Plugin drift.** A generated file that differs after an Expo upgrade could break the build. The plugin's Jest test checks what it writes, and `expo prebuild --clean` runs in every release build.

## 5. Tests
- **Jest:** the plugin adds the shortcut `meta-data`, the receiver and every resource, and stays idempotent when run twice. Each deep link maps to its S04 type through `requestFromParams`.
- **Maestro (release build, English and Arabic):**
  - `openLink` for each of the three links opens S04 with the right type selected, offline (airplane mode).
  - With the app lock on and "Immediately": go to the background, open the link, the lock screen shows first, then S04 after the PIN.
  - Launcher: long-press the icon and tap "Add expense" to reach S04.
  - The widget is added to the home screen through the launcher's widget picker, and its buttons are tapped. If the picker can't be driven reliably, this step is done on the emulator by hand with screenshots, and recorded as such.
- Screenshots: shortcuts menu and widget, English and Arabic, light and dark; Arabic at font scale 2.0.
- The existing Maestro flows `transactions-at01`, `s04-arabic`, `s04-keyboard` and `app-lock` run again.

## 6. Commands
- `pnpm -C apps/mobile exec jest test/quickAddPlugin.test.ts`
- `pnpm -s turbo run lint typecheck test` and `pnpm -s format:check`
- `pnpm -C apps/mobile run prebuild:android`, then check the generated manifest and resources
- `pnpm -C apps/mobile run android:release`, then the Maestro flows above
- `node scripts/build-catalog.mjs --pdf`, then `--check`
