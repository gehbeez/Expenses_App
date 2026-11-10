-- EP-019: Initial Supabase cloud schema, RLS policies and immutability triggers.
-- Govering ADRs: ADR-002, ADR-003, ADR-006, ADR-007, ADR-008, ADR-016, ADR-017,
--                ADR-018, ADR-019, ADR-020, ADR-025, ADR-027, ADR-038.
--
-- Design principles (see docs/architecture/ep-019-plan.md):
--   • Every user-owned table carries owner_id referencing auth.users(id).
--   • RLS is enabled and forced on every table; no policy = no access.
--   • ledger_entries and record_revisions are append-only: no UPDATE/DELETE
--     RLS policy exists, and triggers enforce immutability even for service-role.
--   • processed_commands uses a composite PK (owner_id, key) to prevent
--     cross-user idempotency-key collision.
--   • meta and wallet_day_totals are intentionally absent:
--       meta   — device-local settings; EP-021 decides what syncs.
--       wallet_day_totals — derived cache rebuilt from ledger; never synced.
--
-- PRODUCTION DEPLOYMENT BLOCKED (ADR-008): legal review of Saudi data-protection
-- requirements, cloud region and retention timelines is required before this
-- migration is applied to any remote Supabase project.

-- ---------------------------------------------------------------------------
-- Shared immutability trigger function (ledger_entries, record_revisions).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION raise_immutable()
  RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'rows in % are immutable', TG_TABLE_NAME;
END;
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
CREATE TABLE profiles (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  data        JSONB NOT NULL
);
CREATE INDEX profiles_owner ON profiles (owner_id, id);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY "profiles_select" ON profiles FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "profiles_insert" ON profiles FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "profiles_update" ON profiles FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "profiles_delete" ON profiles FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- wallets
-- ---------------------------------------------------------------------------
CREATE TABLE wallets (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  data        JSONB NOT NULL
);
CREATE INDEX wallets_owner ON wallets (owner_id, id);

ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallets FORCE ROW LEVEL SECURITY;
CREATE POLICY "wallets_select" ON wallets FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "wallets_insert" ON wallets FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "wallets_update" ON wallets FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "wallets_delete" ON wallets FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- categories
-- ---------------------------------------------------------------------------
CREATE TABLE categories (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  data        JSONB NOT NULL
);
CREATE INDEX categories_owner ON categories (owner_id, id);

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories FORCE ROW LEVEL SECURITY;
CREATE POLICY "categories_select" ON categories FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "categories_insert" ON categories FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "categories_update" ON categories FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "categories_delete" ON categories FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- transactions  (EP-010, ADR-002)
-- ---------------------------------------------------------------------------
CREATE TABLE transactions (
  id                  UUID PRIMARY KEY NOT NULL,
  owner_id            UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version             INTEGER NOT NULL CHECK (version >= 0),
  deleted_at          TIMESTAMPTZ,
  wallet_id           UUID NOT NULL,
  occurred_at         TIMESTAMPTZ NOT NULL,
  occurred_local_date TEXT NOT NULL,
  data                JSONB NOT NULL
);
CREATE INDEX transactions_owner    ON transactions (owner_id, id);
CREATE INDEX transactions_occurred ON transactions (owner_id, occurred_at);
CREATE INDEX transactions_wallet   ON transactions (wallet_id, occurred_at);

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions FORCE ROW LEVEL SECURITY;
CREATE POLICY "transactions_select" ON transactions FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "transactions_insert" ON transactions FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "transactions_update" ON transactions FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "transactions_delete" ON transactions FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- transfers  (EP-010, ADR-003)
-- ---------------------------------------------------------------------------
CREATE TABLE transfers (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  occurred_at TIMESTAMPTZ NOT NULL,
  data        JSONB NOT NULL
);
CREATE INDEX transfers_owner    ON transfers (owner_id, id);
CREATE INDEX transfers_occurred ON transfers (owner_id, occurred_at);

ALTER TABLE transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE transfers FORCE ROW LEVEL SECURITY;
CREATE POLICY "transfers_select" ON transfers FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "transfers_insert" ON transfers FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "transfers_update" ON transfers FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "transfers_delete" ON transfers FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- movements  (EP-035, ADR-019)
-- ---------------------------------------------------------------------------
CREATE TABLE movements (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  wallet_id   UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  data        JSONB NOT NULL
);
CREATE INDEX movements_owner    ON movements (owner_id, id);
CREATE INDEX movements_wallet   ON movements (wallet_id, occurred_at);
CREATE INDEX movements_occurred ON movements (owner_id, occurred_at);

