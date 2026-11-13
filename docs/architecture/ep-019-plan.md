# EP-019 and EP-020 plan: Supabase schema, RLS, and opt-in sign-in

**Backlog ID:** EP-019 (P0, R1)
**Catalog ID:** F-16.08, Supabase schema, data ownership and access controls
**Status:** Revision 2, approved 2026-11-10. EP-019 merged in PR #47 (2026-11-10); EP-020 merged in PR #48 (2026-11-13). Revision 1 (2026-11-08) was reviewed on 2026-11-10; the changes are listed in section 11.
**Governing ADRs:** ADR-007, ADR-008, ADR-018, ADR-019, ADR-020, ADR-025, ADR-027, ADR-038.

---

## 1. Goal and done-when

Create the `supabase/` directory and the first PostgreSQL migration: every cloud table, Row-Level Security, financial immutability, version checks, the sync cursor column and an account purge path. Sync logic, the push function and sign-in stay in EP-020 and EP-021.

**Done when:**

1. The migration applies cleanly to a fresh local database (`supabase db reset`).
2. Against the local Docker stack: user B cannot read, change or delete user A's rows; anonymous requests read nothing and write nothing; a row inserted with another user's `owner_id` is rejected.
3. Signed-in users can read their own financial rows and cannot insert, update or delete them (writes come through the EP-021 push function).
4. No signed-in user can physically delete any row; deletion is a tombstone (`deleted_at`).
5. `UPDATE` and `DELETE` on `ledger_entries` and `record_revisions` fail for every role, including the service role, outside an account purge.
6. An update that does not raise `version` by exactly one fails with `VERSION_CONFLICT` (ADR-007); `id` and `owner_id` cannot change.
7. Every insert and update sets `server_seq` from one server sequence, and it only grows.
8. An account purge removes all of one user's rows, including ledger rows, and leaves other users untouched.
9. `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm test` and `node scripts/build-catalog.mjs --check` pass with no regressions.

**No cloud Supabase project is created or touched.** ADR-008 requires legal review (Saudi data protection, region, retention) before any user data reaches Supabase servers. Everything runs on the local Docker stack.

---

## 2. Affected files

| File | Change |
|---|---|
| `supabase/config.toml` (new) | Local CLI configuration: API port 54321, database port 54322, Auth, Studio. |
| `supabase/migrations/20261109000000_initial_schema.sql` (new) | Tables, indexes, RLS, triggers and the purge function (sections 3 to 5). |
| `packages/data-access/test/supabase-rls.test.ts` (new) | Integration tests against `http://127.0.0.1:54321` (section 8). |
| `packages/data-access/vitest.supabase.config.ts` (new) | Vitest config for those tests; not part of `pnpm test`. |
| `packages/data-access/package.json` | `test:supabase` script. |
| `package.json`, `pnpm-lock.yaml` | Two pinned dev dependencies (section 7). |
| `.prettierignore` | Ignore `supabase/` (SQL and TOML have no Prettier parser here). |
| `BACKLOG.md`, `CHANGELOG.md`, catalog | Status at merge. |

---

## 3. Schema

Records are stored as on the devices: the full validated record in `data JSONB NOT NULL`, plus promoted columns for indexes and RLS. JSONB keeps unknown fields (ADR-018).

### 3a. Columns on every table

```sql
id          UUID PRIMARY KEY,
owner_id    UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
version     INTEGER NOT NULL CHECK (version >= 0),   -- not on ledger_entries, record_revisions
deleted_at  TIMESTAMPTZ,                             -- not on ledger_entries, record_revisions
server_seq  BIGINT NOT NULL,                         -- set by trigger, section 4d
data        JSONB NOT NULL
```

- Local records carry no owner field (one database per profile), so the server sets `owner_id` from `auth.uid()`. The insert check still rejects any other value.
- Every table gets an index on `(owner_id, server_seq)` for pulls.
- `ON DELETE CASCADE` stays, so deleting the user removes their rows, but only through the purge path (section 5).

### 3b. Tables

