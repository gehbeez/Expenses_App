# EP-018 implementation plan: recurring transactions (S20)

Date: 2026-11-07. Status: **approved by the product owner on 2026-11-07, with the recommended decisions D1 to D9.** PR A merged as PR #39; PR B was built together with EP-032 and merged as PR #41 (Batch 1, DECISIONS.md 2026-11-07). EP-018 is Done. Implements ADR-016 and ADR-027, with no ADR change. EP-032 (Upcoming, Make recurring) follows with its own plan.

**Delivery:** two PRs, one after the other, with a stop after each.

- **PR A, financial core, no screens:** contracts, recurrence engine, deterministic ids, storage migration, repository and use cases (create, edit from a date, pause, resume, skip, stop, delete, duplicate, catch-up, confirm, skip pending).
- **PR B, screens:** S20 list, rule editor, rule detail with history, pending confirmation (a variant of S04), catch-up summary, catch-up triggers on app open and on a timer, web and Android, English and Arabic.

**Not in EP-018:** Upcoming view and "Make recurring" from S04, S05 and S12 (EP-032; the `sourceTemplateId` field is stored now); reminders, calendar and pause until a date (EP-033); cloud tables and sync of rules, versions and occurrences (EP-019 to EP-022); recurring capital movements and debt postings (ADR-021: a rule cannot post to a debt).

## Records (packages/contracts)

All three carry `recordMeta` (UUID, owner, timestamps, schema version, version, tombstone, device id) and join `KNOWN_SCHEMA_VERSIONS` at 1. `DATA_FORMAT` stays 1: new tables only.

