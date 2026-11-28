# EP-100 plan: cloud people, debts and payments

- Backlog: EP-100 (P0, R1), critical defect D7. Found in EP-095 (DECISIONS.md, 2026-11-19).
- Status: proposed, waiting for the owner's approval. No migration or code is written before it.
- Local Supabase stack only. No cloud project exists, so no real account is affected yet.

## 1. Root cause (confirmed on the local stack, 2026-11-28)

- Migration 20261112000100 (EP-020) added `profiles_one_active_per_owner`: a unique index on `profiles (owner_id) WHERE deleted_at IS NULL`, so an account holds one active profile.
- Migration 20261115000000 (EP-016) made `people`, `debts` and `debt_settlements` with `LIKE public.profiles INCLUDING ALL`, which copies indexes. Each got the same rule: `people_owner_id_idx`, `debts_owner_id_idx` and `debt_settlements_owner_id_idx`, unique on `owner_id` for live rows.
- The tables made in 20261109000000 were made before that index existed, so they are not affected. EP-095's `goals` and `goal_entries` drop their copies in their own migration.
- The same EP-016 migration also creates `(owner_id, server_seq)` indexes on top of the ones it copied, so each of the three tables has two identical indexes (`…_owner_id_server_seq_idx` and `…_idx1`). This is harmless, but it slows writes for nothing.

What a user sees: on one device, records save and every balance is correct. Once the account is linked, the first person, debt and payment upload. When a push carries a second live one, `apply_push` fails with a duplicate key (23505). `sync-push` reads that as a race, checks again three times, then answers `retryLater`. The device backs off (up to 5 minutes) and sends the same batch again, forever.

- Nothing is lost or wrong on the device, and no other account is affected.
- **Worse than the backlog entry says:**
  - The whole batch waits, not only the second record. Other changes queued after it on that device (transactions, wallets, anything) stop uploading too.
  - The device pushes before it pulls (`engine.ts`, `sync()`), so it also stops receiving the other device's changes.
  - The app counts `retryLater` as a network failure (`packages/application/src/sync.ts`), so S17 says "Can't reach the server", which is wrong.
  - The other device keeps syncing normally.
- The existing cloud tests make one person, debt and payment per account, so they never hit it.

## 2. The fix

One new migration, `supabase/migrations/20261128000000_people_debts_indexes.sql`:

```sql
DROP INDEX public.people_owner_id_idx;
DROP INDEX public.debts_owner_id_idx;
DROP INDEX public.debt_settlements_owner_id_idx;
-- D1: the duplicate (owner_id, server_seq) indexes
DROP INDEX public.people_owner_id_server_seq_idx1;
DROP INDEX public.debts_owner_id_server_seq_idx1;
DROP INDEX public.debt_settlements_owner_id_server_seq_idx1;
```

- Dropping an index changes, deletes or rewrites no row. RLS, triggers, `purge_owner`, the version check and `server_seq` are untouched.
- Earlier migrations are not edited (they have run on the local stack, and would run on a cloud project in order).
- **No app change.** Changes waiting on a device go up at its next sync after the migration, through the normal retry. Nothing has to be cleared or re-sent by hand.

## 3. Checks across the whole schema

- A new RLS-suite test lists every unique index and primary key on `public` tables from `pg_indexes`, and compares it with the intended list: each table's primary key, `profiles_one_active_per_owner`, `processed_commands_pkey` and `sync_owners_pkey`. Any other unique index fails the test, so a copied rule cannot come back unnoticed with a later `LIKE … INCLUDING ALL` (D2).
- The same test checks that no table has two identical indexes.
- Account isolation is rechecked for the three tables: a second account cannot read their rows, cannot write them through `sync-push`, and `purge_owner` removes only the first account's rows.

## 4. Data integrity (before merge)

A check run by hand on the local stack, recorded in `docs/ep-100/verification.md`:

