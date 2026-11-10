# EP-019 Implementation Plan: Supabase Schema, Migrations, and RLS Policies

**Backlog ID:** `EP-019` (P0, R1)
**Catalog ID:** `F-16.08` — *Supabase schema, data ownership and access controls*
**Status:** Plan corrected and resubmitted for Product Owner approval (2026-11-08).
**Governing ADRs:** ADR-007, ADR-008, ADR-018, ADR-019, ADR-020, ADR-025, ADR-027, ADR-038.

---

## 1. Goal and Acceptance Criteria

Initialize the `supabase/` directory and write the first PostgreSQL migration covering all cloud tables, Row-Level Security policies and financial immutability triggers.

**Done when:**

1. The migration applies cleanly to a fresh local PostgreSQL instance (`supabase db reset`).
2. Tenant isolation tests pass against the local Docker Supabase stack: User B cannot read, mutate, or delete User A's data; unauthenticated requests are refused; a row `INSERT` with a spoofed `owner_id` is rejected by RLS `WITH CHECK`.
3. Direct `UPDATE` or `DELETE` on `ledger_entries` and `record_revisions` are rejected by triggers regardless of the requesting role.
4. `pnpm typecheck`, `pnpm lint`, `pnpm test`, `node scripts/build-catalog.mjs --check` all pass with zero regressions.

> [!IMPORTANT]
> **No production Supabase project is created or touched in this item.** ADR-008 requires legal review of Saudi data-protection requirements, cloud region and data retention before any user data is transmitted to Supabase servers. All verification runs against the local Docker stack only.

---

## 2. Affected Modules and Files

| Module | File | Change |
|---|---|---|
| `supabase` | `supabase/config.toml` (new) | Local Supabase CLI configuration: local API port 54321, DB port 54322, Auth, Studio. |
| `supabase` | `supabase/migrations/20261109000000_initial_schema.sql` (new) | Full PostgreSQL DDL: 16 cloud tables, indexes, RLS policies and immutability triggers (see §3–4). |
| `packages/data-access` | `test/supabase-rls.test.ts` (new) | Integration test suite: tenant isolation, `WITH CHECK` spoofing, anon denial and ledger immutability. Runs against `http://127.0.0.1:54321`. |
| `packages/data-access` | `package.json` | Add `test:supabase` script: `vitest run --config vitest.supabase.config.ts`. |
| `packages/data-access` | `vitest.supabase.config.ts` (new) | Vitest config pointing at the local Supabase API (`SUPABASE_URL=http://127.0.0.1:54321`). |
| Root | `package.json` | Add `supabase` CLI and `@supabase/supabase-js` to root `devDependencies` (see §6). |
| Docs | `docs/architecture/ep-019-plan.md` (new) | This plan, committed to the repository. |
| Docs | `BACKLOG.md`, `CHANGELOG.md`, catalog | Status updated to Done on merge. |

---

## 3. Cloud Schema Design

The cloud schema uses the same document-plus-indexed-columns pattern as SQLite and IndexedDB: `data JSONB NOT NULL` holds the full validated record; promoted columns support indexed queries and RLS lookups.

### 3a. Standard table base

All tables unless noted share:

```sql
id          UUID PRIMARY KEY NOT NULL,
owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
version     INTEGER NOT NULL CHECK (version >= 0),
deleted_at  TIMESTAMPTZ,
data        JSONB NOT NULL
```

### 3b. All 16 tables included in this migration

| Table | Extra promoted columns | ADR / EP |
|---|---|---|
| `profiles` | — | EP-008 |
| `wallets` | — | EP-007, EP-009 |
| `categories` | — | EP-007, EP-015, ADR-017 |
| `transactions` | `wallet_id UUID NOT NULL`, `occurred_at TIMESTAMPTZ NOT NULL`, `occurred_local_date TEXT NOT NULL` | EP-010, ADR-002 |
| `transfers` | `occurred_at TIMESTAMPTZ NOT NULL` | EP-010, ADR-003 |
| `movements` | `wallet_id UUID NOT NULL`, `occurred_at TIMESTAMPTZ NOT NULL` | EP-035, ADR-019 |
| `refunds` | `wallet_id UUID NOT NULL`, `occurred_at TIMESTAMPTZ NOT NULL`, `original_transaction_id UUID` | EP-063, ADR-025 |
| `record_links` | `source_id UUID NOT NULL`, `target_id UUID NOT NULL` | EP-036, ADR-020 |
| `budgets` | — | EP-013, ADR-006 |
| `templates` | — | EP-015 |
| `recurring_rules` | — | EP-018, ADR-016, ADR-027 |
| `recurring_rule_versions` | `rule_id UUID NOT NULL` | EP-018, ADR-027 |
| `recurring_occurrences` | `rule_id UUID NOT NULL`, `scheduled_date TEXT NOT NULL`, `status TEXT NOT NULL` | EP-018, ADR-027 |
| `exchange_rates` | — | EP-030, ADR-038 |
| `ledger_entries` | `seq BIGSERIAL` (append-order sort), `source_id UUID NOT NULL`, `occurred_at TIMESTAMPTZ NOT NULL` — **no** `version` or `deleted_at` | EP-006, ADR-002 |
| `record_revisions` | `record_id UUID NOT NULL` — **no** `version` or `deleted_at` | EP-036, ADR-020 |

