# EP-033 plan: reminders, calendar view and pause until a date

- Backlog: EP-033 (P2, R2), F-04.11 and F-17.07. Next in the approved order after EP-095 and EP-100 (DECISIONS.md, 2026-11-15, R1).
- ADR-043 (local reminders, proposed with this plan) holds the rules; this plan holds the work. ADR-027 already decides "pause until a date".
- Status: proposed, waiting for the owner's approval. No application code is written before it.

## 1. Scope

### What the user can do
- **Reminders on a recurring rule (S20):** off by default; when on, "On the day", "1 day before", "2 days before", "3 days before" or "1 week before" (D3). The reminder comes at the rule's time (09:00 by default) on that day.
- **Reminders on a debt with a due date (S15):** the same choices, at 09:00 in the profile's zone (D2).
- **Reminders on this device (S16, new "Reminders" sub-page under General):** one switch for the device, the permission state, a way to the system settings when it is denied, and on web a line saying reminders show only while the app is open in a tab (D1).
- **Opening a reminder** opens the app (behind the app lock, if on) at the rule's detail on S20 or the debt on S15.
- **Calendar (S20, a third tab beside Rules and Upcoming):** a month grid. A day shows a mark when something falls on it: scheduled occurrences, posted or skipped occurrences in the past, and debt due dates. Choosing a day lists them, linking to each one. Previous and next month, and Today.
- **Pause until a date (S20):** Pause asks for an optional date. On that date the rule resumes by itself, from the next scheduled date on or after it; dates passed during the pause are not generated (ADR-027).

### What never happens
- A reminder never posts, confirms or skips anything, and never changes a balance, budget or report (ADR-043).
- No reminder for a skipped, cancelled or posted occurrence, a paused or stopped rule, or a settled or written-off debt.
- No amount in a notification (D6).
- The calendar shows no totals of its own; Upcoming keeps its expected totals (EP-032).
- No server and no network: reminders are scheduled on the device.

### What is stored (no new table, no migration)
- Recurring rule: optional `reminderDaysBefore` (0, 1, 2, 3 or 7; absent means no reminder) and optional `pausedUntil` (a local date). Debt: optional `reminderDaysBefore`.
- Optional fields: absent means today's behaviour, so no migration, no `schemaVersion` change and no backup format change (ADR-018, as with `includeInAvailableCash`, Batch 3 D1). Cloud rows keep them in `data`, so no Supabase migration either.
- Device: the reminders switch and the ids already shown on web (so two tabs never show one twice), in the app registry beside the theme.
- The reminder list itself is never stored; a pure domain function works it out (ADR-043).

### How reminders are scheduled
- `packages/domain` gets `reminderSchedule(...)`: from rules, versions, occurrences and debts, the reminders whose time falls in the next 30 days, at most 50, earliest first, each with a derived id (occurrence id or debt id, and the date).
- `packages/application` gets a `ReminderScheduler` port and a `syncReminders` use case, run on open, on return to the foreground, after any change event that touches rules, occurrences or debts, after a sync pull, and when the device switch changes. It replaces the device's schedule with the new list.
- **Android adapter** (`expo-notifications`): cancels what is scheduled and schedules the list, with an Android channel "Reminders". Inexact timing, no exact-alarm permission (ADR-043).
- **Web adapter:** the app's existing 5-minute timer (the recurring catch-up timer) and the open and foreground events show any reminder whose time has passed and whose occurrence or due date has not, through the service worker's `showNotification` (or `Notification` when no worker is active, in development). A reminder whose date has also passed is not shown late; S20 already lists overdue occurrences.
- **Permission** is asked the first time a reminder is turned on (on a rule, a debt or the device switch), never at start-up. Denying it changes nothing else.

### Pause until a date
- The catch-up (on open, foreground and every 5 minutes, EP-018 D8) resumes a rule whose `pausedUntil` has been reached in the rule's zone: status active, `resumedAt` at the start of that date, so an occurrence scheduled on it is generated (ADR-027: "on or after it").
- The resume values come only from the rule and `pausedUntil`, so two devices resuming the same rule make the same change, which the server treats as a replay (EP-021, 2026-11-14).
- Resuming by hand before the date clears `pausedUntil`.

### Screens (web and Android, English and Arabic, light and dark, phone and desktop)
- S20: a Reminder choice in the rule editor; the reminder shown on the rule detail; the Pause sheet with an optional date; the Calendar tab.
- S15: a Reminder choice on a debt with a due date, shown on its detail.
- S16: the Reminders sub-page (Batch 2, B2-2 pattern).
- Built with the existing Premium Fintech components; the calendar grid is drawn by hand, no calendar library. In Arabic it runs right to left. Each day is a button named with its date and count ("3 December, 2 items").

## 2. Decisions for the owner