1. Reset the local database to 20261119000000 (before the fix).
2. Through two real sync devices: several wallets and transactions, one person, debt and payment uploaded; then a second person, debt and payment, plus a transaction after them, left waiting with `retryLater` (the defect shown).
3. Snapshot every `public` table: row count and a digest of `(id, version, data)`, plus each wallet's balance as the server sums it.
4. Apply the migration (`supabase migration up`).
5. Snapshot again: every count, digest and balance must be identical.
6. Sync both devices: the waiting records upload, the devices converge, and balances equal the ledger on both. No duplicate ledger entry (ids and count equal on device and server).

## 5. Regression tests

`packages/sync/test/sync.supabase.test.ts`:
- **17.** Three people, three debts (both directions) and several payments over two debts, made on two devices, sync both ways. Both devices end with the same records, outstanding amounts and balances, and the server's ledger entries equal the devices'.

`packages/sync/test/conflicts.supabase.test.ts`:
- Test 14 (two payments over one debt, the second refused) must still pass: the refusal there is the debt rule (no overpayment), not the index.

`packages/data-access/test/supabase-rls.test.ts`:
- **13.** The unique-index and duplicate-index check (section 3).
- **14.** Account isolation for `people`, `debts` and `debt_settlements` (section 3).

## 6. Decisions for the owner

- **D1.** Also drop the three duplicate `(owner_id, server_seq)` indexes in the same migration. Recommended: yes; it changes no row and no result.
- **D2.** Add the schema guard test (section 3). Recommended: yes.
- **D3.** No app change: waiting records go up by themselves after the migration. Recommended: yes.
- **D4.** `sync-push` treats any duplicate key as a race and retries in silence, which is why this defect showed no error. Recommended: log the name of the refused constraint (a schema name, never row data, as the EP-025 logging rule allows), and change nothing else about how a push is answered. The alternative is no change.
- **D5.** S17's "Can't reach the server" for a `retryLater` answer. Once the index is gone, `retryLater` happens only when two devices race, and it clears on the next try, so the wording is a minor issue. Recommended: no change in EP-100. A different message for "the server asked to try again" can be a small later item if the owner wants it.

## 7. Files

- New: `supabase/migrations/20261128000000_people_debts_indexes.sql`, `docs/ep-100/verification.md`.
- Tests: `packages/sync/test/sync.supabase.test.ts`, `packages/data-access/test/supabase-rls.test.ts`.
- D4: `packages/sync/src/pushHandler.ts` (`loggableError`) and its unit test.
- Docs: BACKLOG.md (EP-100 Done), the catalog (D7 resolved, Change History, rebuilt), CHANGELOG.md, DECISIONS.md, `docs/architecture/sync-protocol.md` (a line on unique indexes).

## 8. Commands

```
npx supabase start            # local stack; may restart the edge-runtime container
npx supabase db reset         # applies every migration, the fix included
pnpm format:check && node scripts/build-catalog.mjs --check && pnpm lint && pnpm typecheck && pnpm test
pnpm --filter @expense-planner/sync test:supabase
pnpm --filter @expense-planner/data-access test:supabase
```

The integrity check (section 4) uses `npx supabase db reset --version 20261119000000`, then `npx supabase migration up`.

No web or Android screen changes, so the web E2E suite and Maestro flows are not rerun. CI runs when the PR is marked ready, if minutes are back; otherwise these same commands run locally, as on 2026-11-28.

## 9. Risks

- **A cloud project made before this fix.** There is none. If one is made later, the migrations run in order, and this one runs after 20261115000000.
- **`supabase db reset --version`** might not exist in CLI 3.0.0. If it doesn't, the check runs the earlier migrations by hand with `psql` on a fresh database instead. Upgrading the CLI is not needed.
- **The edge-runtime container may be out of date** (seen in EP-095). It is restarted before the sync tests run.

## Addendum (2026-11-29): two more defects found by test 17

The owner approved the plan on 2026-11-28. While test 17 was being written, it found two more defects in the same sync path. The owner chose to fix them in EP-100 (2026-11-29). This addendum waits for the owner's approval before any code.