### 3c. `processed_commands` — composite primary key

The local SQLite schema uses `key TEXT PRIMARY KEY` because one database = one owner. In the cloud a plain string key across all users would cause cross-user collision. The cloud table uses a **composite primary key**:

```sql
CREATE TABLE processed_commands (
  owner_id  UUID    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  key       TEXT    NOT NULL,
  data      JSONB   NOT NULL,
  PRIMARY KEY (owner_id, key)
);
```

RLS ensures a user can only insert or read their own command records. No UPDATE or DELETE policy (idempotency store is append-only from the client's perspective).

### 3d. `ledger_entries` schema

```sql
CREATE TABLE ledger_entries (
  seq         BIGSERIAL PRIMARY KEY,
  id          UUID NOT NULL UNIQUE,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  wallet_id   UUID NOT NULL,
  source_id   UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  data        JSONB NOT NULL
);
CREATE INDEX ledger_entries_owner  ON ledger_entries (owner_id, seq);
CREATE INDEX ledger_entries_wallet ON ledger_entries (wallet_id, occurred_at);
CREATE INDEX ledger_entries_source ON ledger_entries (source_id);
```

### 3e. `record_revisions` schema

```sql
CREATE TABLE record_revisions (
  seq       BIGSERIAL PRIMARY KEY,
  id        UUID NOT NULL UNIQUE,
  owner_id  UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  record_id UUID NOT NULL,
  data      JSONB NOT NULL
);
CREATE INDEX record_revisions_record ON record_revisions (record_id, seq);
```

### 3f. Tables deliberately excluded from this migration

| Table | Reason |
|---|---|
| `meta` | Holds device-local settings (export reminder count, checklist-dismissed flag, last export date). `SettingsRepository` explicitly notes *"Not synced yet — EP-021 decides."* EP-021 will determine which settings keys sync and in what form. No cloud `meta` table in EP-019. |
| `wallet_day_totals` | A derived performance-cache table (ADR-037). Rebuilt from the ledger on first read. Excluded from encrypted backup (EP-028) for the same reason. Each client maintains its own and it is never synced. |

---

## 4. Row-Level Security and Immutability

### 4a. RLS policy pattern for standard mutable tables

Applied to all tables except `ledger_entries`, `record_revisions` and `processed_commands`:

```sql
ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <table> FORCE ROW LEVEL SECURITY;

CREATE POLICY "owner select" ON <table> FOR SELECT
  USING (owner_id = (SELECT auth.uid()));
CREATE POLICY "owner insert" ON <table> FOR INSERT
  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "owner update" ON <table> FOR UPDATE
  USING  (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "owner delete" ON <table> FOR DELETE
  USING (owner_id = (SELECT auth.uid()));
```

### 4b. `ledger_entries` and `record_revisions` — SELECT and INSERT only

No UPDATE or DELETE RLS policy is created. The absence of a permissive policy means those operations return 0 rows or are rejected.

### 4c. `processed_commands` — SELECT and INSERT only

No UPDATE or DELETE policy. The idempotency store is written once per key per owner.

### 4d. Immutability triggers — defense-in-depth (apply even to service-role)

```sql
CREATE OR REPLACE FUNCTION raise_immutable()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'rows in % are immutable', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER ledger_entries_no_update
  BEFORE UPDATE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER ledger_entries_no_delete
  BEFORE DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION raise_immutable();

CREATE TRIGGER record_revisions_no_update
  BEFORE UPDATE ON record_revisions FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER record_revisions_no_delete
  BEFORE DELETE ON record_revisions FOR EACH ROW EXECUTE FUNCTION raise_immutable();
```

---

## 5. Risks and Controls

| Risk | Control |
|---|---|
| Data leakage between users | RLS `USING` clause on every table; test cases 1 and 2 verify read and write isolation. |
| `owner_id` spoofing on INSERT | `WITH CHECK (owner_id = (SELECT auth.uid()))` on every insert policy; test case 3 verifies rejection. |
| Financial ledger tampering | No UPDATE/DELETE RLS policy on `ledger_entries` and `record_revisions` **plus** PostgreSQL immutability triggers on both; test case 5 covers both tables and also exercises the trigger via service-role. |
| Cross-user idempotency key collision | `processed_commands` uses `(owner_id, key)` composite PK; test case 6 verifies two users may hold the same key string without collision or cross-visibility. |
| Accidental cloud access | All tests point exclusively to `http://127.0.0.1:54321`. No remote Supabase URL appears anywhere in this PR. |
| **Production deployment** | **BLOCKED — ADR-008.** Legal review of Saudi data-protection requirements, cloud region and retention timelines is required before any production Supabase project is created or any user data is transmitted to Supabase servers. This PR creates the schema and verifies it locally only. Deploying to production requires explicit product-owner approval after legal review is complete. |
| Drift from client data contracts | Test case 7 inserts a serialized sample record for each table type and reads it back; the JSONB must be byte-for-byte identical. |
| `meta` or `wallet_day_totals` added by mistake | Explicitly not in the migration (§3f); code review confirms their absence. |

---

## 6. Dependencies Requiring Approval

Per `AGENTS.md` ("Ask before: installing a new dependency not in the stack above"):

| Package | Location | Purpose |
|---|---|---|
| `supabase` CLI | Root `devDependencies` | Runs `supabase start` and `supabase db reset` to manage the local Docker stack and apply migrations. |
| `@supabase/supabase-js` | Root `devDependencies` | Test-only client used in `supabase-rls.test.ts` to connect to the local instance as different users. Never imported in `domain`, `contracts`, `application` or `ui` packages — the existing boundary lint rules enforce this. |

Both packages are dev-only and enter no client bundle.

---

## 7. Test Plan

**File:** `packages/data-access/test/supabase-rls.test.ts`
**Script:** `pnpm --filter @expense-planner/data-access test:supabase`
**Config:** `vitest.supabase.config.ts` — `SUPABASE_URL=http://127.0.0.1:54321`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from `supabase status`.

| # | Test case | What is verified |
|---|---|---|
| 1 | **Tenant isolation — read** | User A creates one record in every table. User B queries every table: 0 rows returned. |
| 2 | **Tenant isolation — write** | User B attempts `UPDATE` and `DELETE` on User A's rows in all mutable tables: 0 rows affected / rejected. |
| 3 | **Spoofing prevention** | User B `INSERT`s a row with User A's `owner_id` explicitly. RLS `WITH CHECK` rejects it. |
| 4 | **Unauthenticated denial** | Anon client `SELECT`s all tables (0 rows) and `INSERT`s one row (rejected). |
| 5 | **Ledger and revision immutability** | User A `UPDATE`s and `DELETE`s their own `ledger_entries` rows: trigger raises exception. Same test for `record_revisions`. Service-role client attempts the same: trigger still raises exception. |
| 6 | **Command key isolation** | User A and B each insert a `processed_commands` row with the same `key` string: both succeed; neither can select the other's row. |
| 7 | **JSONB round-trip** | Sample records (transaction, transfer, movement, refund, recurring rule, exchange rate) are inserted and read back: JSON is byte-for-byte identical. |

---

## 8. Exact Verification Commands

```bash
# 1. Install (adds supabase CLI and @supabase/supabase-js to devDependencies)
pnpm install

# 2. Start the local Supabase Docker stack and apply the migration
pnpm supabase start
pnpm supabase db reset

# 3. Standard workspace checks — must remain green, no regressions
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test

# 4. Supabase tenant isolation and RLS integration tests
pnpm --filter @expense-planner/data-access test:supabase

# 5. Living catalog integrity check
node scripts/build-catalog.mjs --check
```

---

## 9. What is NOT in this item

- No application code (`packages/application`, `packages/sync`) — sync logic is EP-021.
- No authentication screen — EP-020 (S17).
- No Supabase Edge Functions — none needed at this stage.
- No Supabase Storage buckets — attachments are R2 (EP-017).
- No production Supabase project — blocked by ADR-008.
- `meta` and `wallet_day_totals` are intentionally absent (§3f).