| Table | Extra promoted columns | Class | Source |
|---|---|---|---|
| `profiles` | none | settings | EP-008 |
| `wallets` | none | settings | EP-007, EP-009 |
| `categories` | none | settings | EP-007, EP-015, ADR-017 |
| `budgets` | none | settings | EP-013, ADR-006 |
| `templates` | none | settings | EP-015 |
| `exchange_rates` | none | settings | EP-030, ADR-038 |
| `recurring_rules` | none | settings | EP-018, ADR-016, ADR-027 |
| `recurring_rule_versions` | `rule_id` | settings | EP-018, ADR-027 |
| `record_links` | `source_id`, `target_id` | settings | EP-036, ADR-020 |
| `transactions` | `wallet_id`, `occurred_at`, `occurred_local_date` | financial | EP-010, ADR-002 |
| `transfers` | `occurred_at` | financial | EP-010, ADR-003 |
| `movements` | `wallet_id`, `occurred_at` | financial | EP-035, ADR-019 |
| `refunds` | `wallet_id`, `occurred_at`, `original_transaction_id` | financial | EP-063, ADR-025 |
| `recurring_occurrences` | `rule_id`, `scheduled_date`, `status` | financial | EP-018, ADR-027 |
| `ledger_entries` | `wallet_id`, `source_id`, `occurred_at` | financial, append-only | EP-006, ADR-002 |
| `record_revisions` | `record_id` | financial, append-only | EP-036, ADR-020 |
| `processed_commands` | key `(owner_id, key)` | financial, append-only | EP-006 |

"Settings" here means records that are not ledger postings; "financial" means records that post or decide postings. Occurrences are financial because they record what was posted (ADR-027).

`processed_commands` has the composite primary key `(owner_id, key)`, so two users can hold the same key string. It has no `id`, `version` or `deleted_at`.

### 3c. Left out

| Table | Reason |
|---|---|
| `meta` | Device-local settings (export reminder count, checklist dismissed, last export). EP-021 decides which settings sync. |
| `wallet_day_totals` | Derived cache (ADR-037), rebuilt from the ledger on each device; never synced. |

### 3d. IDs

Record IDs are UUIDs (v7, or derived from an occurrence id per ADR-027) and are primary keys across all users. One case can collide: the same backup restored under two accounts. The second account's insert would fail on the primary key. This is rare and not a leak, since RLS hides the other row. EP-020 (local-to-cloud linking) decides how to handle it; no composite key is added now.

---

## 4. Access rules

### 4a. RLS on every table

```sql
ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <t> FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_select ON <t> FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
```

Anonymous users get no policy and read nothing.

### 4b. Settings tables: insert and update, no delete

```sql
CREATE POLICY owner_insert ON <t> FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY owner_update ON <t> FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));
```

There is no delete policy on any table. A deletion is an update that sets `deleted_at` (tombstones, ADR-007).

### 4c. Financial tables: read only for clients

Financial tables get only `owner_select`. Clients cannot insert, update or delete them. ADR-007 says the server re-runs the posting function and rejects mismatches, so writes must come through the EP-021 push function, which runs as a privileged role, validates the aggregate and serializes pushes per owner. Direct table writes would bypass that check.

EP-021 may later decide that some settings tables also go only through the push function; that would be a later migration removing policies, never adding.

### 4d. Triggers

All functions are `SECURITY INVOKER` unless noted, with `search_path` fixed.

1. **Append-only** (`ledger_entries`, `record_revisions`, `processed_commands`): `BEFORE UPDATE OR DELETE` raises `rows in <table> are immutable`, for every role, unless the purge marker for that row's owner is set (section 5).
2. **No physical delete** (all other tables): `BEFORE DELETE` raises `rows in <table> are tombstoned, not deleted`, with the same purge exception. This also covers the service role.
3. **Version check** (tables with `version`): `BEFORE UPDATE` raises `VERSION_CONFLICT` (SQLSTATE `P0409`) unless `NEW.version = OLD.version + 1`, and raises `IMMUTABLE_KEY` if `id` or `owner_id` changes.
4. **Server sequence** (all tables): `BEFORE INSERT OR UPDATE` sets `NEW.server_seq = nextval('sync_seq')`, ignoring any client value. One sequence serves all tables, so a pull is `server_seq > cursor` per owner across tables.

A sequence value can commit out of order when two transactions for one owner overlap, and a pull could then skip a row. ADR-007 serializes pushes per owner; the EP-021 push function takes a per-owner advisory lock so this cannot happen. EP-019 records this as an EP-021 obligation.

---

## 5. Account purge

Deleting a user cascades to every table, and the triggers above would stop it. So deletion goes through one function:

```sql
CREATE FUNCTION purge_owner(target UUID) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM set_config('app.purge_owner', target::text, true);  -- this transaction only
  DELETE FROM auth.users WHERE id = target;                     -- cascades
END $$;
REVOKE ALL ON FUNCTION purge_owner(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION purge_owner(UUID) TO service_role;
```

The triggers allow a delete only when `current_setting('app.purge_owner', true) = OLD.owner_id::text`. Deleting a user any other way (for example from Studio) fails while they still have rows. Who may purge, when, and how retention applies is ADR-008's legal review; EP-019 only makes it possible and tested.

---

## 6. Risks and controls

