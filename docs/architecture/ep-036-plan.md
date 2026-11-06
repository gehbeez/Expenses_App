# EP-036 implementation plan: metadata edits and record links

Date: 2026-11-05. Status: **plan decisions approved by the product owner on 2026-11-05. Implemented in PR #25, merged 2026-11-06; results are in [docs/ep-036/verification.md](../ep-036/verification.md).**

**Goal:** changing a category, note or priority stops posting reversals (ADR-020), and any record can be linked to another without touching money. There are no module screens.

**What users notice:** a note, category or priority edit no longer adds Reversal rows to S07 history. Figures stay the same. Older reversal rows stay where they are.

## Changes

| Module | File | Change |
|---|---|---|
| contracts | `entities/recordLink.ts` (new) | `RecordLinkSchema`: source type and id, target type and id, link type, and an optional share as `shareBp` or `shareMinor`, never both (ADR-028) |
| contracts | `entities/transaction.ts` | Optional `origin`: `manual`, `template`, `recurring`, `import`, `receipt`, `voice` or `chat` |
| contracts | `ledgerCommands.ts` | `transaction.annotate` (category, note, priority) and `transfer.annotate` (note) |
| contracts | `compatibility.ts` | `record_links: 1`; `DATA_FORMAT` stays 1 |
| domain | `ledger/apply.ts` | The two commands: version check and record update, with no entries |
| domain | New `ledger/fieldClass.ts` | `changeClass(before, input)` returns `none`, `metadata` or `ledger` |
| domain | New `uuidV5.ts` | Pure UUID v5 with SHA-1, using no dependency, checked against RFC 4122 examples |
| data-access | `store.ts`, `sqlite/schema.ts`, `sqlite/sqliteStore.ts`, `indexeddb/dexieStore.ts` | `record_links` and `record_revisions` tables, migration 8 on both adapters |
| data-access | `repositories/transactionRepository.ts` | `annotate` and `annotateTransfer` |
| data-access | `repositories/recordLinkRepository.ts` (new) | Link, unlink, list by source, list by target |
| application | `transactions.ts` | `saveTransaction` picks the command from `changeClass`; new records get `origin` |

**Field classes**

| Class | Transaction | Transfer | Result |
|---|---|---|---|
| Ledger | Kind, amount, wallet, date and time, zone, `affectsBalance`, `inReports` | Wallets, both amounts, date and time, zone, rate, fee | `revise`, as today |
| Category and metadata | Category, note, priority | Note | `annotate`, no ledger entries |
| Both changed | | | One `revise`, as today |
| Nothing changed | | | No command and no new version; S05 opens |

**Rules**
- **Same safety.** `annotate` uses the normal idempotency key and version check, so a stale form gets `VERSION_CONFLICT`.
- **Same checks.** A category must exist, be active and match the kind. Only expenses have a priority. A voided record cannot be annotated.
- **Fees.** A transfer's fee still changes through its transfer, as today (ADR-003).
- **Origin.** It is set once at creation and survives revise and annotate. Existing records keep none, meaning unknown, with no backfill.
- **Links.** The id is UUID v5 of the owner, source, link type and target, so two devices adding the same link create one record. Linking again clears a tombstone. Unlinking sets one. Nothing posts, and the ledger revision does not change.
- **Reports.** They read the current record, so a new category shows at once in S02, S03, S08 and S10.

**Not in EP-036:** tag, event, merchant or person tables and screens (EP-039, EP-040, EP-045); conflict review (EP-022); category allocations (EP-048); cloud tables (EP-019).

## Migration

Migration 8, on SQLite and IndexedDB, only adds a table:

```sql
CREATE TABLE IF NOT EXISTS record_links (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS record_links_owner ON record_links (owner_id, id);
CREATE INDEX IF NOT EXISTS record_links_source ON record_links (source_id);
CREATE INDEX IF NOT EXISTS record_links_target ON record_links (target_id);
```

`origin` is additive under ADR-018: an optional field, no `schemaVersion` change and no data rewrite. Older reversal entries stay.

## Risks

| Risk | Control |
|---|---|
| A ledger field is treated as metadata, so the balance goes wrong | `changeClass` tested field by field; a test fails if a new transaction field has no class |
| OFFLINE-CHAOS-1 counts change | Its edits change amounts, so its expected reversals stand; the Maestro flow and unit test must pass unchanged |
| Existing tests expect a reversal after a note edit | Reviewed one by one; any changed expectation is listed in the PR |
| An older app receives a link | Waits in the EP-021 holding table (ADR-018) |
| A link's target is missing or deleted | Listing returns it; screens handle this when they ship |
| Our own SHA-1 is wrong | RFC 4122 and published SHA-1 test vectors, on Node, Hermes and browsers |

