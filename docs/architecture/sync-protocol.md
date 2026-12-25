# Sync protocol (EP-021)

Plan: [ep-021-plan.md](ep-021-plan.md), approved 2026-11-14. Schemas: `packages/contracts/src/sync.ts`. Local stack only (ADR-008).

## Parts

| Part | Where | Role |
|---|---|---|
| Recorder | `packages/data-access/src/sync/outbox.ts` | Wraps the profile store. On a linked profile, each transaction that writes records adds one outbox item in the same transaction. |
| Engine | `packages/sync/src/engine.ts` | Push (outbox in order), then pull (rows after the cursor, one page per local transaction). |
| Triggers | `packages/application/src/sync.ts` | When sync runs (D8), shared by web and Android. |
| Server check | `packages/sync/src/server.ts` | Replays or checks each change with the domain code, and returns the rows to write. |
| Function | `supabase/functions/sync-push` | Signed-in caller only. Runs the check, then `apply_push()` with the service role. |
| Migration | `supabase/migrations/20261114000000_sync.sql` | Removes direct settings writes (D3); `sync_config`, `sync_owners`, `apply_push`, `pull_changes`. |

## Change set

One local transaction (`kind: 'change'`) or one baseline page (`kind: 'baseline'`):

- `key`: the ledger command's idempotency key, or `change:<uuid>`. The EP-020 profile upload uses `link:<profileId>`.
- `command` and `ids`: the ledger command and the ids it took, in order, so the server can replay it (D2).
- `records`: `{table, baseVersion, record}`. `baseVersion` null means a new record.
- `entries`, `revisions`: as stored.
- `processed`: baseline only. It is empty in R1, because a device does not keep command bodies made before linking.

## Push

`POST /functions/v1/sync-push` with `{dataFormat, profileId, changes[≤50]}`.

1. The caller is checked with the auth server. A banned caller (EP-023, D6), whose token can still be valid, gets `{status: 'refused', reason: 'accountSuspended'}`; so does a caller whose account status is suspended (`ep_push_gate`), and an admin account gets `reason: 'adminAccount'` (D9). Nothing is checked or written. Each push's outcome is counted for sync health (`ep_record_push`); a failure to count never fails the push.
2. Below `sync_config.min_data_format`: `formatTooOld`.
3. Changes are checked in order against the account's data, each also seeing the changes before it:
   - A known key with the same fingerprint is `replayed` and writes nothing (IDEMPOTENCY_REPLAY). A known key with different content is rejected, unless the change is already held (below).
   - Already held: every row the change writes is on the server, the same apart from `createdAt`, `updatedAt` and `deviceId`, comparing each record at the latest version this push brings it to. It is `replayed` too, instead of a key mismatch or `VERSION_CONFLICT`: the same recurring occurrence made on two devices (ADR-027).
   - Every row belongs to `profileId` and passes its schema.
   - An id held by another account gives `ID_TAKEN`.
   - Versions must match: `baseVersion` equals the server's version, and the record moves exactly one version. Otherwise `VERSION_CONFLICT`.
   - A change with a command is replayed with `loadScopedState` and `applyLedgerCommand`. It must give exactly the sent financial records, entries and revisions, or it is `POSTING_MISMATCH`. A ledger rejection is `REJECTED`, with its code.
   - A change with no command may not write financial records, entries or revisions.
   - A baseline page: each financial record against its own entries (`checkBaselineRecord`), and each wallet against its OPENING and ADJUSTMENT entries. Rows the account already holds unchanged are skipped (case B). A debt's movement is replayed without its debt subject, which only the debt's own commands may post, and its debt must be in the same page or already in the account, in the same currency (EP-100).
4. The check stops at the first rejected change; the changes after it get no result.
5. `apply_push(owner, watermark, writes)` takes the account's advisory lock, refuses (−1) if the watermark moved, then writes everything in one transaction. After 3 tries the answer is `retryLater` (D4), and the function logs the name of a unique constraint that kept refusing, never row data (EP-100). Cloud tables made with `LIKE … INCLUDING ALL` copy the profiles' indexes: a new table drops any copied unique index it should not have, and the schema test checks it (EP-100). A second active profile, where the index `profiles_one_active_per_owner` fails, gives `ACCOUNT_HAS_PROFILE`.

A refused push or pull pauses sync with that reason (`accountSuspended`, `adminAccount`) and changes nothing on the device; the outbox stays. Every sync checks again, so a restore lifts the pause.

The device removes an item only after the server answers `applied` or `replayed`. A rejected item is parked, and later items that write any of its records wait behind it (D5). `ID_TAKEN` and `formatTooOld` pause sync. So does any refusal of a baseline page (`uploadRefused`, EP-100): the baseline holds the device's whole history, so it stays queued and nothing on the device changes, instead of being set aside as refused new records (EP-022, D8). Every sync tries it again.

## Pull

`rpc pull_changes(after, max_rows ≤ 1000)` returns `{minDataFormat, rows: [{table, seq, data}]}` in `server_seq` order, limited by RLS to the caller's rows. It first runs `ep_pull_gate()`, which records the pull for sync health; for a suspended or admin account it returns `rows: []` with `refused` set to the reason (EP-023). A migration that replaces `pull_changes` keeps the gate. Each page is applied in one local transaction, together with the new cursor (`cloud.cursor`):

