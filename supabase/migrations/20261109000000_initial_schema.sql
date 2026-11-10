-- EP-019: first cloud schema. Plan: docs/architecture/ep-019-plan.md (revision 2).
-- ADRs: ADR-007 (sync, versions, tombstones), ADR-008 (no production use before
-- legal review), ADR-018 (unknown fields kept in JSONB), ADR-019, ADR-020,
-- ADR-025, ADR-027, ADR-038.
--
-- Each row stores the full record in `data`; promoted columns are generated from
-- it, so they cannot disagree with the record. `owner_id` is the Supabase user;
-- `data.ownerId` stays the local profile id.
--
-- Classes:
--   settings  - clients may insert and update their own rows (no delete).
--   financial - clients may only read; writes come through the EP-021 push function.
--   append-only financial - no update or delete for any role, outside a purge.
-- Nobody deletes a row physically, except through purge_owner().
--
-- Left out: meta (device settings, EP-021 decides) and wallet_day_totals
-- (derived cache, ADR-037).

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Record timestamps are ISO 8601 UTC strings (UtcTimestampSchema), so the cast
-- does not depend on the session time zone and may be treated as immutable.
CREATE FUNCTION public.ep_ts(value text) RETURNS timestamptz
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  SET search_path = pg_catalog
  AS $$ SELECT value::timestamptz $$;

-- One sequence for every table: a pull reads server_seq > cursor per owner.
CREATE SEQUENCE public.sync_seq AS bigint;

CREATE FUNCTION public.ep_set_server_seq() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
BEGIN
  NEW.server_seq := nextval('public.sync_seq');
  RETURN NEW;
END $$;

CREATE FUNCTION public.ep_check_version() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'IMMUTABLE_KEY: id and owner_id of % cannot change', TG_TABLE_NAME
      USING ERRCODE = 'P0410';
  END IF;
  IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
    RAISE EXCEPTION 'VERSION_CONFLICT: % % is at version %, update sent version %',
      TG_TABLE_NAME, OLD.id, OLD.version, NEW.version
      USING ERRCODE = 'P0409';
  END IF;
  RETURN NEW;
END $$;

-- True only inside purge_owner() for that owner's rows.
CREATE FUNCTION public.ep_purging(owner uuid) RETURNS boolean
  LANGUAGE sql STABLE SET search_path = pg_catalog
  AS $$ SELECT coalesce(current_setting('app.purge_owner', true), '') = owner::text $$;

CREATE FUNCTION public.ep_no_delete() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF public.ep_purging(OLD.owner_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'rows in % are tombstoned, not deleted', TG_TABLE_NAME
    USING ERRCODE = 'P0411';
END $$;

CREATE FUNCTION public.ep_no_update() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
BEGIN
  RAISE EXCEPTION 'rows in % are immutable', TG_TABLE_NAME
    USING ERRCODE = 'P0412';
END $$;

-- ---------------------------------------------------------------------------
-- Settings tables
-- ---------------------------------------------------------------------------

CREATE TABLE public.profiles (
  id          uuid PRIMARY KEY,
  owner_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  version     integer NOT NULL CHECK (version >= 0),
  server_seq  bigint NOT NULL,
  data        jsonb NOT NULL,
  deleted_at  timestamptz GENERATED ALWAYS AS (public.ep_ts(data ->> 'deletedAt')) STORED,
  CHECK (id = (data ->> 'id')::uuid AND version = (data ->> 'version')::integer)
);

CREATE TABLE public.wallets (LIKE public.profiles INCLUDING ALL);
CREATE TABLE public.categories (LIKE public.profiles INCLUDING ALL);
CREATE TABLE public.budgets (LIKE public.profiles INCLUDING ALL);
CREATE TABLE public.templates (LIKE public.profiles INCLUDING ALL);
CREATE TABLE public.exchange_rates (LIKE public.profiles INCLUDING ALL);
CREATE TABLE public.recurring_rules (LIKE public.profiles INCLUDING ALL);

CREATE TABLE public.recurring_rule_versions (
  LIKE public.profiles INCLUDING ALL,
  rule_id uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'ruleId')::uuid) STORED
);
CREATE INDEX ON public.recurring_rule_versions (rule_id);

CREATE TABLE public.record_links (
  LIKE public.profiles INCLUDING ALL,
  source_id uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'sourceId')::uuid) STORED,
  target_id uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'targetId')::uuid) STORED
);
CREATE INDEX ON public.record_links (source_id);
CREATE INDEX ON public.record_links (target_id);

-- ---------------------------------------------------------------------------
-- Financial tables
-- ---------------------------------------------------------------------------

CREATE TABLE public.transactions (
  LIKE public.profiles INCLUDING ALL,
  wallet_id           uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'walletId')::uuid) STORED,
  occurred_at         timestamptz NOT NULL GENERATED ALWAYS AS (public.ep_ts(data ->> 'occurredAt')) STORED,
  occurred_local_date text NOT NULL GENERATED ALWAYS AS (data ->> 'occurredLocalDate') STORED
);
CREATE INDEX ON public.transactions (wallet_id, occurred_at);

CREATE TABLE public.transfers (
  LIKE public.profiles INCLUDING ALL,
  occurred_at timestamptz NOT NULL GENERATED ALWAYS AS (public.ep_ts(data ->> 'occurredAt')) STORED
);

CREATE TABLE public.movements (
  LIKE public.profiles INCLUDING ALL,
  wallet_id   uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'walletId')::uuid) STORED,
  occurred_at timestamptz NOT NULL GENERATED ALWAYS AS (public.ep_ts(data ->> 'occurredAt')) STORED
);
CREATE INDEX ON public.movements (wallet_id, occurred_at);