### A. A debt made before linking blocks the account's first upload

- **Seen:** one debt with one payment, made before the device is linked. At linking, the server refuses the whole first upload with `POSTING_MISMATCH: debt:movementProtected`. Nothing reaches the cloud: 0 wallets, 0 debts, 0 ledger entries.
- **Cause:** the server checks uploaded history by replaying each record (EP-021 D2, `checkBaselineRecord` in `packages/domain/src/sync.ts`). A debt's cash movement is replayed as `movement.record`. Since EP-016, `movement.record` refuses any movement whose subject is a debt, so that the debt and its movements stay in step. Payments made after linking go through `debt.settle` and are not affected, which is why the existing tests passed.
- **Fix:** in the history check only, replay a debt's movement without its debt subject. The subject does not change the entry the engine posts (`postMovement`), so amount, wallet, type and dates are still compared exactly. The server also checks that the movement's debt is in the same upload or already in the account, in the same currency (Batch 6 D7). Nothing else about the check changes. An interest transaction of a payment already replays as an ordinary transaction, so it needs no change.

### B. A refused first upload hides the device's data

- **Seen (test 17, before any fix):** after the refused link, device 1 listed no wallets and no people, and both debts were void. The S17 review list showed one item.
- **Cause:** `setAside` (`packages/sync/src/engine.ts`, EP-022 D8) treats every record in a refused change that the server never held as a refused new record. It voids financial records, tombstones the others and holds out their entries. That is right for one new record, but the first upload holds the device's whole history, so all of it disappears from view. The values are kept in the review item, and the ledger entries are untouched. The only choice offered for a new record is Discard, which would make the loss permanent.
- **Scope:** any refusal of the first upload does this, not only defect A.
- **Who is affected:** nobody yet. No cloud project exists; only the local stack has been used.
- **Fix:** a refused first-upload change is never set aside. It stays in the outbox, nothing on the device changes, and sync pauses, the same way `ID_TAKEN` pauses today. The new pause reason is `uploadRefused`. S17 shows: "Sync is paused: this device's data could not be uploaded. Your data stays on this device." (Arabic too.) As with the other pauses, every sync tries again, so an app update that fixes the cause lifts it by itself.
- Changes made after linking keep today's behaviour (EP-022): a refused single change is still set aside for review.

### Decisions for the owner

- **D6.** Fix A as above: replay a debt's movement without its debt link in the history check, plus the debt-present and same-currency check. Recommended.
- **D7.** Fix B as above: a refused first upload pauses sync and changes nothing on the device. Recommended.
- **D8.** No recovery step for devices already in that state. None exist outside the local stack. Recommended.

### Tests added for A and B

- `packages/domain` unit tests: `checkBaselineRecord` accepts a debt's movement whose entry matches, and refuses one whose debt is missing, whose currency differs, or whose entry does not match.
- `packages/sync` engine unit test: a rejected first-upload change pauses with `uploadRefused`, stays in the outbox, and leaves every local record, entry and balance unchanged. A rejected change made after linking is still set aside.
- Test 17 (local stack) as written: debts and payments made before linking, and more after it, on two devices.
- Test 18 (local stack): a first upload refused on purpose (a changed entry amount) pauses; device 1 still lists its wallets, people and debts with the same balances; nothing is written on the server.
- Web and Android: the S17 text of the new pause. It uses the same view as the other pauses, so no new screen test is needed. The English and Arabic message catalogs are checked by the existing catalog tests.

### Files added for A and B

- `packages/domain/src/sync.ts` and its tests; `packages/sync/src/server.ts` (the debt-present check); `packages/sync/src/engine.ts` (pause instead of set-aside for the first upload) and its tests.
- `packages/ui/src/messages/en.ts` and `ar.ts` (one message).
- Docs: the catalog gets one more critical defect (D8), and `docs/architecture/sync-protocol.md` notes the pause.