## Tests

| Layer | Test |
|---|---|
| Domain | `changeClass` for each field; annotate posts no entries and raises the version; replay, stale version, voided record, fee, and priority on income; generated sequences mixing annotate and revise keep the balance equal to the sum |
| Domain | UUID v5 and SHA-1 vectors; the same input always gives the same id |
| Contracts | Schemas; FC-11 guard shows `origin` as additive; `record_links` covered |
| Storage | Conformance on SQLite, Chromium, Firefox and WebKit: annotate adds no ledger rows and survives a restart; retry after a restart; link twice gives one record; unlink then link again; migration from version 7 with ledger rows unchanged; failed migration leaves data intact |
| Compatibility | A newer stored transaction stays read-only for annotate (`UPGRADE_REQUIRED`); unknown fields survive annotate |
| Application | S04 note, category and priority edits add no entries; mixed edit reverses once; no-change save posts nothing; S02, S03, S08 and S10 move a category's amount correctly with the same totals; origin set from S04 and from a template |
| Web, mobile | Edit a note and a category: S07 gains no rows, S05 shows the change, balance unchanged; Arabic and English |
| Regression | OFFLINE-CHAOS-1, AT-01, AT-02 and AT-05 unchanged, on web and Android, including an upgrade in place from migration 7 |

## Commands

```bash
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
UPDATE_SCHEMA_SNAPSHOT=1 pnpm --filter @expense-planner/contracts test   # once, then review the diff
pnpm --filter @expense-planner/data-access test:browsers
pnpm --filter @expense-planner/web build
pnpm --filter @expense-planner/web test:e2e
cd apps/mobile && pnpm run android:release                                # JS only
~/.maestro/bin/maestro test apps/mobile/e2e/<each flow>.yaml
```

No new dependency, no network beyond CI, and no cloud change.

## Data-model decisions (product owner, 2026-11-05)

The owner approved both share types in the EP-036 data structure; family screens stay in R2 (EP-040).

- **Fields.** A link holds `shareBp` (basis points) or `shareMinor` (minor units), or neither. A link with both is rejected by the schema.
- **A pure domain check,** `shareSetStatus(links, attributedMinor)`, returns `ok`, `unbalanced` or `mixed`: percentage shares must total exactly 10000, amount shares must sum exactly to the attributed amount, and one set uses one type. EP-036 ships the function and its tests, with no screens.
- **No financial effect.** Links and shares never touch a transaction and create no ledger entries.
- **When a transaction amount changes,** the edit succeeds. Percentage amounts are recalculated when read, and amount shares report `unbalanced` ("needs review") and are never rescaled. This follows ADR-028, still proposed; EP-040 builds the review screen.
- **`people`** is not created here. A link's target type `person` is only a known string, and EP-016 adds the table.

Added tests: a link with both share fields is rejected; `shareSetStatus` over percentage, amount, mixed and rounding cases.

## Decisions (product owner, 2026-11-05)

**A. Extensible link types: approved.** A validated registry in `packages/contracts` lists the supported relationships: source type, link type and target type. It covers assets, debts, people, merchants, events and later modules, and adding a relationship needs no schema change.
- A new local write must match the registry, so an invalid relationship is rejected.
- A stored link with an unknown type, from a newer app, is kept and read-only (ADR-018). It is never dropped or rewritten.
- Links never create ledger entries, whatever their type.

**B. A save with no changes does nothing: approved.** It posts no ledger entry or reversal, does not raise the version, does not change `updatedAt`, and creates no audit event. S05 opens.

**C. Edited indicator: approved.** A genuine category, note or other metadata change raises the version and shows "Edited" on S05. It posts no ledger entries. A category change moves the amount in category reports and budgets at once, with the same overall totals. Tests must cover S02, S03, S08 and S10.

Added tests: the registry rejects an invalid relationship and keeps an unknown stored one; a no-change save leaves version, `updatedAt` and ledger identical; a category change moves budget and report amounts.

## Modification history (product owner, 2026-11-05, OD-40)

**Decided:** an append-only `record_revisions` table, added in migration 8 with `record_links`. Each genuine category or metadata change adds one row: the record, the changed fields, their earlier values, the version and the time. Rows are never changed, and they have no effect on money or the ledger. A save with no changes adds no row. Its sync rule is set in EP-021.

Added tests: a metadata edit adds exactly one revision with the earlier values; a no-change save adds none; a retry adds none; revisions survive a restart; the ledger is unchanged.
