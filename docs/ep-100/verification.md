# EP-100 verification: cloud people, debts and payments

Branch `ep-100-plan`. Plan: docs/architecture/ep-100-plan.md (approved 2026-11-28 with D1 to D5; addendum approved 2026-11-29 with D6 to D8). Local Supabase stack only (CLI 3.0.0); no cloud project exists.

## Root cause, as found (2026-11-28)

`pg_indexes` on the local stack, before the fix:

| Table | Copied unique index (live rows per owner) | Duplicate index |
|---|---|---|
| `people` | `people_owner_id_idx` | `people_owner_id_server_seq_idx1` |
| `debts` | `debts_owner_id_idx` | `debts_owner_id_server_seq_idx1` |
| `debt_settlements` | `debt_settlements_owner_id_idx` | `debt_settlements_owner_id_server_seq_idx1` |

No other table had a unique index besides its primary key, `profiles_one_active_per_owner`, `processed_commands_pkey` and `sync_owners_pkey`. After migration 20261128000000, RLS test 13 finds exactly that intended set and no index twice.

## Defects found by test 17 (plan addendum)

Test 17 failed before any fix, for a reason other than the index:

- **A.** One debt and one payment made before linking: at linking, the server refused the whole first upload with `POSTING_MISMATCH: debt:movementProtected`. The server then held 0 wallets, 0 people, 0 debts and 0 ledger entries for the account.
- **B.** After that refusal, device 1 listed no wallets and no people, and both its debts were `void`; its ledger entries were unchanged (balance from the raw entries 95,000 before and after), and the S17 review list held one item.

After the fix, the engine test `uploadRefused.test.ts` fails against the old `engine.ts` ("expected { status: 'synced' } to deeply equal { status: 'paused', … }") and passes with the new one.

## Integrity check (plan section 4)

Sync test 19, run on 2026-11-29:

```
npx supabase stop && npx supabase start
npx supabase db reset --version 20261119000000      # exit 0; max(version) = 20261119000000
EP100_INTEGRITY=1 pnpm --filter @expense-planner/sync test:supabase -t "19. EP-100"
                                                    # exit 0; 1 passed, 33 skipped
```

What the test did and checked:

1. Device 1: a wallet (1,000.00), an expense, one person, one debt with a payment, then linked. The first upload was accepted (fix A). Device 2 adopted the account.
2. Device 1 added a second person, a second debt with a payment, and an expense. Its sync was answered `retryLater` (the defect), and its outbox kept them. Device 2 still synced an expense of its own.
3. Snapshot of all 24 `public` tables (row count and an md5 digest of every row's text, `server_seq` included) and each wallet's balance as the server sums `ledger_entries`.
4. `supabase migration up` applied 20261128000000.
5. The snapshot was identical: no row changed, was added or was removed, and no balance moved.
6. Both devices synced: the waiting records uploaded with no review item; both devices list 2 people, 2 debts and 2 payments; the wallet balance is 1,058.00 on both devices (from the stored daily totals) and on the server; the server's ledger entry ids equal each device's.

## Commands and results (2026-11-29)

| Command | Result |
|---|---|
| `npx supabase db reset` (all migrations) | exit 0; max(version) = 20261128000000 |
| `pnpm --filter @expense-planner/data-access test:supabase` | 2 files, 25 passed (RLS 13 and 14 new) |
| `pnpm --filter @expense-planner/sync test:supabase` | 2 files, 33 passed, 1 skipped (test 19, opt-in, run above) |
| `pnpm format:check` | pass |
| `node scripts/build-catalog.mjs --check` | pass, 188 features |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm test` | pass, 10 of 10 tasks |

New unit tests: `packages/domain/test/sync.test.ts` (a debt's movements in the history check: accepted; debt missing, other currency, or changed entry refused), `packages/sync/test/uploadRefused.test.ts` (2), `packages/sync/test/pushHandler.test.ts` (constraint name in the log).

## Not tested

- The `sync-push` warning line itself was not read from the function's log; `loggableError` and the give-up path are unit-tested.
- No screen changed except the S17 pause text, which uses the existing pause view on web and Android. The web E2E suite and Maestro flows were not rerun (plan section 8).
- iOS not tested. No cloud project.
