# EP-033 verification (2026-11-29)

Reminders, the S20 calendar and pause until a date (ADR-043). Local machine, Android emulator `ep-spike` (release build), local Supabase stack. iOS not tested.

## A reminder fires offline with the app closed (Android)

`scripts/ep033-reminder-fire.sh` creates, through `apps/mobile/e2e/reminders-fire.yaml`, a daily rule timed three minutes ahead with an "On the day" reminder, in airplane mode. It then closes the app with `am kill` (not a force stop, which would cancel its alarms), and reads the system's notification list after the time.

Result: app process none, airplane mode 1, and one notification from `dev.expenseplanner.app` in the `reminders` channel, title "Rent", text "Due today", visibility PRIVATE. No amount.

## Web

`apps/web/test/reminders.spec.ts` replaces `Notification` with a recorder in Chromium, Firefox and WebKit (Playwright grants the permission in Chromium only). It checks the reminder is shown once its time comes and once only, also across two tabs (skipped on WebKit: it drops storage on a second page load here), and that opening it leads to the rule. The service worker's `notificationclick` is not covered by E2E, as the specs block service workers.
