# EP-095 plan: savings goals

- Backlog: EP-095 (P1, R2), F-02.09. Roadmap R9 (2026-11-15): goals only track; they never post.
- ADR-041 (proposed with this plan) holds the rules; this plan holds the work.
- Status: proposed, waiting for the owner's approval. No application code is written before it.

## 1. Scope

### What the user can do
- Create a goal: a name, a target amount, a currency, an optional target date, and where its progress comes from:
  - **Linked wallets:** the goal follows the balance of one or more chosen wallets (for example a "Trip" wallet).
  - **Set aside by hand:** the user records amounts set aside (or taken back) for the goal, with a date and an optional note. These are notes about money already somewhere: they move nothing.
- See each goal's progress: the amount reached, the percentage, what is left, and, with a target date, how much a month it still needs.
- Edit a goal's name, target, date and linked wallets; mark it complete; delete it (with confirmation).
- See a "Goals" card on Home while an active goal exists, linking to the goals screen.

### What never happens
- A goal never posts a ledger entry, never changes a balance, and never counts as income, expense or transfer, in any report, budget or the ADR-024 savings figures.
- Reaching a target changes nothing by itself.
- Deleting a goal, or a set-aside entry, changes no balance.
- No currency conversion: a goal's wallets are in the goal's currency (ADR-001; the ADR-038 rate table is not used).

### What is stored (new tables, no change to existing ones)
- `goals`: the usual record fields (id, owner, timestamps, schema version, tombstone, version, device), plus:
  - name (1 to 80 characters), currency, target in minor units (above zero);
  - an optional target date (a local date);
  - source (`wallets` or `manual`), wallet ids (for `wallets`);
  - status (`active` or `completed`) and when it was completed.
- `goal_entries` (set-aside entries): the usual record fields, plus goal id, signed amount in minor units (positive sets aside, negative takes back), a local date and an optional note (up to 200 characters).
- Progress is never stored; it is worked out on each read in `packages/domain`.

### Sync, backup and CSV
- Both tables sync as settings-class records (EP-021): they are not financial tables, so a concurrent edit merges field by field, and a clash on the same field goes to the S17 review list as today (EP-022).
- The cloud schema gets both tables with RLS, through a new Supabase migration on the local stack only.
- Backups carry both tables. The backup format goes from 3 to 4 (the layout is unchanged). An older app then refuses the file instead of restoring it without the goals (ADR-018). Formats 1 to 3 restore with no goals.
- CSV does not include goals (it exports records that move money).

### Screens (web and Android, English and Arabic, light and dark, phone and desktop)
- **S28 Savings goals** (new screen id; S21 to S27 stay reserved for dashboards):
  - the list of active goals, with Completed goals behind a closed section;
  - the goal form;
  - the goal detail with progress, the linked wallets or the set-aside entries, and actions.
  - It sits under More, after Wallets.
- **Home (S02):** a "Goals" card after the Debts card, only while an active goal exists. It shows up to three goals in the Home currency, with progress bars and "All goals". It is named "Goals" so it is not confused with the Savings card (operating savings, ADR-024).
- Built with the existing Premium Fintech components (progress bar, cards, sheets, wallet picker, empty state with one action); no new dependency.

## 2. Decisions for the owner

| # | Question | Recommended | Alternative |
|---|---|---|---|
| D1 | ADR-041 | Accept as written | Change its text first |
| D2 | Progress source | One per goal: linked wallets **or** set aside by hand, fixed once saved | Both added together in one goal (harder to read; risks counting the same money twice) |
| D3 | Wallet currency | Only wallets in the goal's currency can be linked | Any wallet, converted at the manual rate (an estimate, needs a rate for every currency) |
| D4 | One wallet in two goals | Not allowed while both goals are active: the wallet picker leaves out wallets another active goal uses, and says why | Allowed, with a warning that the money is counted twice |
| D5 | Set-aside amounts | A list of dated entries, add or take back; the total can never go below zero | One editable "amount saved" figure (no history) |
| D6 | Monthly need | With a target date: what is left divided by the whole months left, including the current month, rounded up to the minor unit; past the date, "Target date passed" instead | No monthly figure |
| D7 | Reaching the target | The goal shows "Reached" and keeps tracking; the user marks it complete, which moves it to Completed (and frees its wallets, D4); it can be reopened | Completed automatically when reached |
| D8 | Archived or deleted wallets | An archived linked wallet still counts (its money still exists). A deleted one counts as zero and the goal says it is deleted, with a way to unlink it | Archived wallets stop counting too |
| D9 | Screen and Home | S28 under More, after Wallets; a Home "Goals" card only while an active goal exists | No Home card in this item |
| D10 | Delivery | One PR, committed in steps (core and sync, web, Android, docs) | Two PRs: core with sync, then screens |

## 3. Affected modules and files

- `packages/contracts`:
  - `entities/goal.ts` and `entities/goalEntry.ts` (Zod schemas and limits);
  - `KNOWN_SCHEMA_VERSIONS`, `SYNC_TABLES` and the stored-schema snapshot.