ALTER TABLE movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE movements FORCE ROW LEVEL SECURITY;
CREATE POLICY "movements_select" ON movements FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "movements_insert" ON movements FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "movements_update" ON movements FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "movements_delete" ON movements FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- refunds  (EP-063, ADR-025)
-- ---------------------------------------------------------------------------
CREATE TABLE refunds (
  id                      UUID PRIMARY KEY NOT NULL,
  owner_id                UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version                 INTEGER NOT NULL CHECK (version >= 0),
  deleted_at              TIMESTAMPTZ,
  wallet_id               UUID NOT NULL,
  occurred_at             TIMESTAMPTZ NOT NULL,
  original_transaction_id UUID,
  data                    JSONB NOT NULL
);
CREATE INDEX refunds_owner    ON refunds (owner_id, id);
CREATE INDEX refunds_wallet   ON refunds (wallet_id, occurred_at);
CREATE INDEX refunds_occurred ON refunds (owner_id, occurred_at);
CREATE INDEX refunds_original ON refunds (original_transaction_id);

ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds FORCE ROW LEVEL SECURITY;
CREATE POLICY "refunds_select" ON refunds FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "refunds_insert" ON refunds FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "refunds_update" ON refunds FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "refunds_delete" ON refunds FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- record_links  (EP-036, ADR-020)
-- ---------------------------------------------------------------------------
CREATE TABLE record_links (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  source_id   UUID NOT NULL,
  target_id   UUID NOT NULL,
  data        JSONB NOT NULL
);
CREATE INDEX record_links_owner  ON record_links (owner_id, id);
CREATE INDEX record_links_source ON record_links (source_id);
CREATE INDEX record_links_target ON record_links (target_id);

ALTER TABLE record_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE record_links FORCE ROW LEVEL SECURITY;
CREATE POLICY "record_links_select" ON record_links FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "record_links_insert" ON record_links FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "record_links_update" ON record_links FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "record_links_delete" ON record_links FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- budgets  (EP-013, ADR-006)
-- ---------------------------------------------------------------------------
CREATE TABLE budgets (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  data        JSONB NOT NULL
);
CREATE INDEX budgets_owner ON budgets (owner_id, id);

ALTER TABLE budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE budgets FORCE ROW LEVEL SECURITY;
CREATE POLICY "budgets_select" ON budgets FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "budgets_insert" ON budgets FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "budgets_update" ON budgets FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "budgets_delete" ON budgets FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- templates  (EP-015)
-- ---------------------------------------------------------------------------
CREATE TABLE templates (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  data        JSONB NOT NULL
);
CREATE INDEX templates_owner ON templates (owner_id, id);

ALTER TABLE templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE templates FORCE ROW LEVEL SECURITY;
CREATE POLICY "templates_select" ON templates FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "templates_insert" ON templates FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "templates_update" ON templates FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "templates_delete" ON templates FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- recurring_rules  (EP-018, ADR-016, ADR-027)
-- ---------------------------------------------------------------------------
CREATE TABLE recurring_rules (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  data        JSONB NOT NULL
);
CREATE INDEX recurring_rules_owner ON recurring_rules (owner_id, id);

ALTER TABLE recurring_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE recurring_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY "recurring_rules_select" ON recurring_rules FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "recurring_rules_insert" ON recurring_rules FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "recurring_rules_update" ON recurring_rules FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "recurring_rules_delete" ON recurring_rules FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- recurring_rule_versions  (EP-018, ADR-027)
-- ---------------------------------------------------------------------------
CREATE TABLE recurring_rule_versions (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  rule_id     UUID NOT NULL,
  data        JSONB NOT NULL
);
CREATE INDEX recurring_rule_versions_owner ON recurring_rule_versions (owner_id, id);
CREATE INDEX recurring_rule_versions_rule  ON recurring_rule_versions (rule_id);

