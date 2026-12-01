# EP-039 plan: tags, events and trips

- Backlog: EP-039 (P1, R2). Tags follow ADR-020 (accepted). Events follow the events section of ADR-033 (proposed), which this plan moves into a new ADR-045, proposed with it (D1).
- Dependencies: EP-036 (record links, annotate) and EP-037 (indexed lookups), both done. `record_links` already lists `tagged → tag` and `forEvent → event`, and `event hasParticipant → person` (contracts, `recordLink.ts`).
- It unblocks EP-061 (Events & Trips dashboard, S25) and the tag facet that EP-045 and EP-017 later reuse.
- Status: approved by the owner on 2026-12-01 with D1 to D11 as recommended. ADR-045 is written (docs/adr/ADR-045.md) and stays proposed until the owner accepts its text.

## 0. Why EP-039 first (comparison of the three R2 candidates)

| | EP-039 tags and events | EP-038 loans and installments | EP-017 receipts with line items |
|---|---|---|---|
| Scope | Two new settings-class tables (tags, events), links that already exist, S04 fields, S19 facets, two new screens | Financed purchases (`affectsBalance: false` expense that always counts), schedules and schedule versions, early repayment, correction command across purchase and debt, overdue, reminders | Receipt and line-item tables, quantities and unit prices, transaction groups (one purchase from several wallets, one atomic command), duplicate warnings, S18 |
| Dependencies | All done | All done (EP-016, EP-018, EP-033). The capital-asset half of ADR-021 needs an asset record (EP-042), so it would wait | All done for receipts (EP-048, EP-094). Asset attachments need EP-042 |
| ADRs | ADR-020 accepted; events need ADR-033's section accepted (as ADR-045) | ADR-021 accepted; ADR-030 proposed with two open questions | ADR-033 proposed with four open questions; ADR-022 accepted for groups |
| Ledger change | None. Metadata only, never posts (ADR-020) | New posting shapes, a new atomic correction, a reporting-rule exception, cross-device review cases | Transaction groups post several entries in one command; lines never post |
| Risk | Low: no balance, budget or report figure can change | High: the ADR-021 invariants must hold after every command and every sync conflict | Medium: exact decimal quantity × price, a new atomic multi-wallet command, backup and sync for new tables |
| Size | One plan, two PRs | Likely three PRs (core, corrections and schedules, screens) | Two or three PRs |

**Recommended order: EP-039, then EP-038, then EP-017.**
- EP-039 is the safest item, adds daily value (tag a trip, see what it cost), and uses links and annotate that are already built and tested.
- EP-038 is the most valuable financially but the riskiest. It goes second, with ADR-030 settled first. Its capital-asset half waits for EP-042; everyday financed purchases, loans and schedules do not.
- EP-017 goes last: ADR-033's receipt rules are still open, and its asset attachments and products (EP-045) build on modules not yet started.

## 1. Scope