| Risk | Control |
|---|---|
| One user reads or writes another's rows | RLS on every table; tests 1 to 3. |
| Spoofed `owner_id` | Insert check plus `DEFAULT auth.uid()`; test 3. |
| Ledger or revision tampering | No client write on financial tables, plus append-only triggers for every role; tests 4 and 5. |
| Hard delete of a record | No delete policy, plus a trigger for every role; test 6. |
| Silent overwrite after a concurrent edit | Version trigger; test 7. |
| Pull misses a change | Trigger-set `server_seq`; test 8; per-owner serialization is an EP-021 obligation (section 4d). |
| Account deletion impossible or partial | `purge_owner`; test 9. |
| Accidental cloud access | Tests use `http://127.0.0.1:54321` only; no remote URL in the PR. |
| Drift from client contracts | JSONB round trip; test 10. |
| Production deployment | Blocked by ADR-008 until legal review and the owner's approval. |

---

## 7. Dependencies and network use needing approval

| Package | Version (pinned) | Where | Purpose |
|---|---|---|---|
| `supabase` (CLI) | `3.0.0` | root `devDependencies` | `supabase start`, `db reset`, `status`. Its install downloads the CLI binary from GitHub. |
| `@supabase/supabase-js` | `2.119.0` | root `devDependencies` | Test-only client in `supabase-rls.test.ts`. Not imported by any app or package source; the boundary lint rules stay as they are. |

Both are dev-only and in no client bundle. The draft used `^` ranges; this plan pins them.

**Network use:** the first `supabase start` pulls the Supabase Docker images (Postgres, GoTrue, PostgREST and others) from their public registry. Nothing else leaves the machine. Docker is installed here.

---

## 8. Tests

`pnpm --filter @expense-planner/data-access test:supabase`, against the local stack. Keys come from `supabase status`. Rows for financial tables are seeded with the service-role client, standing in for the EP-021 push function.

| # | Case | Checks |
|---|---|---|
| 1 | Read isolation | A has a row in every table; B reads every table and gets 0 rows; A gets exactly A's rows. |
| 2 | Write isolation | B updates A's settings rows: 0 rows changed. |
| 3 | Spoofing and default owner | B inserts a settings row with A's `owner_id`: rejected. B inserts with no `owner_id`: stored as B. |
| 4 | Financial tables read-only | A inserts and updates its own financial rows: rejected, on every financial table. |
| 5 | Append-only | Update and delete on `ledger_entries`, `record_revisions` and `processed_commands` fail for A and for the service role. |
| 6 | No physical delete | A deletes its own settings row: nothing deleted. The service role deletes any row: fails. A tombstone update works. |
| 7 | Version check | Update with the same version, or version + 2: `VERSION_CONFLICT`. Version + 1: works. Changing `id` or `owner_id`: fails. |
| 8 | Server sequence | Insert then update a row: `server_seq` rises each time; a client-sent value is ignored. |
| 9 | Purge | `purge_owner(A)` as service role removes every A row, including ledger rows, and the user; B's rows stay. `authenticated` cannot call it. Deleting a user with rows directly fails. |
| 10 | Anonymous | Reads every table: 0 rows; inserts: rejected. |
| 11 | Command keys | A and B each hold `processed_commands` key "k1"; each sees only their own. |
| 12 | JSONB round trip | A transaction, transfer, movement, refund, recurring rule and exchange rate, each with an unknown extra field, read back deep-equal to what was written (JSONB reorders keys, so not byte for byte). |

---

## 9. Commands

```bash
pnpm install
pnpm supabase start          # pulls Docker images the first time
pnpm supabase db reset
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm --filter @expense-planner/data-access test:supabase
node scripts/build-catalog.mjs --check
pnpm supabase stop
```

`test:supabase` is not in CI in this item: CI has no Supabase stack. Adding it to CI is an EP-021 decision.

---

## 10. Not in this item

- Push and pull, the push function, the holding table and the minimum-format check: EP-021.
- Sign-in, linking and ID collisions on linking: EP-020.
- Conflict review: EP-022.
- Storage buckets (attachments are R2, EP-017), Edge Functions, and any cloud project.

---

## 11. Changes from revision 1 (review of 2026-11-10)

1. Account purge added; without it the triggers made user deletion fail.
2. No delete policy on any table, and a trigger blocks physical deletes (ADR-007: never hard-deleted).
3. Version trigger added (ADR-007: `VERSION_CONFLICT`, no silent overwrite).
4. `server_seq` on every table, set by trigger, for the per-owner pull cursor (ADR-007); the separate `seq` on ledger and revision tables is dropped.
5. Financial tables are read-only for clients; writes come through the EP-021 push function (ADR-007 server validation). Product owner's choice, 2026-11-10.
6. `processed_commands` is append-only for every role, like the ledger.
7. JSONB round trip compares parsed values, with an unknown field included.
8. Dependency versions pinned; Docker image pulls listed as network use.
9. `owner_id` defaults to `auth.uid()`.
10. Cross-account ID collision recorded for EP-020.