ALTER TABLE recurring_rule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE recurring_rule_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY "recurring_rule_versions_select" ON recurring_rule_versions FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "recurring_rule_versions_insert" ON recurring_rule_versions FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "recurring_rule_versions_update" ON recurring_rule_versions FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "recurring_rule_versions_delete" ON recurring_rule_versions FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- recurring_occurrences  (EP-018, ADR-016, ADR-027)
-- ---------------------------------------------------------------------------
CREATE TABLE recurring_occurrences (
  id             UUID PRIMARY KEY NOT NULL,
  owner_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version        INTEGER NOT NULL CHECK (version >= 0),
  deleted_at     TIMESTAMPTZ,
  rule_id        UUID NOT NULL,
  scheduled_date TEXT NOT NULL,
  status         TEXT NOT NULL,
  data           JSONB NOT NULL
);
CREATE INDEX        recurring_occurrences_owner  ON recurring_occurrences (owner_id, id);
CREATE UNIQUE INDEX recurring_occurrences_rule   ON recurring_occurrences (owner_id, rule_id, scheduled_date);
CREATE INDEX        recurring_occurrences_status ON recurring_occurrences (owner_id, status, scheduled_date);

ALTER TABLE recurring_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE recurring_occurrences FORCE ROW LEVEL SECURITY;
CREATE POLICY "recurring_occurrences_select" ON recurring_occurrences FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "recurring_occurrences_insert" ON recurring_occurrences FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "recurring_occurrences_update" ON recurring_occurrences FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "recurring_occurrences_delete" ON recurring_occurrences FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- exchange_rates  (EP-030, ADR-038)
-- ---------------------------------------------------------------------------
CREATE TABLE exchange_rates (
  id          UUID PRIMARY KEY NOT NULL,
  owner_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 0),
  deleted_at  TIMESTAMPTZ,
  data        JSONB NOT NULL
);
CREATE INDEX exchange_rates_owner ON exchange_rates (owner_id, id);

ALTER TABLE exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE exchange_rates FORCE ROW LEVEL SECURITY;
CREATE POLICY "exchange_rates_select" ON exchange_rates FOR SELECT  USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "exchange_rates_insert" ON exchange_rates FOR INSERT  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "exchange_rates_update" ON exchange_rates FOR UPDATE  USING  (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY "exchange_rates_delete" ON exchange_rates FOR DELETE  USING  (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- ledger_entries  (EP-006, ADR-002)
-- Append-only: no version, no deleted_at, no UPDATE/DELETE policy.
-- Immutability triggers apply even to service-role (defense-in-depth).
-- ---------------------------------------------------------------------------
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

ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY "ledger_entries_select" ON ledger_entries FOR SELECT USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "ledger_entries_insert" ON ledger_entries FOR INSERT WITH CHECK (owner_id = (SELECT auth.uid()));
-- No UPDATE or DELETE policy: absence of a permissive policy blocks those operations.

CREATE TRIGGER ledger_entries_no_update
  BEFORE UPDATE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER ledger_entries_no_delete
  BEFORE DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION raise_immutable();

-- ---------------------------------------------------------------------------
-- record_revisions  (EP-036, ADR-020)
-- Append-only: no version, no deleted_at, no UPDATE/DELETE policy.
-- Immutability triggers apply even to service-role (defense-in-depth).
-- ---------------------------------------------------------------------------
CREATE TABLE record_revisions (
  seq       BIGSERIAL PRIMARY KEY,
  id        UUID NOT NULL UNIQUE,
  owner_id  UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  record_id UUID NOT NULL,
  data      JSONB NOT NULL
);
CREATE INDEX record_revisions_record ON record_revisions (record_id, seq);

ALTER TABLE record_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE record_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY "record_revisions_select" ON record_revisions FOR SELECT USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "record_revisions_insert" ON record_revisions FOR INSERT WITH CHECK (owner_id = (SELECT auth.uid()));
-- No UPDATE or DELETE policy.

CREATE TRIGGER record_revisions_no_update
  BEFORE UPDATE ON record_revisions FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER record_revisions_no_delete
  BEFORE DELETE ON record_revisions FOR EACH ROW EXECUTE FUNCTION raise_immutable();

-- ---------------------------------------------------------------------------
-- processed_commands  (ADR-007)
-- Composite PK (owner_id, key) prevents cross-user idempotency-key collision.
-- Append-only from the client's perspective: no UPDATE/DELETE policy.
-- ---------------------------------------------------------------------------
CREATE TABLE processed_commands (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  key      TEXT NOT NULL,
  data     JSONB NOT NULL,
  PRIMARY KEY (owner_id, key)
);
CREATE INDEX processed_commands_owner ON processed_commands (owner_id);

ALTER TABLE processed_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE processed_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY "processed_commands_select" ON processed_commands FOR SELECT USING  (owner_id = (SELECT auth.uid()));
CREATE POLICY "processed_commands_insert" ON processed_commands FOR INSERT WITH CHECK (owner_id = (SELECT auth.uid()));
-- No UPDATE or DELETE policy.