### What the user can do
- **Tags.** Add free labels to an income or expense on S04, under "More details": pick from existing tags or type a new one. Several tags per transaction.
- **Events.** Create an event or trip (S29) with a name, start date, optional end date, optional note, optional budget (amount and currency) and optional participants (people, ADR-028). Link an income or expense to one event on S04.
- **S29 Events** under More: a list (current and upcoming first, then past, archived in a closed section) and a detail page with:
  - spending: gross expenses, refunds, net, per currency (refunds net through their original's links, ADR-033);
  - budget versus actual, in the budget's currency only; other currencies shown apart, never converted;
  - spending by category (split transactions count by their lines, ADR-022);
  - the linked transactions, opening S03 filtered to the event;
  - participants.
- **S30 Tags** under More: rename, delete, and see how many transactions use each tag; a tap opens S03 filtered to it.
- **S03 and S19.** New Tag and Event facets, and chips for them. S10 takes the same facets through the shared filter engine (EP-052).
- **S05** shows the transaction's tags and event. S03 rows show the event as a mark; tags show on S05 only, to keep rows short.

### What never happens
- **Nothing posts.** Adding, changing or removing a tag or event is a metadata change: no ledger entry, no reversal, Edited shown (ADR-020).
- **No total changes.** Event totals and tag totals are views; they never add to overall spending, and a transaction with several tags counts once in any total (ADR-024, INV-D6).
- **Event budgets stay apart.** They never join S08 or "total budgeted" (ADR-033).
- **No conversion.** An event's spending in another currency is never converted to its budget's currency (ADR-001).

### How it is built
- **Contracts:** new `TagSchema` (name 1–40 characters) and `EventSchema` (name, `startDate`, `endDate` or null, note, `budgetMinor` and `budgetCurrency` both set or both null, `archived`), with `recordMeta`. History filter gains `tagIds` and `eventIds`.
- **Tag identity:** a tag's id is derived from the profile and its normalized name (UUID v5, as ADR-016 and ADR-020 do for occurrences and links), so two devices that create "Travel" offline make one tag (D4).
- **Commands:** `tag.create`, `tag.rename`, `tag.delete` (tombstones the tag and its links in one write), `event.create`, `event.update`, `event.archive`, `event.delete` (the same). Linking uses the existing `recordLink` commands through `transaction.annotate`.
- **Domain:** `eventSummary(event, transactions, refunds, links)` (gross, refunds, net, per currency, by category, budget used) and the facet matching in the shared filter; pure and tested.
- **Storage:** new `tags` and `events` tables on SQLite (migration) and IndexedDB (next schema version), and in the cloud (migration with RLS, version trigger and `server_seq`, built without `LIKE … INCLUDING ALL`, which caused EP-100; the EP-100 schema guard covers them).
- **Sync:** tags and events sync as settings-class records (field merge, ADR-020). `sync-push` checks that a link's tag or event exists for the account.
- **Backups:** format 5 adds the two tables; format 1 to 4 files still open with them empty; an older app refuses format 5 (ADR-018).
- **CSV and Excel:** new `tags` and `event` columns (D7).

## 2. Decisions for the owner

| # | Question | Recommended | Alternative |
|---|---|---|---|
| D1 | ADR | ADR-045 "Tags and events", proposed with this plan, taking the tags and events section out of ADR-033 (as ADR-042 did for photos). ADR-033 stays proposed for receipts, merchants and products | Accept ADR-033 whole now, with its receipt questions still open |
| D2 | PRs | Two in turn, with a stop after each: PR A is the core (contracts, domain, application, storage, cloud, sync, CSV, backup); PR B is the screens on web and Android | One PR |
| D3 | What can carry tags and events | Income and expenses, split ones and debt interest included. A refund follows its original's links; an unlinked refund has none. Transfers and movements later | Transfers too |
| D4 | Two devices create the same tag offline | One tag: its id comes from the normalized name. Renaming keeps the id; renaming to a name already in use is refused | Random ids, and the user merges duplicates by hand (needs a merge feature) |
| D5 | Events per transaction | One | Several (an expense on two overlapping trips) |
| D6 | Event spending figure | Net of refunds, with gross and refunds shown apart; budget use stops at 0%, as in ADR-025 | Gross only |
| D7 | CSV | `tags` column (names joined by "; ") and `event` column (name); import creates missing tags and events by name. Excel gets the same columns | Leave tags and events out of CSV |
| D8 | Templates and recurring rules | Carry no tags or events in this item (as EP-048 D6) | Add them to templates and rule versions (schema change on both) |
| D9 | Spending by participant (F-10.04, proposed) | Wait for EP-040, when attribution shares have screens; S29 lists participants only. Today no transaction has shares, so every amount would show as unassigned | Show it now, all unassigned until EP-040 |
| D10 | Screens | S29 Events and S30 Tags under More (S21 to S27 stay reserved for dashboards; S25 stays EP-061's richer dashboard) | Tags managed inside S16 Settings |
| D11 | Suggesting an event on S04 | The event picker lists events whose dates cover the transaction's date first; nothing is linked unless the user picks it | Preselect the current event |

## 3. Affected modules and files
- `packages/contracts`: new `entities/tag.ts`, `entities/event.ts`; `commands.ts`, `history.ts` (facets), `compatibility.ts` (known versions), `sync.ts` (tables), `index.ts`.
- `packages/domain`: new `events.ts` (summary, budget use), `tags.ts` (name normalization and derived id); `history.ts` (facet match), `analytics.ts` / statistics filter.
- `packages/application`: new `tags.ts`, `eventsModule.ts` (named to avoid the existing `events.ts`, which holds commit change events); `transactions.ts` (form ↔ links), `history.ts`, `statistics.ts`, `conflicts.ts` (S17 review shows tag and event records), `dataExport.ts`, `dataImport.ts`, `xlsx.ts`, `backup.ts` (format 5).
- `packages/data-access`: repositories `tagRepository.ts`, `eventRepository.ts`; SQLite schema and migration; IndexedDB version 17; `recordLinkRepository.ts` (lookup by target); conformance tests.
- `packages/ui`: messages in English and Arabic; `historyChips.ts` (tag and event chips); `navigation.ts` (S29, S30 in `MORE_ITEMS`).
- `supabase/migrations`: one migration for `tags` and `events`. `supabase/functions/sync-push`: link target check.
- PR B screens (web and Android): S04 "More details" (tag chips, event picker), S05, S03 rows and S19 sheet, S10 filter, new S29 list, detail and editor, new S30.
- No new dependency.
- Docs: ADR-045, `docs/ep-039/verification.md`, catalog (F-10.01 to F-10.05, F-11.01, F-11.02), BACKLOG, CHANGELOG, DECISIONS, both screen inventories.

## 4. Risks
1. **A report adds event or tag totals to overall spending, or counts a multi-tag transaction twice.** Domain tests feed one transaction with three tags and an event through every report and check each total once.
2. **An older app receives tags, events or links to them.** It must keep syncing, show nothing new and lose nothing. Tested in the sync suite with `KNOWN_SCHEMA_VERSIONS` set back, as for EP-048.
3. **Derived tag ids and case.** "travel" and "Travel" give the same id; the stored name is the first one typed. Arabic has no case, so normalization is NFKC, trim, collapse spaces, then lower case. Unit tests cover both languages.
4. **Deleting a tag or event with many links** writes every link tombstone in one transaction; measured against the EP-037 benchmark at 50,000 entries.
5. **The cloud migration** repeats EP-100's mistake. Mitigated by plain `CREATE TABLE` and the EP-100 schema guard test.
6. **S04 length.** Tags and event sit inside the closed "More details", so the form does not grow by default.

## 5. Tests
- **Domain:** tag name normalization and derived ids (English, Arabic, spacing); event summary per currency with gross, refunds and net, a split expense by lines, a refund of an event expense in a later month, budget use stopping at 0%, a second currency kept apart; facet matching (any of the chosen tags; event); a three-tag transaction counted once.
- **Application:** create, rename (refused onto an existing name), delete with links; annotate adds and removes links with no ledger entry and shows Edited; a retry replays; CSV round trip into an empty profile gives the same tags and events (Batch 5 D1); Excel columns; backup format 5 round trip, and a format 4 file still restores.
- **Data access:** conformance tests for both repositories on SQLite and IndexedDB; migration keeps existing data.
- **Sync (local stack):** tags, events and links sync between two devices; the same tag created on both converges to one; a rename on both goes to review; a second account cannot read or write them; the EP-100 schema guard passes.
- **Web E2E** (PR B, three browsers, English and Arabic): tag and link an expense to a trip, check S05, S03 filter and chips, S29 totals and budget, delete a tag.
- **Maestro** (PR B): the same on Android, plus `s04-keyboard` and `transactions-at01` again.
- **Screenshots** (PR B): S29, S30, S04 "More details" and S19 in English and Arabic, light and dark, phone and desktop; 200% text.

## 6. Commands
- `pnpm -s turbo run lint typecheck test` and `pnpm -s format:check`
- `pnpm -C packages/sync test` against the local stack (`supabase start`, `supabase db reset`, functions served)
- PR B: `pnpm -C apps/web exec playwright test` (affected specs), `pnpm -C apps/mobile run android:release` and the affected Maestro flows
- `node scripts/build-catalog.mjs --pdf`, then `--check`

## Appendix: ADR-045 draft (proposed with this plan)

**ADR-045: Tags and events.** Status: Proposed. Takes the "Events and trips" and "Tags and merchants" (tags only) sections out of ADR-033, which stays proposed for attachments, receipts, merchants and products.
- A tag is a free label per profile, unique ignoring case, with an id derived from its normalized name. Renaming keeps the id; a name in use is refused.
- An event has a name, a start date, an optional end date, an optional note, an optional budget in one currency, and participants through `hasParticipant` links. It can be archived or deleted; deleting removes its links and never changes a transaction.
- Income and expenses link to tags (`tagged`) and to at most one event (`forEvent`). A refund follows its original's links. Linking is metadata and never posts (ADR-020).
- Event and tag figures are views: they never add to overall spending, never join "total budgeted", count a transaction once, and are per currency with no conversion. Event spending is net of refunds, with gross and refunds shown apart.
- Spending by participant waits for EP-040.