---

# Part 2: EP-020, opt-in sign-in and linking (S17)

**Backlog ID:** EP-020 (P0, R1). **Catalog:** F-16.09. **ADRs:** ADR-007, ADR-008.
Planned with EP-019 at the owner's request (2026-11-10) to save one review. It ships as its own PR after EP-019 merges (one PR per sync item, 2026-11-07). Local Supabase stack only.

## 12. Scope

S17 (More → Settings → Cloud and sync) on web and Android: sign in, link this device's data to the account, sign out, delete cloud data. S01 gets the optional "Sign in" link (blueprint S01). Enable, pause, retry, sync state and last synced need sync and come with EP-021.

## 13. Decisions (recommendations)

- **E1 Sign-in method:** email and a 6-digit one-time code (Supabase email OTP). Sign-up and sign-in are one flow and verify the email (blueprint S17: "Sign in/up, email verification"). No password, so no reset screen. Google, Apple and passkeys later (they need developer accounts). Production email delivery is decided with ADR-008's review; locally, codes go to the stack's mail catcher.
- **E2 Linking on sign-in:** the app reads the account's cloud profile (a read, no upload).
  - A. No cloud profile: after "Link this device" is confirmed, the app inserts this device's profile row. That row (name, language, time zone) is the only upload in EP-020.
  - B. Cloud profile has this device's profile id (same data, e.g. a restored backup): link; EP-021 de-duplicates by entity id (ADR-007).
  - C. Different profile id, this device has no records: adopt the account's profile as a new empty local database, as a restore of another profile does (EP-028); its data arrives with EP-021.
  - D. Different profile id, this device has records: the user chooses "Keep this device local" (sign out, nothing linked) or "Replace this device's data with the account's" (checkbox and "Export first", as Reset data, then C). No merge of two different profiles in R1; a merge item is proposed for R2.
  - A profile already linked to another account (insert refused) shows "This data is linked to another account" and stays local.
- **E3 Sign out:** ends the session only. Local data and the link record stay; signing in to the same account again is case B.
- **E4 Delete cloud data:** S17 action with a checkbox and a separate Delete, calling a new `delete_my_cloud_data()` database function (the caller's own rows and account, via the purge in section 5). Local data stays; the device becomes local-only.
- **E5 Session storage:** in the profile's database (encrypted SQLite on Android, IndexedDB on web), never in backups or CSV exports. Reset data and restore remove it.
- **E6 No network before sign-in (AT-10):** the Supabase client is created only when the user opens sign-in. Without an account the app makes no request to Supabase.

## 14. Files

| Where | Change |
|---|---|
| `packages/contracts` | `CloudLink` schema (user id, profile id, linked at) and account commands. |
| `packages/application` | `account.ts` use cases behind a `CloudAccountPort`: request code, verify, decide link case (A to D), link, adopt, sign out, delete cloud data. |
| `packages/data-access` | Supabase adapter for the port (the only non-app package importing `@supabase/supabase-js`); session store in both local adapters, left out of backup and export. |
| `supabase/migrations` | `delete_my_cloud_data()` (second migration). |
| `apps/web`, `apps/mobile` | S17 screens, S01 link, English and Arabic strings. Config: Supabase URL and anon key from env (`NEXT_PUBLIC_…`, `EXPO_PUBLIC_…`); Android emulator uses `10.0.2.2`. |

## 15. Dependencies needing approval

- `@supabase/supabase-js` 2.119.0 as a runtime dependency of `apps/web`, `apps/mobile` and `packages/data-access`.
- Possibly `react-native-url-polyfill` on Android, only if Hermes lacks what supabase-js needs; I ask before adding it.

## 16. Tests

- Application: each link case A to D, the other-account refusal, sign-out keeps data, delete keeps local data, retries are idempotent.
- Supabase (local stack): OTP sign-in through the mail catcher; case A inserts exactly one profile row; `delete_my_cloud_data()` removes only the caller's rows.
- AT-10: web Playwright records every request with no account and finds none to Supabase; a unit test shows the client is never created before sign-in.
- Web E2E and one Maestro flow: S17 sign in, link, sign out, delete, in English and Arabic.

## 17. Done when (proposed change)

EP-020's backlog line says "AT-04 and AT-10 pass". AT-04 needs data on a second device, which is sync (EP-021). Proposed: EP-020 passes AT-10 and the opt-in part of AT-04 (nothing uploads before linking); AT-04 in full moves to EP-021's done-when. Owner approval needed.

## 18. Risks

Wrong link case loses data (D needs a checkbox and Export first; no automatic replace); tokens leaking into backups (test); network before opt-in (AT-10 test); production email and region (blocked by ADR-008).
