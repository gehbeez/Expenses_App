# Batch 8 plan: EP-056 commitments on Home, and EP-053 Home preferences

Status: approved by the owner on 2026-12-01, D1 to D7 as recommended. Built on branch `batch-8`; see Implementation notes below.

Numbering (2026-12-02): EP-039 (PR #86) reached `main` first and took SQLite migration 17, IndexedDB version 17, backup format 5 and cloud migration 20261201000000. Batch 8 therefore uses SQLite migration 18, IndexedDB version 18, backup format 6 (formats 1 to 5 still restore) and `20261202000000_dashboard_preferences.sql`. Where this plan says format 5 or migration 17, read those numbers.

The owner chose this batch on 2026-12-01. One PR, committed in steps. Neither item posts anything or changes a balance, budget or report: both are display only.

## Found while planning: profile settings do not sync

EP-021 D6 (2026-11-14) decided that no profile setting syncs in R1: start of week, budget warning, balance-excluded entries and the dismissed checklist stay on each device. (The base currency is a field of the profile record, which does sync.) Its plan says syncing them "can join EP-053".

The EP-096 plan (D6) and the catalog (F-18.02) say the Hijri setting "syncs like the start of week". It does not: like the start of week, it is a device-only value in the profile database's meta table, which sync never reads. Nothing is broken by this (each device keeps its own choice), but the records are wrong.

**Recommended (D7):** correct the EP-096 note and F-18.02 in this batch, and add a new backlog item, EP-103 (P2, R2), "sync profile settings" (start of week, budget warning, balance-excluded entries, Hijri), planned on its own. Batch 8 builds the first synced preferences record, which EP-103 can follow.

## 1. EP-056: commitments on Home

### What it shows

A "Coming up" card on Home, shown only when there is something to show:

- **Waiting for you:** recurring occurrences whose date has passed and that wait for confirmation (the S20 "Waiting for you" list), newest first.
- **Next 7 days:** scheduled dates of active recurring rules, as on the S20 Upcoming tab.
- **Debts due:** open debts with a due date in the next 7 days or already passed, with what is still owed.

At most 5 rows in all, overdue first, then by date. Each row: title, date ("Today", "Tomorrow" or the date), and the amount with its type (income or expense colour; a transfer shows the amount leaving, as on S20). Links: "Waiting for you" rows open the confirmation (S04 as today), rule rows open the rule (S20), debt rows open the debt (S15). "See all" opens S20 Upcoming.

- Rows follow the Home currency, as the Debts and Goals cards do. A rule with no amount or a transfer between currencies shows with its leaving amount only (Batch 1 rule).
- The card says "Expected, not yet in your balance" once, under its title. Nothing in it counts in any Home figure, budget or report (EP-032: upcoming amounts are never actual).
- Installments (EP-038) join the card when that module exists; nothing is shown for them now.
- Data comes from the existing `upcomingOccurrences` and debt reads; no new storage, no change to S20 or S15.

### Where

On phones, after the balance card and quick actions; on desktop, at the top of the second column, above recent transactions. Its default place can be changed with EP-053.

## 2. EP-053: Home preferences

### What the user can do

A "Customize Home" button at the end of Home opens a page (a sheet on phones, a dialog on desktop, as the other pickers) listing Home's sections:

- Quick actions, Wallets, Coming up (new), Recent transactions, Spending by category, Spending over time, Budgets this month, Savings, Priorities, Debts, Goals.
- Each has a switch (shown or hidden) and Move up / Move down buttons, as wallets are reordered (EP-009, no drag library). "Restore default" puts every section back.
- The balance card stays first and cannot be hidden: it holds Available cash and the labelled figures (P2-5).
- A section that has no data still shows nothing, even when switched on (EP-050).
- Two more choices: the default period (Week or Month) and the default currency (the base currency or another wallet currency). Home opens with them; choosing another period or currency on Home still works for that visit.
- "Preferred dashboard" from the backlog has nothing to choose: Home is the only dashboard. It waits for a second dashboard.

### Phones and desktops (D3)

The approved design (F-15.16) keeps preferences **per form factor**: a phone and a desktop each have their own set, so a user can hide Priorities on the phone only. Android and the web below 1,024 px are "phone"; the web at 1,024 px and wider is "desktop". On desktop the two columns stay: each section keeps its column, and the order applies within it.

### Storage and sync (D4, D5, D6)

- A new settings-class record, `dashboard_preferences`: one record per profile, dashboard and form factor. Its id is derived from those three (UUID v5, as exchange rates do), so two devices can never create two records for the same set.
- Fields: the list of sections (id, shown, order), the default period and the default currency. Unknown section ids from a newer app are kept, not dropped (ADR-018).
- Local: a new table on SQLite and a new store on IndexedDB (migration). Cloud: a new `dashboard_preferences` table with owner RLS, pushed and pulled like goals (EP-095), through `sync-push`.
- **D5, clashes:** when two devices change the same set before syncing, the newer change wins and nothing is set aside for review. Preferences hold no money and are easy to set again; a review entry for "Home layout" would be noise. Changes to different fields (sections vs. default period) both apply, by the existing field merge.
- **D6, backups:** preferences go into backups (format 5, same layout as format 4), so a restore gives back the user's Home. Older formats restore with defaults. CSV and Excel leave them out.

## Affected modules

- `packages/contracts`: `DashboardPreferences` schema; stored-schema snapshot.
- `packages/domain`: the derived id; ordering with unknown ids kept (pure).
- `packages/application`: `commitments` widget (data need, compute, refresh on `recurring` and `debts`); layout-only ids for quick actions, wallets and recent transactions; read, change and reset preferences; `dashboard` reads the preferences of the form factor.
- `packages/data-access`: repository, SQLite and IndexedDB migration, conformance tests, backup format 5, sync recorder and pull for the new table.
- `supabase/migrations` and `supabase/functions/sync-push`: the cloud table, RLS, `apply_push` and pull.
- `packages/ui`: English and Arabic messages.
- `apps/web` and `apps/mobile`: the Coming up card, Customize Home, Home following the preferences.

## Tests

- Application: the commitments card (overdue first, 5 rows, Home currency, transfers, debts due and overdue, none when empty; nothing changes any Home figure); preferences (order, hidden, unknown ids kept, reset, default period and currency, per form factor).
- Domain: the derived id is the same on every device; ordering keeps unknown ids.
- Data access: both adapters store and read preferences; migration on an existing database; backup format 5 round trip; formats 1 to 4 still restore.
- Sync, local Supabase stack: two devices change preferences and converge on one record; a clash keeps the newer change with nothing set aside; a second account cannot read or write them (RLS).
- Web: `home.spec.ts` gains the Coming up card and Customize Home (hide, move, restore, default period and currency, desktop columns), English and Arabic, axe, in Chromium, Firefox and WebKit; 200% text.
- Android: a Maestro flow for Coming up and Customize Home.
- Screenshots of Home with the card and the Customize page: English and Arabic, light and dark, phone and desktop (R14).

## Commands

`pnpm turbo run lint typecheck test`; `node scripts/build-catalog.mjs --pdf` then `--check`; `pnpm --filter @expense-planner/web build`; the affected Playwright specs in three browsers; the sync cloud tests on the local stack; the Android release build and the affected Maestro flows. CI runs on the PR when it is ready for review (about 20 minutes a run).

## Risks

- A migration on both local databases and a new cloud table: tested on an existing database and on the local stack, as goals were. No financial table changes.
- An older app on a second device ignores the preferences table, as it does other newer tables (ADR-018).
- Home's desktop columns stay fixed; a user moving a section from one column's top to another's sees it move only within its column (D3).

## Decisions for the owner

- **D1:** one PR for both items, committed in steps. *Recommended.*
- **D2:** "Coming up" shows overdue confirmations, the next 7 days of recurring dates and debts due within 7 days or overdue, at most 5 rows, in the Home currency. *Recommended.* Alternative: 30 days.
- **D3:** preferences per form factor (phone, desktop), as F-15.16 says; desktop keeps its two columns. *Recommended.*
- **D4:** a new synced `dashboard_preferences` record with a derived id (local migration and cloud table). *Recommended.* Alternative: keep preferences on the device only, with no sync.
- **D5:** on a clash the newer change wins, with no review entry. *Recommended.*
- **D6:** preferences go into backups (format 5). *Recommended.* Alternative: leave them out, so no new backup format.
- **D7:** correct the Hijri sync note, and add EP-103 (sync profile settings) as its own later item. *Recommended.*

## Implementation notes (2026-12-01)

Choices made within the approved plan; the owner reviews them with the PR.

- Coming up orders by date, so overdue rows come first; within a day, waiting confirmations, then scheduled dates, then debts. A waiting confirmation due today is not marked "Overdue"; only an earlier date is. "See all (n)" gives how many rows there are in the Home currency.
- A rule saved today whose 09:00 has passed shows once catch-up runs (on open, return, or every 5 minutes, EP-018 D8), as on S20.
- A debt row shows what is still owed, as "Due to you" or "You owe", never as income or expense (ADR-004).
- Home preferences store Quick actions, Wallets and Recent transactions as sections too, so all eleven can be hidden and ordered. A section a newer app adds, and the record does not name yet, appears in its default place.
- The Customize switches show the saved value: a change applies once it is saved and read back (a few milliseconds). A change made meanwhile on another tab or device is refused with a message, and the sheet shows the current choices.
- Restore default keeps sections stored by a newer app (ADR-018).
- Sync: the newer side is decided by each change's `updatedAt`; fields only one side changed still merge. When this device's change loses, its queued changes to the record are dropped.
- Android S20 now takes a `tab` link parameter, so See all opens Upcoming even when S20 is already open in the More stack (found by the Maestro flow).
- Web screenshots: `DESIGN_SCREENSHOTS=1` design-review spec, "Batch 8"; Android: `home-b8.yaml` and `home-b8-ar.yaml`. All in docs/design/screenshots/batch-8/.