| # | Question | Recommended | Alternative |
|---|---|---|---|
| D1 | ADR-043, and web reminders | Accept ADR-043: web shows reminders only while a tab is open; the backlog's "installed web apps" changes to that | Web Push through a server (needs the cloud, a network and a later item) |
| D2 | Debt reminders | In EP-033, for a debt's single due date (EP-016); schedules and overdue notices stay with ADR-030 and EP-038 | Leave all debt reminders to EP-038 |
| D3 | Reminder timing (OD-14) | Off by default per rule and debt; when turned on, "1 day before" is preselected; choices on the day, 1, 2, 3 or 7 days before | One fixed time for every rule |
| D4 | Overdue notices (OD-14) | None: one reminder before the date, no repeats; S20 and S15 show what is overdue | One overdue notice the day after |
| D5 | Automatic rules | Can remind too ("Rent will be recorded tomorrow") | Reminders on confirm-first rules only |
| D6 | Amounts in notifications | Never shown, only the rule or person and the date | Shown when the app lock is off |
| D7 | Calendar week start | Follows the start-of-week setting (Batch 4 D5, which so far changes only S02's "This week") | Always Sunday |
| D8 | Calendar range | 12 months back to 366 days ahead (the Upcoming cap) | Ahead only |
| D9 | New dependency | `expo-notifications`, the Expo SDK 58 version, pinned (Android; needs a new native build); web needs none | None, and no Android reminders |
| D10 | Delivery | One PR, committed in steps (domain and application, web, Android, docs) | Two PRs: pause and calendar, then reminders |

## 3. Affected modules and files

- `packages/contracts`: `entities/recurring.ts` (`reminderDaysBefore`, `pausedUntil`), `entities/debt.ts` (`reminderDaysBefore`), the registry schema (reminders switch, shown ids), the stored-schema snapshot.
- `packages/domain`: `reminders.ts` (`reminderSchedule`), the auto-resume check in the recurrence engine, and calendar day grouping (`calendarMonth`). Pure, no clock; tested alone.
- `packages/application`: `reminders.ts` (port, `syncReminders`), `recurring.ts` (pause with a date, auto-resume in the catch-up), `recurringScreens.ts` (calendar view, editor fields), `debts.ts` (the debt field), `settings.ts` (device switch).
- `packages/data-access`: the registry fields; repositories keep the new optional fields (round-trip tests). No SQLite or Dexie migration.
- `packages/sync` and `supabase`: no change expected; tests confirm the fields sync and an older app keeps them.
- `packages/ui`: messages in English and Arabic (`reminder.*`, `calendar.*`, the pause date), icons (Lucide `bell`, `calendar`, already in the set).
- `apps/web`: the reminder adapter in `src/pwa`, the service worker's `notificationclick` (focus or open the app at the record), S20 tabs and editor, S15, the S16 sub-page.
- `apps/mobile`: `expo-notifications` and its config plugin, the adapter, the response handler (deep link through expo-router, after the lock), S20, S15, the S16 sub-page.
- Docs: DECISIONS, ADR-043, BACKLOG and `backlog.csv`, CHANGELOG, both screen inventories, the catalog (F-04.11, F-17.07, OD-14), screenshots in `docs/design/screenshots/ep-033/`.

## 4. Risks

1. **Web reminders are weaker than Android's.** They need an open tab. The setting says so plainly, and the backlog's done-when changes with D1.
2. **Android delivery.** Battery saving and the lack of exact alarms can delay a reminder by minutes, and some phones (including Xiaomi's) stop notifications for apps they restrict. The setting links to the system settings; the owner's Xiaomi run (EP-025) checks it.
3. **Stale schedule.** A change on another device reaches this one only at the next sync, so its reminders follow then. Rescheduling after every pull keeps the lag to one sync.
4. **Double notifications.** Derived ids on Android, and shown ids in the registry with the Web Lock on web, prevent one reminder showing twice.
5. **Auto-resume on two devices.** Deterministic resume values make the second copy a replay; a sync test covers it.
6. **New native module.** A new native build; the full Maestro suite runs at the end.

## 5. Tests

- Domain:
  - `reminderSchedule`: each choice of days before; month ends and the rule's zone; a version change inside the window; skipped, cancelled, posted, paused and stopped excluded; settled and written-off debts excluded; the 30-day window and the 50 cap; ids stable between runs.
  - Auto-resume: before, on and after `pausedUntil`; an occurrence on that date generated; dates in the pause not; resuming by hand clears it.
  - Calendar: days of a month at both week starts, Arabic order unchanged in data, past and future items.
- Application, with a fake scheduler: rescheduling after each kind of change, after a pull, and with the switch off (nothing scheduled); no ledger entry, balance, budget or report changes after any reminder or calendar action.
- Repositories: the optional fields round-trip on SQLite and IndexedDB; a record without them reads as before.
- Sync (local Supabase stack): the fields sync between two devices; two devices auto-resuming one rule converge with no review item.
- Backup: a backup with the fields restores them; one without restores as before.
- Web (Playwright, Chromium, Firefox and WebKit, English and Arabic): turn a reminder on (permission granted by the test), the notification shown once its time passes (clock moved by Playwright), not shown twice across two tabs, opening it reaches the rule; calendar navigation and day lists; pause until a date and the resume; axe on the new views; layout guards at 320 to 1280 px and 200% text; screenshots.
- Android: Jest for the adapter and the screens; Maestro (English and Arabic) for the reminder choices, the calendar, pause until a date and font scale 2.0; one check on the emulator that a real reminder fires with the app closed and offline (a rule timed two minutes ahead, "On the day"), recorded in docs/ep-033/verification.md.

## 6. Commands

- `pnpm -s format:check`
- `pnpm -s turbo run lint typecheck test`
- `pnpm -C packages/data-access test` and `pnpm -C packages/data-access test:browsers`
- `pnpm exec supabase start`, then `pnpm -C packages/sync test:supabase`
- Web: in `apps/web`, `pnpm -s build`, then `npx playwright test reminders.spec.ts calendar.spec.ts recurring.spec.ts` in three browsers; the full web E2E suite once at the end.
- Android: `npx expo install expo-notifications` (network, package installation only), then `pnpm run android:release` (new native build); the new Maestro flows, then the full Maestro suite once at the end.
- Catalog: `node scripts/build-catalog.mjs --pdf` and `--check`.

## 7. Not in EP-033

- Web Push, and reminders on web with every tab closed.
- Overdue notices that repeat, installment schedules and debt reminders beyond one due date (ADR-030, EP-038).
- Card due dates (ADR-032, EP-041), savings goal reminders (EP-095, section 7), and reminders on iOS (EP-086).
- Totals on the calendar, and adding or editing records from it.
