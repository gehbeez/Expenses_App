# EP-097 verification: Android quick add

Plan: docs/architecture/ep-097-plan.md (approved 2026-11-30, D1 to D8). Run on 2026-11-30, branch `ep-097-plan`, PR #77. Android emulator `ep-spike` (API 35, Pixel launcher) only.

## Commands and results

| Command | Result |
|---|---|
| `apps/mobile`: `npx jest test/quickAdd.test.tsx test/transactions.test.tsx` | 21 passed. The plugin writes every file, with no placeholder left; each type's link appears in the shortcuts and the widget; the widget never updates by itself and reads no data; every widget button has a spoken name in English and Arabic; the manifest gets the shortcuts and the receiver once, even when the plugin runs twice; each link maps to S04 in create mode with its type; a later link keeps the typed amount and changes only the type (D8) |
| `apps/mobile`: `npx jest test/onboarding.test.tsx test/appLock.test.tsx` | 13 passed; onboarding now ends with `router.replace('/')` (D5) |
| `apps/mobile`: `pnpm run prebuild:android`, then the generated manifest and resources | shortcuts meta-data on MainActivity, the `.QuickAddWidget` receiver, `QuickAddWidget.kt` and the resources are present |
| `apps/mobile`: `pnpm run android:release`, then Maestro `e2e/quick-add.yaml` | passed. In airplane mode: each link opens S04 with its type chosen; a typed amount survives two later links; with the lock on "Immediately", a link from the home screen shows the lock first and S04 after the PIN; a cold start from a link shows the lock first; before onboarding a link shows S01, and Home follows onboarding |
| Maestro `e2e/quick-add-ar.yaml` | passed (Arabic profile) |
| Launcher, by hand through `adb` on the emulator (see below) | shortcuts and widget open S04 with the right type, in English and Arabic |
| Maestro, existing flows: `transactions-at01`, `s04-arabic`, `s04-keyboard`, `app-lock`, `onboarding-offline`, `onboarding-arabic`, `dashboard` | all 7 passed |
| `pnpm -s turbo run lint typecheck test --force` | pass, 36 of 36 tasks. Tests: domain 384, application 369, ui 199, mobile (Jest) 175, contracts 46, data-access 23, config 19, sync 9, spike-portable-core 6 |
| `pnpm -s format:check` | pass |
| `node scripts/build-catalog.mjs --pdf`, then `--check` | current: 188 features, all references resolve |

## Launcher checks (by hand)

The Pixel launcher's widget picker and long-press menu were driven with `adb` taps and `uiautomator` dumps rather than Maestro.
- Long-press on the app icon shows Add expense, Add income and Add transfer. Tapping Add income opened S04 with Income checked (read from the view tree).
- The widget picker lists "Quick add", 3 × 1, with its description. Placed on the home screen, its Transfer button opened S04 with Transfer checked.
- With the phone in Arabic and in dark mode, the widget's labels are مصروف, دخل and تحويل, and Expense sits at the start (right). Its Expense button opened S04 with Expense checked. The shortcuts read إضافة مصروف, إضافة دخل and إضافة تحويل.
- Screenshots: `android-shortcuts-en-light.png`, `android-shortcuts-ar-dark.png`, `android-widget-en-light.png`, `android-widget-ar-dark.png`; from Maestro `android-link-income-en.png`, `android-link-locked-en.png`, `android-link-expense-ar.png`.
- The first build's picker showed only the app icon as a preview; `previewLayout` was added, and the widget was then checked on that build.

## Not tested

- **The 2-cell, icons-only layout.** After the rebuild, with the phone in Arabic, the launcher offered only vertical resize handles, so the widget couldn't be narrowed. Before that, in English, it had offered horizontal handles. The layout's spoken names are covered by Jest only.
- **The widget with the lock on.** Its buttons send the same link as the shortcuts and the Maestro flow, and the flow covers the lock. A widget tap while locked was not done by hand.
- **Other launchers**, including Xiaomi's (covered by the Xiaomi run before release, EP-025), and **iOS** (no iOS equivalent is planned).
- **Font scale 2.0 on the widget.** Widget text is in sp and follows the system font size; with the labels at 13 sp and one word each, a large font may clip them on a 3-cell widget. Not checked.