- `packages/domain`: `goals.ts`, with progress, what is left, the monthly need (D6) and the set-aside total (D5). Pure functions with integer minor units and no dates from the clock; tested alone.
- `packages/data-access`:
  - store tables and schemas;
  - SQLite migration 16 (two tables, indexes on goal id);
  - Dexie version 16, with `INDEXEDDB_SCHEMA_VERSION` 16;
  - `GoalRepository` (create, update with version check, complete, reopen, delete, add and delete entries; D4 checked in the commit transaction);
  - the sync row mapping.
- `packages/application`:
  - `goals.ts` use cases and a `goals` change event;
  - progress read from `walletOverview` balances (the same figures as S06);
  - `backup.ts` (format 4; the tables in `TABLES_ADDED_LATER`);
  - Reset data and restore clear the tables as they do every other table.
- `packages/sync` and `supabase`:
  - a migration with `goals` and `goal_entries`, owner RLS, `server_seq` and the version trigger (EP-019 pattern);
  - `sync-push` accepts both tables as non-financial records.
- `packages/ui`: messages in English and Arabic (`goal.*`), an icon (Lucide `target`, already in the set), the S28 entry in `navigation.ts` and `MORE_ITEMS`.
- `apps/web`: the S28 routes (list, form, detail), the Home card, the More entry, and styles.
- `apps/mobile`: the S28 routes and screens, the Home card and the More entry.
- Docs:
  - DECISIONS, ADR-041, BACKLOG and `backlog.csv`, CHANGELOG;
  - both screen inventories, the catalog (F-02.09), the sync protocol note;
  - screenshots in `docs/design/screenshots/ep-095/`.

## 4. Risks

1. **Money counted twice.** The same wallet could back two goals, or the same savings could be entered by hand while also in a linked wallet. D2 and D4 prevent the first two cases. Any other double count is the user's own entry, and the form says set-aside amounts move no money.
2. **"Set aside" read as a transfer.** Copy and the detail screen say plainly that nothing moves and no balance changes; tests check that no ledger entry appears.
3. **Sync of new tables.** This is the first table added since EP-016. Tenant isolation, the two-device merge and an older app receiving rows it does not know (held, ADR-018) are tested on the local stack.
4. **Backups.** Bumping to format 4 makes an older app refuse new files (intended). Tests cover format 3 files still restoring.
5. **Home crowding.** The card shows only while a goal is active, limited to three goals, in the Home currency.

## 5. Tests

- Domain:
  - progress, percentage, what is left and Reached;
  - a negative wallet total (shows 0%, with the amount);
  - the monthly need at month edges, on the target month, past the date, and with rounding up in SAR, KWD and JPY;
  - the set-aside total never below zero;
  - large amounts near the safe-integer limit.
- Repositories (SQLite and Dexie):
  - create, edit and delete; the version conflict;
  - D4 refused in the commit, including a retry;
  - delete leaves tombstones for the goal and its entries;
  - migration 16 keeps existing data; the schema guard snapshot.
- Application:
  - goal progress equals the S06 balances of its wallets;
  - no ledger entry, balance, report, budget or ADR-024 figure changes after any goal action;
  - a deleted wallet counts as zero (D8);
  - change events refresh Home and S28.
- Backup:
  - a format 4 round trip with goals and entries;
  - a format 3 file restores with none;
  - a format 4 file is refused by a format 3 reader (fixture).
- Sync (local Supabase stack):
  - RLS: a second user can neither read nor write goals;
  - a baseline upload; two devices editing different fields merge; the same field goes to review;
  - an unknown-table row on an older app is held.
- Web (Playwright, Chromium, Firefox and WebKit, English and Arabic):
  - create a goal of each kind, add and take back, edit, complete, reopen, delete;
  - D4 in the picker; the Home card;
  - axe on each new screen;
  - layout guards at 320 to 1280 px and 200% text;
  - the design-review screenshots.
- Android (Maestro, English and Arabic): the same flow, the Home card, font scale 2.0, and the screenshots. Jest for the S28 screens.

## 6. Commands

- `pnpm -s format:check`
- `pnpm -s turbo run lint typecheck test`
- `pnpm -C packages/data-access test` and `pnpm -C packages/data-access test:browsers` (migration and repository tests, SQLite and IndexedDB)
- `pnpm exec supabase start` (local stack; images already pulled), then `pnpm -C packages/data-access test:supabase` (RLS) and `pnpm -C packages/sync test:supabase` (sync)
- Web:
  - in `apps/web`: `pnpm -s build`, then `npx playwright test goals.spec.ts` in three browsers;
  - the full web E2E suite once at the end.
- Android:
  - `pnpm run android:release` (JS only, no new native dependency);
  - the new Maestro flows, then the full Maestro suite once at the end.
- Catalog: `node scripts/build-catalog.mjs --pdf` and `--check`.

## 7. Not in EP-095

- Automatic transfers into a goal's wallet, or reminders to save (EP-033 could add one later).
- Goals in other currencies converted at a rate, and combined totals across currencies.
- Shared or family goals (EP-040), goal icons and colours, and charts of progress over time.
