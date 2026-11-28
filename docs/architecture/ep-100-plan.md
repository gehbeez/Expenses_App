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