- Records: a newer version replaces the local one when no outbox item waits for that record, and so does a different copy at the same version (an already-held change, so the device takes the first device's row). When one waits, a settings record whose two sides changed different fields is merged, and the waiting item is rebased on the server version (`mergeFields`). Anything else is kept aside as a `conflict` item, and the local change stays.
- A table this app does not know, or a record it cannot store, goes to the `holding` items. Each pull tries them again.
- Entries are appended with `{pulled: true}`, so an unknown type or source is kept and counts in balances. Its date is added to `sync.unknownEntryDates`, which EP-049's incomplete-report count reads.
- Processed commands with an outcome are stored, so a key used on another device replays locally.
- An empty page ends the pull. It also clears `awaitingData` on an adopted profile (EP-020, cases C and D).

## Conflicts (EP-022)

Plan: [ep-022-plan.md](ep-022-plan.md). Engine: `setAside` in `packages/sync/src/engine.ts`; filter: `packages/data-access/src/sync/heldOut.ts`; use cases: `packages/application/src/conflicts.ts`.

- **Setting aside.** A refused change, with every later outbox item that writes one of its records (D9), leaves the outbox and becomes one conflict group (`ConflictGroup`, kept in `sync_items` as `conflict`, this device only, D3). A refusal other than `VERSION_CONFLICT` is set aside right after the push. A version conflict waits for the pull, where a settings record may still merge (D5 of EP-021); whatever is still parked after the pull is set aside then. A pulled server copy no newer than the version a waiting change started from is this device's own change coming back, and is skipped.
- **The synced copy counts (D1).** Each record goes back to the copy it started from (`bases`, now kept for every table). A record the change created is voided and hidden on this device only (D8). The pulled server copy then applies as usual.
- **Held-out entries (D2).** The group's entries stay stored (ADR-002) and are listed in `sync.heldOutEntries`. The store wrapper under every reader leaves them out of entry lists and counts, so balances, daily totals (rebuilt when the list changes), wallet history, reports, uploads and pulls skip them. The list is ordinary meta, so backups carry it.
- **Derived ids.** A recurring posting's entries have ids derived from its occurrence (ADR-027), so the other device's posting of the same occurrence can share an id with a held-out entry. The server's entry is then kept in `sync.replacedEntries` and read in place of the stored one; the stored row never changes.
- **Codes.** `VERSION_CONFLICT` is a `conflict`; `REJECTED` (with the ledger's code beside it) is `rejected`; `POSTING_MISMATCH` and `VALIDATION_ERROR` are `failed`.
- **After each sync.** `autoResolveConflicts` closes groups whose two sides agree in every ledger field and changed different metadata fields, or the same ones to the same values (D5, D6). This device's metadata changes are applied on top of the synced copy as an annotate, or as a settings write. A failure leaves the group for review.
- **Screens (PR B).** The review list inside S17 (`/more/sync/review`, Android `more/sync-review`) shows each group's differing details as the synced version and this device's version (`conflictRows` in `packages/ui`). A banner on S02, S03, S07, S08 and S10 and a "Needs review" mark on S03 rows show while any group waits; S05 shows the record's group. "Add as a new transaction" opens S04 as a duplicate of this device's version (`conflictKey`), and saving it closes the group.
- **Resolving (D4).** `resolveConflict(key, 'keepSynced' | 'useMine')`. Use my version posts this device's values on the synced copy with a new idempotency key: a void, a revise or an annotate, by what differs, or a settings write. It is not offered for a refused new record, a voided synced copy, or a changed refund link. Resolving again finds nothing left to change and only closes the group.

## When sync runs (D8)

`SyncController` (`packages/application/src/sync.ts`), one per open profile, started by the app's `SyncProvider` (web and Android):

- On app open and return to the foreground; 2 s after the last of a burst of saves; every 5 minutes; on Sync now (S17); right after linking.
- Only while linked and signed in. Without both, nothing runs and no cloud client is made (E6).
- After a run that synced, the groups that need no question are merged (EP-022, D5 and D6), and their changes sync next.
- One run at a time. On web, one tab at a time (Web Lock `expense-planner.sync.<profileId>`); a tab that finds it taken skips the run.
- Failures back off 5 s, 30 s, 2 min, then 5 min (`backoffDelay`). Saves and foreground do not shorten a back-off; Sync now does. Offline, changes wait and S17 shows the waiting count.
- An ended session stops sync until the next sign-in.
- A run that pulled rows emits a change event for every entity, so every screen refreshes.

## Device-only state

Kept in `sync_items` (SQLite migration 13, IndexedDB version 13) and in `cloud.*` meta. None of it goes into a backup, and a restore removes it. Removing the link (Delete cloud data) clears the outbox, the cursor, and the conflict and holding items. Signing out keeps them.

## Running locally

```
pnpm supabase start && pnpm supabase db reset
pnpm --filter @expense-planner/sync test:supabase
```

The edge runtime mounts the files a function imports when the stack starts. After adding an imported file, restart the stack (`pnpm supabase stop && pnpm supabase start`).
