# Screen Inventory

Date: 2026-11-05. Status: part of requirements baseline v1.0 (2026-11-05). S01 to S20 come from the blueprint and do not change; S21 onward are reserved for dashboards. Requirements traceability stays in [docs/architecture/screen-inventory.md](../architecture/screen-inventory.md).

**Delivered** means merged into `main`, on web and Android. **iOS has never been tested on any screen.** Planned screens are descriptions for planning, not designs. Their rules come from the linked ADRs. All users are individuals managing their own money, so "target users" names only what differs.

## Summary

| Screen | Name | Status | Web route | Mobile route | Backlog |
|---|---|---|---|---|---|
| S01 | Welcome and onboarding | Delivered | `/` (first run) | `entry` | EP-008 |
| S02 | Home | Delivered | `/` | `(tabs)/index` | EP-012, EP-050, EP-051, EP-089, EP-053, EP-056 |
| S03 | Transactions | Delivered; a tab since Phase 2B (R4) | `/more/transactions` | `transactions` (tab), `more/transactions` | EP-011, EP-091, EP-048 (split rows) |
| S04 | New or edit transaction | Delivered | `/add`, `/transaction` | `(tabs)/add`, `transaction` | EP-010, EP-015, EP-090, EP-097 (opened by the Android shortcuts and widget), EP-048 (split lines) |
| S05 | Transaction details | Delivered | `/transaction` | `transaction` | EP-010, EP-048 (split lines) |
| S06 | Batch 1: [wallets](screenshots/premium-batch1/web-wallets-en-light-phone.png), [Arabic dark](screenshots/premium-batch1/web-wallets-ar-dark-phone.png); Wallets | Batch 1: [wallets](screenshots/premium-batch1/android-wallets-en-light.png); Delivered; listed first in More since Phase 2B (R4) | `/wallets` | `wallets/index` | EP-009 |
| S07 | Batch 1: [detail](screenshots/premium-batch1/web-wallet-detail-en-light-desktop.png); Wallet details and new wallet | Batch 1: [detail](screenshots/premium-batch1/android-wallet-detail-en-light.png); Delivered | `/wallets/detail`, `/wallets/new` | `wallets/[id]`, `wallets/new` | EP-009 |
| S08 | Batch 1: [budgets](screenshots/premium-batch1/web-budgets-en-light-phone.png), [Arabic dark](screenshots/premium-batch1/web-budgets-ar-dark-phone.png); Budgets | Batch 1: [budgets](screenshots/premium-batch1/android-budgets-en-light.png); Delivered | `/budget` | `(tabs)/budget` | EP-013 |
| S09 | Batch 1: [category sheet](screenshots/premium-batch1/web-budget-editor-sheet-en-light-phone.png); Edit budget | Batch 1: [category sheet](screenshots/premium-batch1/android-budget-editor-sheet-en-light.png); Delivered | `/budget/edit` | `budget-edit` | EP-013 |
| S10 | Batch 1: [charts](screenshots/premium-batch1/web-statistics-en-light-desktop.png); Statistics | Batch 1: [charts](screenshots/premium-batch1/android-statistics-en-light.png); Delivered | `/more/statistics` | `more/statistics` | EP-014 |
| S11 | Categories | Delivered | `/more/categories` | `more/categories` | EP-015 |
| S12 | Templates | Delivered | `/more/templates` | `more/templates` | EP-015, EP-065 (favourites, archive) |
| S13 | Edit template | Delivered | `/template` | `template` | EP-015 |
| None | More menu | Delivered | `/more` | `more/index` | EP-004 |
| S14 | People | Built (web and Android, EP-016) | `/more/people`, `/person`, `/person/edit` | `more/people`, `person`, `person-edit` | EP-016, EP-040 |
| S15 | Debts | Built (web and Android, EP-016) | `/more/debts`, `/debt`, `/debt/edit`, `/debt/pay` | `more/debts`, `debt`, `debt-edit`, `debt-pay` | EP-016, EP-038 |
| S16 | Settings | Built (web and Android, PR #44; app lock PR #58; Reminders sub-page EP-033, PR #74; Export Excel EP-066, PR #75; Hijri dates EP-096, draft PR #76) | `/more/settings`, `/more/settings/rates`, `/more/settings/reminders` | `more/settings`, `more/rates`, `more/settings-reminders` | EP-024, EP-030, EP-031, EP-033, EP-066, EP-096 |
| S17 | Cloud and sync | Built (web and Android, PR #48); changes to review (PR #53) | `/more/sync`, `/more/sync/review` | `more/sync`, `more/sync-review` | EP-020, EP-021, EP-022 |
| S18 | Receipts | Built (web and Android, EP-017, PR #116); merchant and product pickers (EP-045, Batch 12 PR A) | `/transaction/receipt` | `receipt` | EP-017, EP-045 |
| S19 | Search and filters | Delivered | Inside S03 | Inside S03 | EP-011 |
| S20 | Recurring transactions | Built (web and Android, PR #41; reminders and Calendar tab EP-033, PR #74) | Shared tokens, existing form components | None | EP-018, EP-032, EP-033 |
| S21 | Debt & Installment dashboard | Built (web and Android, EP-057, PR #113) | `/more/debt-overview` | `more/debt-overview` | EP-057 |
| S22 | Family Spending dashboard | Not built | None | None | EP-058 |
| S23 | Assets dashboard | Built (web and Android, EP-059, Batch 13 PR B, PR #124) | `/more/asset-overview` | `more/asset-overview` | EP-059 |
| S24 | Investment dashboard | Not built | None | None | EP-060 |
| S25 | Events & Trips dashboard | Not built | None | None | EP-061 |
| S26 | Merchant & Product Price dashboard | Not built | None | None | EP-062 |
| S27 | Net Worth dashboard | Not built | None | None | EP-044 |
| S28 | Savings goals | Built (web and Android, EP-095) | `/more/goals`, `/goal`, `/goal/edit` | `more/goals`, `goal`, `goal-edit` | EP-095 |
| S29 | Events | Built (web and Android, EP-039, PR #88) | `/more/events`, `/event`, `/event/edit` | `more/events`, `event`, `event-edit` | EP-039, EP-061 |
| S30 | Tags | Built (web and Android, EP-039, PR #88) | `/more/tags` | `more/tags` | EP-039 |
| S31 | Merchants | Built (web and Android, EP-045, Batch 12 PR A, PR #118) | `/more/merchants`, `/merchant`, `/merchant/edit` | `more/merchants`, `merchant`, `merchant-edit` | EP-045, EP-062 |
| S32 | Products | Built (web and Android, EP-045, Batch 12 PR A, PR #118) | `/more/products`, `/product`, `/product/edit` | `more/products`, `product`, `product-edit` | EP-045, EP-062 |
| S33 | Assets | Built (web and Android, EP-042, PR #120 and Batch 13 PR A, PR #123) | `/more/assets`, `/asset`, `/asset/edit` | `more/assets`, `asset`, `asset-edit` | EP-042, EP-059 |
| S34 | Investments | Built (web and Android, EP-043, Batch 13 PR D, PR #127) | `/more/investments`, `/holding`, `/holding/trade` | `more/investments`, `holding`, `holding-trade` | EP-043, EP-060 |

Admin portal (`apps/admin`, web only, EP-023 PR B, open PR), outside the S-numbering:

| Screen | Name | Status | Web route | Backlog |
|---|---|---|---|---|
| A01 | Admin sign-in | Built (open PR) | `/` until signed in | EP-023 |
| A02 | Account lookup | Built (open PR) | `/accounts` | EP-023 |
| A03 | Sync health | Built (open PR) | `/sync` | EP-023 |
| A04 | Configuration | Built (open PR) | `/config` | EP-023 |
| A05 | Audit log | Built (open PR) | `/audit` | EP-023 |

## Delivered screens

### S01

**Welcome and onboarding.** Features F-17.01.
- **Purpose:** start with no account.
- **Target users:** new users.
- **Main actions:** choose a language and currency, optional name, continue offline, create a first wallet or skip.
- **Components:** segmented language choice, currency picker, field, primary and secondary buttons, web data notice.
- **Navigation:** shown when no profile exists. Ends at S02.
- **Data:** language, base currency, optional name and first wallet.
- **Rules:** no network needed. Name is 1-80 characters. Web requests persistent storage once.
- **States:** startup loading, field errors, startup error. Empty and offline not applicable.
- **Web and mobile:** web shows the one-time storage notice, mobile does not need it. Web lists currencies natively, mobile uses a picker.
- **Arabic and English:** yes; a mobile direction change reloads the app, after telling the user.

### S02

**Home.** Features F-15.01, F-17.02, F-15.16, F-15.18.
- **Purpose:** the first answer to "how am I doing?"
- **Main actions:** choose period and currency, open filtered transactions, hide the checklist; Customize Home (Batch 8): show, hide and order sections, the period and currency Home opens with, Restore default.
- **Components:** period segmented control, balance card, quick actions, wallet cards, donut and trend charts, transaction rows, cards, checklist (Phase 2C); Coming up card and the Customize Home sheet (Batch 8).
- **Navigation:** Home tab. Income, expenses, categories, priorities and recent rows open S03 or S05; wallet cards open S07; quick actions open S04 with the type chosen, or S12. Coming up rows open S04 (a waiting confirmation), S20 (a rule) or S15 (a debt); See all opens S20 Upcoming.
- **Data:** available cash, opening and closing balance, income, expenses, net cash flow, wallet holdings, wallets (as S06), recent transactions (as S03), priorities, categories, trend.
- **Rules:** one currency and period per view. Reconciles with the ledger. Coming up is expected only and counts in no figure. Sections follow the form factor's preferences (phone: one column; desktop: two columns, order within each); the balance card is always first.
- **States:** loading text, error text, no data message, Getting started checklist.
- **Web and mobile:** the same content; web uses two columns from 1,024 px, mobile one column.
- **Arabic and English:** yes, also at 200% text.

### S03

**Transactions.** Features F-01.12.
- **Purpose:** browse everything by day.
- **Main actions:** search (Enter or the search button), open filters, remove one filter by its chip, clear filters, open an entry, load more, add.
- **Components:** search bar, Filters button, filter chips, one card per day with its totals, the shared transaction row (category icon and colour, written marks: Transfer, Refund, Recurring, Deleted, Needs review); on desktop the rows set out in aligned columns (Phase 2E).
- **Navigation:** More; from S02, S07 and S08 filtered.
- **Data:** rows with amount, category, wallet, time, note preview; daily totals.
- **Rules:** transfers are never summed as income or expense. Voided rows are marked.
- **States:** loading, error, empty, no results with a way to clear.
- **Web and mobile:** the same.
- **Arabic and English:** yes.

### S04

**New or edit transaction.** Features F-01.07 to F-01.10, F-03.02, F-03.03.
- **Purpose:** record income, an expense or a transfer.
- **Main actions:** save, cancel, save as template, add from template, make recurring.
- **Components:** segmented type, large amount field and preview, wallet picker and category tree picker (sheet on phones, dialog on desktop), recent category chips, date and time, note, "More details" (priority, person, exclude toggle), fee; Cancel and Save fixed at the bottom on phones (Phase 2D).
- **Navigation:** Add tab, S05 Edit or Duplicate, S12 Use. Save opens S05. On Android also the app shortcuts (Add expense, Add income, Add transfer) and the Quick add home-screen widget, which open the Add tab with the type chosen; values already typed are kept and only the type changes (EP-097, open PR #77).
- **Data:** the form, and the wallet's currency.
- **Rules:** amount above 0 within the currency's decimals; category matches type; note up to 2,000 characters; different wallets for a transfer. A save posts by what changed: a ledger field posts a reversal and a replacement; a category, note or priority posts nothing; no change does nothing and S05 opens (ADR-020).
- **States:** field errors, version conflict with reload, loading.
- **Web and mobile:** the same pickers on both; web uses `datetime-local`, mobile the native date picker.
- **Arabic and English:** yes; amounts are typed left to right.

### S05

**Transaction details.** Features F-01.13.
- **Purpose:** inspect and correct an entry.
- **Main actions:** edit, duplicate, delete with confirmation.
- **Components:** facts list, amount, badges, confirmation.
- **Navigation:** from S03, S07 and after saving S04.
- **Data:** type, amount, wallet, category, date, priority, note, rate, status, created and updated times, and a "stored on this device" line.
- **Rules:** delete voids through reversals and the record stays as voided. A fee changes through its transfer. "Edited" shows after any genuine change, including a category or note.
- **States:** loading, not found, conflict, voided.
- **Web and mobile:** web uses an inline panel, mobile a native alert.
- **Arabic and English:** yes.

### S06

**Wallets.** Features F-01.01 to F-01.04.
- **Purpose:** see all wallets and balances.
- **Main actions:** open, add, move up and down.
- **Components:** wallet card, totals card, move buttons.
- **Navigation:** Wallets tab.
- **Data:** name, type, currency, balance, per-currency totals.
- **Rules:** totals are per currency, with archived wallets counted and deleted ones not. Totals add credit debt to cash (ADR-026).
- **States:** loading, error, empty.
- **Web and mobile:** the header button sits beside the title on web, below it on mobile.
- **Arabic and English:** yes. **Defect D5.**

### S07

**Wallet details and new wallet.** Features F-01.01, F-01.05, F-01.15.
- **Purpose:** manage one wallet.
- **Main actions:** rename, adjust balance, change opening balance, archive, delete, restore, transfer.
- **Components:** balance, history list, fields, panels, confirmation.
- **Navigation:** from S06.
- **Data:** balance, history with reversals and neutral rows for newer records.
- **Rules:** a wallet in use can only be archived. Actions wait for a refresh, and stale edits show a conflict.
- **States:** loading, not found, conflict, field errors, negative warning.
- **Web and mobile:** the same actions; confirmation differs.
- **Arabic and English:** yes. **Defect D5.**

### S08

**Budgets.** Features F-02.05, F-02.06, F-02.08.
- **Purpose:** planned against actual spending.
- **Main actions:** change month, create, open a budget's transactions.
- **Components:** budget card, meter, status label, month navigation.
- **Navigation:** Budget tab.
- **Data:** limit, spent, remaining, utilization, status, totals.
- **Rules:** approaching from 80%, exceeded from 100%. Nested budgets do not add to totals. Refund netting arrives with EP-063.
- **States:** loading, error, empty.
- **Web and mobile:** the same.
- **Arabic and English:** yes.

### S09

**Edit budget.** Features F-02.05, F-02.08.
- **Purpose:** define a budget.
- **Main actions:** save, archive, restore.
- **Components:** field, currency input, category check list.
- **Navigation:** from S08.
- **Data:** name, limit, currency, categories.
- **Rules:** at least one category; a category is directly in one active budget; overlaps warn.
- **States:** loading, not found, field errors.
- **Web and mobile:** web uses native checkboxes in full-height rows, mobile uses `CheckList`.
- **Arabic and English:** yes.

### S10

**Statistics.** Features F-15.02, F-02.07.
- **Purpose:** explore trends.
- **Main actions:** choose range, grouping and currency; open S03.
- **Components:** pickers, tiles, bars, details.
- **Navigation:** More.
- **Data:** totals, averages, categories, trend.
- **Rules:** one currency at a time; no invented zeros outside the data's coverage.
- **States:** loading, error, no data.
- **Web and mobile:** the same.
- **Arabic and English:** yes.

### S11

**Categories.** Features F-02.01 to F-02.04.
- **Purpose:** manage categories.
- **Main actions:** add, rename, style, move, reorder, archive, restore, delete.
- **Components:** type switch, tree rows, icon and colour pickers.
- **Navigation:** More.
- **Data:** both levels, with icon, colour and archived state.
- **Rules:** two levels; names unique within kind and parent; used categories can only be archived.
- **States:** loading, error, empty, field errors.
- **Web and mobile:** web deletes with `window.confirm`, mobile with an alert.
- **Arabic and English:** yes.

### S12

**Templates.** Features F-03.03 to F-03.06.
- **Purpose:** reuse common entries.
- **Main actions:** use, add, edit, duplicate, delete, search, filter, sort; star a favourite (listed first) and archive (EP-065). Archived templates sit in a closed "Archived (n)" section at the end, with Restore and Delete only, so "Add from template" never offers them.
- **Components:** template card, search, filters.
- **Navigation:** More, and S04 Add from template.
- **Data:** title, type, amount, wallet, category.
- **Rules:** a template never posts. Using one fills S04.
- **States:** loading, error, empty, no results.
- **Web and mobile:** web deletes with `window.confirm`.
- **Arabic and English:** yes.

### S13

**Edit template.** Features F-03.01, F-03.04.
- **Purpose:** save defaults.
- **Main actions:** save, cancel.
- **Components:** the same fields as S04, all optional except title.
- **Navigation:** from S12.
- **Data:** template fields.
- **Rules:** title 1-80 characters. May point at archived items; S04 asks for a replacement.
- **States:** loading, not found, field errors.
- **Web and mobile:** as S04.
- **Arabic and English:** yes.

### S19

**Search and filters.** Features F-17.09.
- **Purpose:** find transactions.
- **Main actions:** apply, reset.
- **Components:** text search, date range, amount range, check lists.
- **Navigation:** inside S03.
- **Data:** the filter.
- **Rules:** AND between facets, OR within one; inclusive dates; filtering never changes records.
- **States:** field errors; results show in S03.
- **Web and mobile:** the same; opens in the shared sheet (bottom sheet on phones, dialog on desktop), with Reset and Apply kept in view; Escape or Close returns focus to Filters on web (Phase 2E).
- **Arabic and English:** yes.

## Placeholder screens

### S16

**Settings.** Features F-01.11, F-17.03 to F-17.06, F-17.12, F-16.07, F-16.13, F-16.17, F-16.18. Built in Batch 4 (EP-024, EP-030, EP-031), PR #44.
- **Purpose:** language, theme, base currency, exchange rates, financial settings, storage status, install, privacy, reset. Export and backup rows come with EP-027 and EP-028.
- **Target users:** all; web users rely on export.
- **Components:** cards with segmented choices (web) or choice lists (Android), selects, a checkbox or switch, menu links, and an inline Reset confirmation with a checkbox.
- **States:** loading, error with Retry, a failed save, storage persisted or not, last export ("Never" until EP-027), install available, iOS steps or installed.
- **Web and mobile:** storage and install are web only. The rates screen is part of S16 on both.
- **App lock (EP-029, PR #58):** an App lock card (PIN, when to lock, change PIN, turn off; biometrics on Android). The lock screen and its "Forgot your PIN?" page cover the app, with no screen id of their own, as they show no data. On web the card says the lock only hides the screen.

### S17

**Cloud and sync.** Features F-16.09 to F-16.11. Sign-in and linking built in EP-020 (PR #48); sync state comes with EP-021.
- **Purpose:** optional account; link this device's profile to it.
- **Target users:** users who opt in.
- **Components:** sign-in form (email, then a 6-digit code), link panel (cases A to D), sign out, delete cloud data. S01 has the same sign-in form. Planned: status list, conflict list (EP-021, EP-022).
- **Data:** the link (account email, linked date) and the session, on this device only, never in backups or exports. Planned: sync state, last synced, pending count.
- **Rules:** no request before the user starts signing in (AT-10). Only "Link this device" uploads, and only the profile row. Sign out keeps local data. Replacing this device's data needs a backup that was made and checked against the current data. An adopted profile shows a notice on S02, S04 and S11 and blocks new categories until sync brings the account's data.
- **States:** not available in this build, signed out, code sent, deciding (A, B, C, D, other account), linked, signed out but linked, error. Planned: synced, pending, conflict.

## Planned screens

Not built. For each, English and Arabic, web and mobile, and every UX state in the [guidelines](UI-UX-GUIDELINES.md) are required.

### S14

**People.** Features F-06.01 to F-06.03. EP-016, EP-040, ADR-028. Built in EP-016: create, edit, archive and restore people, groups, search, a person's debts and transactions. Address-book import is EP-087. Entry: More, and the person picker on S04.

### S15

**Debts.** Features F-08.01, F-08.05 to F-08.09. EP-016, EP-038, ADR-004, ADR-021, ADR-030. Built in EP-016: debts owed and receivable, payments with optional interest, payment history, cancel, write-off and reopen; schedules wait for EP-038. A payment states its wallet effect first. Entry: More, S14, the S02 Debts widget and S07.

### S18

**Receipts.** Features F-12.01 to F-12.07. EP-017, ADR-033. Capture, view, remove, line items, duplicate warning. Permissions asked when used. Entry: S04, S05, assets.
- **EP-045 (ADR-053, Batch 12 PR A):** the merchant is a picker with a search and "Add merchant"; while none is chosen, the free-text merchant name stays. Each item has an optional product picker with "Add product", its search prefilled from the item's description; choosing a product fills an empty description and unit. Choosing a merchant posts nothing.

### S20

**Recurring transactions.** Features F-04.01 to F-04.11. EP-018, EP-032, EP-033, ADR-016, ADR-027, ADR-043. List by status, editor, pending confirmation, history, upcoming. Pending items never look like posted ones. Entry: More, S04, S05, S12. `navigation.ts` still labels it "Later".
- **EP-033 (PR #74):** a Reminder choice in the editor (off, on the day, 1, 2, 3 or 7 days before) shown on the rule detail; Pause opens a sheet with an optional date to resume; a third tab, Calendar: a month grid (a button per day, named with its date and item count, a dot when something falls on it; today outlined; the chosen day filled) and the chosen day's items (scheduled, waiting, recorded, skipped, debt due dates), each linking to its rule or debt. Previous and next month within 12 months back and 366 days ahead; Today when another month shows. No totals on the calendar. Arabic runs right to left.

### S28

**Savings goals.** Feature F-02.09. EP-095, ADR-041. Built in EP-095: active and completed goals, the goal form, and a goal's detail.
- **Purpose:** track progress towards a target; a goal never posts, and never counts as income, expense or transfer.
- **Main actions:** add, edit, mark complete, reopen, delete; on a goal set aside by hand, record an amount set aside or taken back, and delete one.
- **Components:** progress bar with what is reached of the target and the percent, what is left or Reached, the monthly need with a target date; linked wallets with their balances, or the set-aside entries with an add form.
- **Navigation:** More (after Wallets), and the Home Goals card while an active goal exists.
- **Data:** `goals` and `goal_entries`; progress from the S06 balances of the linked wallets, or the entries' total.
- **Rules:** one source per goal, fixed once saved; wallets in the goal's currency only; a wallet backs one active goal; the set-aside total never goes below zero; an archived wallet counts, a deleted one counts as zero.
- **States:** loading, error with Retry, empty with one action, field errors, a rule refused next to Save, completed.
- **Web and mobile:** the same; Android uses the native confirmation dialog for deletes.
- **Arabic and English:** yes.

### S29

**Events.** Features F-10.01 to F-10.03. EP-039, ADR-045. Built in EP-039 PR B.
- **Purpose:** group incomes and expenses under an event or trip, with an optional budget; linking posts nothing.
- **Main actions:** add, edit, archive or restore, delete (asks first, naming how many transactions lose the link).
- **Components:** list in Current and upcoming, Past and a closed Archived (n) section, each row with dates, net spent and a budget bar; detail with a balance card (net spent, Gross and Refunds only when refunds exist, income), budget used, left or over, other currencies on their own card (never converted), spending by category, participants, the newest 5 transactions and "See all (n)" to S03 filtered.
- **Navigation:** More (after Savings goals); S05 links an event to it.
- **States:** loading, error with Retry, empty with one action, field errors, archived.
- **Web and mobile:** the same; Android uses the native confirmation dialog.
- **Arabic and English:** yes.

### S30

**Tags.** Feature F-11.01 and F-11.02. EP-039, ADR-045. Built in EP-039 PR B.
- **Purpose:** the user's own labels; a tag never changes an amount or a balance.
- **Main actions:** add, rename (a name in use is refused), delete (asks first, naming the count); a tap opens S03 filtered to the tag.
- **Components:** rows with the count of posted transactions; a search when there are more than 10. S04 picks tags in a sheet with a search, check boxes and "Add tag" from the search, the chosen ones as removable chips.
- **Navigation:** More (after Events); S05 tag chips open S03 filtered.
- **Web and mobile:** web keeps Rename and Delete in a row menu; Android shows them as compact buttons under the row.
- **Arabic and English:** yes.

### S31

**Merchants.** Features F-11.03 to F-11.05. EP-045, ADR-053. Built in Batch 12 PR A.
- **Purpose:** the businesses the user buys from, with a note and a rating (1 to 5, on the merchant, M8); linking a merchant posts nothing.
- **Main actions:** add, edit (a name in use is refused), delete (asks first; transactions and receipts stay); "Add as merchant" on a merchant name typed on a receipt (M3: nothing is created by itself).
- **Components:** list with a search and each merchant's spending this month (expenses less refunds, per currency); "From your receipts" with names not yet merchants; detail with rating, note, spending by month per currency (each month opens S03 for that month, currency and merchant), the latest transactions with "See all" to S03, and the products bought there with their latest price.
- **Navigation:** More (after Tags); S04 and S05 (More details: Merchant, on income and expenses); S03 and S19 merchant filter and chip.
- **States:** loading, error with Retry, empty with one action, field errors.
- **Web and mobile:** the same; Android uses the native confirmation dialog.
- **Arabic and English:** yes.

### S32

**Products.** Features F-14.01 to F-14.05. EP-045, ADR-053. Built in Batch 12 PR A.
- **Purpose:** what the user buys, with prices from confirmed receipts, per currency and comparable unit, never converted (M5, M6).
- **Main actions:** add, edit (a name in use is refused), delete (asks first; receipt items keep their text).
- **Components:** list with a search and each product's latest price; detail with brand and default unit, then one card per currency and unit group: latest and lowest price (with its merchant and date), the change since the previous purchase, and the price history. A unit that is not mass, volume or count compares only with itself, on its own card.
- **Navigation:** More (after Merchants); S18 product picker; S31 detail lists the products bought there.
- **States:** loading, error with Retry, empty with one action, no prices yet.
- **Web and mobile:** the same; Android uses the native confirmation dialog.
- **Arabic and English:** yes.

### S33

**Assets.** Features F-07.01 to F-07.04, F-07.07 and F-07.08 (part 1). EP-042, ADR-019, ADR-023. Built in Batch 12 PR B.
- **Purpose:** what the user owns (a vehicle, property, land or other), with its estimated value and the user's share; never income or expense (A3).
- **Main actions:** add (bought with money from a wallet, or already owned or received); edit details, or fix how it was acquired; add or delete valuations and ownership changes (never edited, Q2); sell (cash into a wallet) or close (lost or written off, no cash); undo a sale or closing; delete only when no money moved (Q1, A6).
- **Components:** list with per-currency totals of the full value and the user's share, and "Sold or closed (n)" closed by default; detail with estimate, share, valuation date, what was paid and from where, sale and gain or loss (shown only), valuations, ownership changes, the linked income and expenses, and the money moved.
- **Navigation:** More (after Savings goals); S04 Asset field under More details and S05's asset line; S07 asset purchase and sale rows open it.
- **States:** loading, error with Retry, empty with one action, field errors, not found.
- **Web and mobile:** the same; Android uses the native confirmation dialog; web binds every action to its asset (ADR-047).
- **Arabic and English:** yes.

### S34

**Investments.** Features F-09.01 to F-09.06. EP-043, ADR-023, ADR-031. Built in Batch 13 PR D (PR #127).
- **Purpose:** gold held and wallets tracked as investments, with cost, value where a valuation exists, and realized and unrealized gains as investment performance, never income or expense.
- **Main actions:** buy gold (a new holding or more of one), sell part or all, void a trade (then enter it again), add or delete a dated price, edit a holding's name and note, delete a holding with no trades. On S07 of a bank or other wallet in another currency: start or stop tracking (with a warning first), set the opening cost (empty means unknown, never zero), Buy and Sell as transfers in S04.
- **Components:** per-currency totals for gold and for investment wallets (cost, value of the valued ones with "n of m valued", unrealized and realized gains, and an incomplete notice); holding rows; holding detail with grams held and pure gold, cost of what is held, average cost per gram, value, gains, the price used and its date, trades (weight as entered, cash, charges, cost removed, gain, conversion), voided trades closed, and prices; the trade form with a live preview.
- **Valuation status (Q2):** "Recent recorded valuation" (0 to 7 days), "Estimated valuation" (8 to 30) and "Outdated estimate" (over 30, as a warning), each with its date; "Valuation unavailable" with Add price or Add rate. Display only.
- **Navigation:** More (after Assets dashboard); S07 trade rows open their holding; S07's Investment section links to S34.
- **States:** loading, error with Retry, empty with one action, field errors, not found.
- **Web and mobile:** the same; Android uses native confirmation dialogs; web binds every holding action to its holding (ADR-047).

### A01 to A05 (admin portal)

**Admin portal.** Feature F-16.12. EP-023, ADR-008. Built in EP-023 PR B (open PR); the server is PR A (PR #144).
- **Purpose:** the few jobs of the people who run the service, with no access to anyone's financial data. Every permission is checked on the server; the app holds only the anon key.
- **A01 Sign-in:** email code (no account is created from this page), then the authenticator app: the first sign-in shows a key to add to the app, later ones ask for the code only. An account with no admin role is turned away before any second factor.
- **A02 Account lookup (`support`):** by exact email or account id, no list; each lookup is audited. Shows the id, email, dates, status, whether a device is linked, whether it is an admin account and the last sync times and refusal. Suspend or Restore with a reason from a fixed list, then a confirmation.
- **A03 Sync health (`operations`):** counts only: accounts that synced in 24 hours and 7 days, suspended accounts, uploads by result, the latest refusals by account id.
- **A04 Configuration (`platform`):** the minimum data format, changed after a confirmation.
- **A05 Audit log (`auditor`):** newest first, 50 at a time, read only.
- **Navigation:** a header (title, language, signed-in email, Sign out) and only the sections the caller's roles allow. A section opened by its address without the role shows "Not allowed", from the server's refusal.
- **States:** loading, error with Try again, not found, not allowed, field errors.
- **Web only:** English and Arabic, light and dark from the device, logical layout so Arabic mirrors; the session is kept in the tab (sessionStorage).
- **Arabic and English:** yes.

### S21

**Debt & Installment dashboard.** Features F-15.07. Keeps expenses, cash payments and obligations apart (ADR-021). Entry: More (after Debts), S15 and Home's Debts card.
- **Layout:** what I owe and what is owed to me as of today (navy cards with overdue, the next 30 days and expected interest), then Coming up (overdue first), then the period's figures, each on its own card: expenses from debts, cash paid, money borrowed, money lent and received, non-cash reductions; then the open debts each way with cash-only progress.
- **Filters:** This month (default), Last month, This year, All time, a custom range; one currency at a time.
- **Drill-down:** expenses and charge income open S03 on the Debt-related filter; cash figures point to S15, as debt payments are not transactions.
- **Web and mobile:** web uses two columns from 1,024 px; Android one column.
- **Arabic and English:** yes.

### S22

**Family Spending dashboard.** Features F-15.06, F-06.07. Totals by person, saying when rows can overlap. Entry: dashboard list.

### S23

**Assets dashboard.** Features F-15.03, F-07.06. Read only; posts nothing (ADR-029). Entry: More (after Assets) and the S33 totals card.
- **Layout:** your ownership value as of the period's end first, with the full value, cost still held and unrealized gain apart (navy card), and a note when some assets' cost is unavailable; your value by type (bars, never negative); upcoming recurring costs linked to an asset for the next 30 days from today, labelled as a forecast; then the period's figures, each on its own card: linked income and costs (gross, returns and refunds, net) and gains on sales (part and full, voided and undone left out, unknown cost counted apart); then the assets held, each with its share, full value, valuation date and gain or "Cost basis unavailable".
- **As of a date:** ownership, valuations, depreciation, part sales and disposals dated after the period's end are not used.
- **Filters:** This month (default), Last month, This year, All time, a custom range; one currency at a time, never converted.
- **Drill-down:** linked income and costs open S03 on a new Assets filter (S19), whose rows and day totals equal the figures; refunds and returns follow their original's asset.
- **Web and mobile:** web uses two columns from 1,024 px; Android one column.
- **Arabic and English:** yes.

### S24

**Investment dashboard.** Features F-15.08, F-09.07. Cost, value and gains; value hidden when a rate is missing. Entry: dashboard list.

### S25

**Events & Trips dashboard.** Features F-15.09, F-10.02 to F-10.05. Budget against actual; event totals never add to overall spending. Entry: dashboard list.

### S26

**Merchant & Product Price dashboard.** Features F-15.10, F-11.05, F-14.02 to F-14.05. Per currency and unit, no inferred conversion. Entry: dashboard list.

### S27

**Net Worth dashboard.** Features F-15.04. Each item counted once; combined totals only as labelled estimates. Entry: dashboard list.

## Screenshots

These are **actual screenshots of implemented screens**, not proposed designs. Web images were taken on 2026-11-05 from `main`, with invented data. Android images come from earlier backlog items and may predate later changes.

| Screen | Web | Android |
|---|---|---|
| S02 | Phase 2C: [phone](screenshots/premium-phase2c/web-home-en-light-phone.png), [desktop](screenshots/premium-phase2c/web-home-ar-dark-desktop.png); [Checklist](screenshots/web-s02-checklist.png), [tablet](screenshots/web-tablet-s02.png), [dark phone](screenshots/webphone-dark-s02.png) | [Dashboard](../ep-012/android-dashboard.png), [checklist](../ep-012/android-checklist.png); Phase 2C: [Home](screenshots/premium-phase2c/android-home-en-light.png), [200% Arabic](screenshots/premium-phase2c/android-home-ar-text200-1.png) |
| S03 | Phase 2E: [phone](screenshots/premium-phase2e/web-transactions-list-en-light-phone.png), [desktop](screenshots/premium-phase2e/web-transactions-list-en-light-desktop.png), [chips, Arabic dark](screenshots/premium-phase2e/web-transactions-chips-ar-dark-phone.png); [History](screenshots/web-s03-history.png) | Phase 2E: [list](screenshots/premium-phase2e/android-transactions-list-en-light.png), [filters](screenshots/premium-phase2e/android-transactions-filter-sheet-en-light.png), [chips, Arabic dark](screenshots/premium-phase2e/android-transactions-chips-ar-dark.png); [History](../ep-011/android-history.png), [empty](../ep-011/android-empty.png), [no results](../ep-011/android-no-results.png), [voided](../ep-011/android-voided.png) |
| S04 | Phase 2D: [phone](screenshots/premium-phase2d/web-add-filled-en-light-phone.png), [Arabic dark](screenshots/premium-phase2d/web-add-filled-ar-dark-phone.png); [Phone](screenshots/webphone-s04-editor.png), [Arabic](screenshots/webphone-ar-s04.png) | Phase 2D: [new expense](screenshots/premium-phase2d/android-add-filled-en-light.png), [200% Arabic](screenshots/premium-phase2d/android-add-ar-text200-1.png); [From a template](../ep-015/android-from-template.png) |
| S05 | [Phone](screenshots/webphone-s05-detail.png); EP-048 split: [phone](../ep-048/web-s05-split-en-light-phone.png), [Arabic dark desktop](../ep-048/web-s05-split-ar-dark-desktop.png) | [Detail](../ep-010/android-at01-detail.png); EP-048 split: [en](../ep-048/android-detail-en.png), [ar](../ep-048/android-detail-ar.png) |
| S06 | [Wallets](screenshots/web-s06-wallets.png), [empty](screenshots/webphone-s06-empty.png), [Arabic](screenshots/webphone-ar-s06.png) | [List](../ep-009/android-wallet-list.png) |
| S07 | [Wallet](screenshots/web-s07-wallet.png) | [Detail](../ep-009/android-wallet-detail.png) |
| S08, S09 | [Empty](screenshots/web-s08-budgets-empty.png), [editor](screenshots/web-s09-budget-editor.png) | [AT-05](../ep-013/android-at05.png) |
| S10 | [Statistics](screenshots/web-s10-statistics.png) | [Statistics](../ep-014/android-statistics.png) |
| S11 | [Categories](screenshots/web-s11-categories.png) | [Categories](../ep-015/android-categories.png) |
| S12, S13 | [Templates](screenshots/web-s12-templates.png), [editor](screenshots/web-s13-template-editor.png) | None |
| More, S16 | [More](screenshots/web-more.png), [Arabic](screenshots/webphone-ar-more.png), [placeholder](screenshots/web-s16-placeholder.png) | [Arabic dark](../ep-004/android-ar-more-dark.png) |
| S19 | [Filters](screenshots/webphone-s19-filters.png) | None |
| S01 | Not included | [Arabic](../ep-008/android-ar-step1.png) |