CREATE TABLE public.refunds (
  LIKE public.profiles INCLUDING ALL,
  wallet_id               uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'walletId')::uuid) STORED,
  occurred_at             timestamptz NOT NULL GENERATED ALWAYS AS (public.ep_ts(data ->> 'occurredAt')) STORED,
  original_transaction_id uuid GENERATED ALWAYS AS ((data ->> 'originalTransactionId')::uuid) STORED
);
CREATE INDEX ON public.refunds (wallet_id, occurred_at);
CREATE INDEX ON public.refunds (original_transaction_id);

CREATE TABLE public.recurring_occurrences (
  LIKE public.profiles INCLUDING ALL,
  rule_id        uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'ruleId')::uuid) STORED,
  scheduled_date text NOT NULL GENERATED ALWAYS AS (data ->> 'scheduledDate') STORED,
  status         text NOT NULL GENERATED ALWAYS AS (data ->> 'status') STORED
);
CREATE INDEX ON public.recurring_occurrences (rule_id, scheduled_date);

-- Append-only: no version, no tombstone.
CREATE TABLE public.ledger_entries (
  id          uuid PRIMARY KEY,
  owner_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  server_seq  bigint NOT NULL,
  data        jsonb NOT NULL,
  wallet_id   uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'walletId')::uuid) STORED,
  source_id   uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'sourceId')::uuid) STORED,
  occurred_at timestamptz NOT NULL GENERATED ALWAYS AS (public.ep_ts(data ->> 'occurredAt')) STORED,
  CHECK (id = (data ->> 'id')::uuid)
);
CREATE INDEX ON public.ledger_entries (wallet_id, occurred_at);
CREATE INDEX ON public.ledger_entries (source_id);

CREATE TABLE public.record_revisions (
  id          uuid PRIMARY KEY,
  owner_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  server_seq  bigint NOT NULL,
  data        jsonb NOT NULL,
  record_id   uuid NOT NULL GENERATED ALWAYS AS ((data ->> 'recordId')::uuid) STORED,
  CHECK (id = (data ->> 'id')::uuid)
);
CREATE INDEX ON public.record_revisions (record_id);

-- Idempotency keys are per owner, so two users may hold the same key.
CREATE TABLE public.processed_commands (
  owner_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  key         text NOT NULL,
  server_seq  bigint NOT NULL,
  data        jsonb NOT NULL,
  PRIMARY KEY (owner_id, key)
);

-- ---------------------------------------------------------------------------
-- RLS, grants and triggers for every table
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  settings  text[] := ARRAY['profiles', 'wallets', 'categories', 'budgets', 'templates',
                            'exchange_rates', 'recurring_rules', 'recurring_rule_versions',
                            'record_links'];
  financial text[] := ARRAY['transactions', 'transfers', 'movements', 'refunds',
                            'recurring_occurrences'];
  appendonly text[] := ARRAY['ledger_entries', 'record_revisions', 'processed_commands'];
  t text;
BEGIN
  FOREACH t IN ARRAY settings || financial || appendonly LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format(
      'CREATE POLICY owner_select ON public.%I FOR SELECT TO authenticated
         USING (owner_id = (SELECT auth.uid()))', t);
    EXECUTE format('CREATE INDEX ON public.%I (owner_id, server_seq)', t);
    EXECUTE format(
      'CREATE TRIGGER a_server_seq BEFORE INSERT OR UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.ep_set_server_seq()', t);
    EXECUTE format(
      'CREATE TRIGGER b_no_delete BEFORE DELETE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.ep_no_delete()', t);
  END LOOP;

  -- LIKE does not copy foreign keys.
  FOREACH t IN ARRAY (settings || financial)[2:] LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ADD FOREIGN KEY (owner_id) REFERENCES auth.users (id) ON DELETE CASCADE', t);
  END LOOP;

  FOREACH t IN ARRAY settings LOOP
    EXECUTE format('GRANT INSERT, UPDATE ON public.%I TO authenticated', t);
    EXECUTE format(
      'CREATE POLICY owner_insert ON public.%I FOR INSERT TO authenticated
         WITH CHECK (owner_id = (SELECT auth.uid()))', t);
    EXECUTE format(
      'CREATE POLICY owner_update ON public.%I FOR UPDATE TO authenticated
         USING (owner_id = (SELECT auth.uid()))
         WITH CHECK (owner_id = (SELECT auth.uid()))', t);
  END LOOP;

  FOREACH t IN ARRAY settings || financial LOOP
    EXECUTE format(
      'CREATE TRIGGER c_check_version BEFORE UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.ep_check_version()', t);
  END LOOP;

  FOREACH t IN ARRAY appendonly LOOP
    EXECUTE format(
      'CREATE TRIGGER c_no_update BEFORE UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.ep_no_update()', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Account purge (plan section 5): the only way rows are physically deleted.
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.purge_owner(target uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF target IS NULL THEN
    RAISE EXCEPTION 'purge_owner needs a user id';
  END IF;
  PERFORM set_config('app.purge_owner', target::text, true);
  DELETE FROM auth.users WHERE id = target;
  PERFORM set_config('app.purge_owner', '', true);
END $$;

REVOKE ALL ON FUNCTION public.purge_owner(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_owner(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.ep_set_server_seq(), public.ep_check_version(),
  public.ep_no_delete(), public.ep_no_update() FROM PUBLIC, anon, authenticated;