- **`RecurringRule`**: `title`, `postingMode` (`confirm` | `automatic`, default `confirm`), `status` (`active` | `paused` | `stopped`), `timeZone` (the profile's at creation, ADR-005), `pausedAt`, `resumedFrom` (local date), `sourceTemplateId` (nullable, traceability only, ADR-027), `autoSwitchedAt` (set when catch-up hit the cap of 50 and switched the rule to confirm-first). "Completed" is derived, not stored: the end date has passed or the count is used up.
- **`RecurringRuleVersion`**: `ruleId`, `effectiveFrom` (local date), the transaction defaults (the template's fields: type, amount, wallet, destination wallet and amount, category, priority, note, exclude from balance, fee), and the schedule: `frequency` (`daily` | `weekly` | `monthly` | `yearly`), `interval` (every N), `weekdays` (weekly only), `dayOfMonth` (monthly and yearly), `month` (yearly), `anchorDate`, `localTime` (default `09:00`), end (`none` | `until` local date | `count`). The version in force on a date is the one with the latest `effectiveFrom` on or before it.
- **`RecurringOccurrence`**: `ruleId`, `scheduledDate` (local date), `status` (`pending` | `posted` | `skipped` | `cancelled`), `versionId` used, `transactionId` or `transferId` once posted, `blockedReason` (nullable, see D3). Values are not copied into a pending occurrence: confirmation reads the version in force on its date, so a later "from this date" edit applies to pending ones too.

## Engine (packages/domain, pure)

- `occurrenceDates(version, from, to)`: dates of one version's schedule in a range. Month end per ADR-016 (31st → last day; 29 February → 28 February in other years). Weekly with several weekdays, every N weeks, weeks starting Sunday (as EP-012). Never more than the end date or count.
- `dueOccurrences(rule, versions, existing, now)`: dates whose scheduled instant (`instantOf(date + localTime, rule.timeZone)`) is at or before now, minus dates that already have an occurrence, minus dates before `resumedFrom`, minus dates inside a pause. Deterministic, no clock or random input.
- `recurringIds(ruleId, date)`: UUID v5 in a new project namespace. Occurrence id from `ruleId/date`; transaction, transfer and fee ids, the idempotency key and each ledger entry id (by position) from the occurrence id (ADR-027).
- `postingCommand(rule, version, occurrence)`: the `transaction.record` or `transfer.record` command from the version's values only and the scheduled date, `origin: 'recurring'`. Two devices produce the same command apart from `issuedAt` and `deviceId`.
- Validation: a cross-currency transfer rule cannot be automatic; a rule needs a wallet and an amount; category rules as S04 (EP-010).

## Ledger and storage (packages/domain, packages/data-access)

- `LedgerStore.commit` takes an optional id source for one command, so a generated posting gets its derived entry ids. Ordinary commands keep random ids. The domain is unchanged apart from receiving the ids it already receives.
- Posting an occurrence and marking it `posted` are one storage transaction. A retry finds the idempotency key processed and the occurrence posted, and commits nothing (`commitOnce`, as today).
- **Migration 11 (SQLite) and the next IndexedDB version:** create `recurring_rules`, `recurring_rule_versions` and `recurring_occurrences` with owner-scoped indexes (`[ownerId+ruleId+scheduledDate]` unique for occurrences, `[ownerId+status]`). Empty tables; no existing row is read or changed. Upgrade test from a version-10 database.
- `RecurringRepository`: rules with their versions, occurrences by rule and by status, put-if-absent for occurrences (two web tabs catching up at once produce one row).

## Use cases (packages/application)

- `createRule`, `duplicateRule` (new id, same defaults, starts from today), `editRule(fromDate)` (adds a version; earlier posted transactions untouched), `pauseRule`, `resumeRule` (continues from the next scheduled date after today; paused dates are never generated), `skipNext` (writes the next date as `skipped`), `editNext` (writes the next date as `pending` early, so it waits for confirmation even on an automatic rule; the blueprint's "edit next occurrence"), `stopRule`, `deleteRule` (tombstone, after confirmation in PR B).
- `catchUp(now)`: for each active rule, creates due occurrences. Automatic rules post up to 50 per rule per run, each on its own date; past that the rule switches to confirm-first and the rest stay pending (ADR-016). Returns a summary (posted count and amounts per rule, pending count) for PR B's notice.
- `confirmOccurrence(id, form)` posts with the derived ids and the values from the confirmation form (which may differ from the rule); `skipOccurrence(id)`.
- New change event `recurring`; postings also emit `transactions` and `ledger`.

## Decisions for the owner (recommendations)

- **D1, count limit:** a skipped occurrence counts toward an occurrence count; dates inside a pause do not, so a pause extends a count-based rule.
- **D2, when due:** an occurrence is due once its scheduled date at its time (09:00 by default) has passed in the rule's time zone, so nothing is dated in the future.
- **D3, automatic posting that cannot post:** when the wallet is archived or deleted, or the category is archived, the occurrence stays pending with a "needs attention" reason and the user picks a replacement at confirmation, as templates do. The rule keeps its mode.
- **D4, stop and delete:** pending occurrences of the rule become `cancelled` and can no longer be confirmed. Posted transactions are never touched.
- **D5, schedule change in an edit:** allowed. A new schedule counts from its effective date; a value-only edit keeps the old schedule's anchor.
- **D6, rule time:** stored per rule, default 09:00, editable in the rule editor.
- **D7, voided generated transaction:** its occurrence stays posted and is never generated again.
- **D8, triggers (PR B):** catch-up runs when the app opens or returns to the foreground (`AppState` on mobile, `visibilitychange` on web) and every 5 minutes while open.
- **D9, notice (PR B):** after a catch-up that posted or created pending items, S02 shows a dismissible notice ("3 recurring entries posted, 2 waiting for you") linking to S20. S20 sits under More, replacing its "Later" label.

## Risks

- Posting and occurrence write in one transaction needs a hook in `LedgerStore.commit` on both adapters; tested with a crash between steps.
- A daily confirm-first rule left alone for a year makes 365 pending rows; acceptable in R1, measured against EP-037's 50,000-entry seed with 20 rules.
- Time zones and daylight saving: dates use the rule's zone, times follow `instantOf`'s rule.
- Two web tabs catching up at once: covered by put-if-absent and the idempotency key; tested.

## Tests (PR A)

- Domain: schedule worked examples (31st across a year, 29 February over four years, every 2 weeks on Sun and Wed, yearly, until and count ends), pause and resume gaps, version boundaries, ids stable across runs, posting commands identical apart from `issuedAt` and `deviceId`.
- Application, on both adapters: catch-up after 14 days posts 14 entries on their own dates; a second catch-up posts nothing; a crash between posting and marking retries without duplicates; 60 missed posts 50 and leaves 10 pending with the rule switched; pending affects no balance, budget, S02, S08 or S10 figure until confirmed; confirm with an edited amount; skip; editing from a date leaves earlier transactions identical; stop and delete keep posted transactions; cross-currency transfer rule rejected as automatic and confirmed with an arriving amount; archived wallet blocks with a reason; rule with a deleted source template keeps working; validation errors.
- Migration: version-10 SQLite and IndexedDB databases upgrade with every existing row unchanged.

## Commands

`pnpm turbo run typecheck lint test`, `pnpm --filter @expense-planner/data-access test`, `node scripts/build-catalog.mjs --check`. PR B adds the web Playwright suite (`pnpm --filter web e2e`, three browsers) and new Maestro flows for S20 (affected flows only).

## Documentation

BACKLOG.md and backlog.csv status, CHANGELOG, catalog entries F-04.01 to F-04.07 and F-04.10 (statuses by PR and `main`), screen inventory S20, DECISIONS.md for the decisions above, then `node scripts/build-catalog.mjs --pdf`.
