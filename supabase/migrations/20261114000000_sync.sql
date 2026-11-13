-- EP-021: sync. Plan: docs/architecture/ep-021-plan.md (D3, D4, D9).
-- Every write now comes through the sync-push Edge Function, which checks it and calls
-- apply_push() with the service role. Clients keep read access only (RLS, EP-019).

-- ---------------------------------------------------------------------------
-- D3: no direct writes to settings tables ("removing, never adding", EP-019).
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles', 'wallets', 'categories', 'budgets', 'templates',
                           'exchange_rates', 'recurring_rules', 'recurring_rule_versions',
                           'record_links'] LOOP
    EXECUTE format('DROP POLICY owner_insert ON public.%I', t);
    EXECUTE format('DROP POLICY owner_update ON public.%I', t);
    EXECUTE format('REVOKE INSERT, UPDATE ON public.%I FROM authenticated', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- D9: the minimum data format the server accepts (ADR-018). One row.
-- ---------------------------------------------------------------------------
CREATE TABLE public.sync_config (
  id              boolean PRIMARY KEY DEFAULT true CHECK (id),
  min_data_format integer NOT NULL CHECK (min_data_format >= 1)
);
INSERT INTO public.sync_config (min_data_format) VALUES (1);
ALTER TABLE public.sync_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sync_config FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.sync_config TO authenticated;
CREATE POLICY anyone_signed_in ON public.sync_config FOR SELECT TO authenticated USING (true);

-- ---------------------------------------------------------------------------
-- D4: per-owner watermark. apply_push() moves it with every write, under the owner's lock,
-- so a push validated against older data is refused and validated again.
-- ---------------------------------------------------------------------------
CREATE TABLE public.sync_owners (
  owner_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  last_seq bigint NOT NULL
);
ALTER TABLE public.sync_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_owners FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.sync_owners FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.ep_sync_table(name text) RETURNS text
  LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog
  AS $$
BEGIN
  IF name = ANY (ARRAY['profiles', 'wallets', 'categories', 'budgets', 'templates',
                       'exchange_rates', 'recurring_rules', 'recurring_rule_versions',
                       'record_links', 'transactions', 'transfers', 'movements', 'refunds',
                       'recurring_occurrences']) THEN
    RETURN name;
  END IF;
  RAISE EXCEPTION 'unknown sync table %', name USING ERRCODE = '22023';
END $$;

-- The owner's watermark, read before a push is validated.
CREATE FUNCTION public.sync_watermark(owner uuid) RETURNS bigint
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$ SELECT coalesce((SELECT last_seq FROM public.sync_owners WHERE owner_id = owner), 0) $$;

-- Balance per wallet: the sum of balance-affecting entries (blueprint §33).
CREATE FUNCTION public.sync_wallet_balances(owner uuid)
  RETURNS TABLE (wallet_id uuid, balance bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
    SELECT e.wallet_id, sum((e.data ->> 'deltaMinor')::bigint)::bigint
    FROM public.ledger_entries e
    WHERE e.owner_id = owner AND (e.data ->> 'affectsBalance')::boolean
    GROUP BY e.wallet_id
  $$;

-- Writes one checked push in one transaction. Returns the new watermark, or -1 when the
-- owner's data moved since `expected_seq` (the caller validates again).
--   writes: {records: [{table, id, version, baseVersion, data}], entries: [data],
--            revisions: [data], processed: [{key, data}]}
CREATE FUNCTION public.apply_push(owner uuid, expected_seq bigint, writes jsonb) RETURNS bigint
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  r jsonb;
  n integer;
  mark bigint;
BEGIN
  IF owner IS NULL THEN
    RAISE EXCEPTION 'apply_push needs an owner';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('sync:' || owner::text, 0));
  IF public.sync_watermark(owner) <> expected_seq THEN
    RETURN -1;
  END IF;

  FOR r IN SELECT * FROM jsonb_array_elements(writes -> 'records') LOOP
    IF r -> 'baseVersion' = 'null'::jsonb THEN
      EXECUTE format(
        'INSERT INTO public.%I (id, owner_id, version, server_seq, data) VALUES ($1, $2, $3, 0, $4)',
        public.ep_sync_table(r ->> 'table'))
        USING (r ->> 'id')::uuid, owner, (r ->> 'version')::integer, r -> 'data';
    ELSE
      EXECUTE format(
        'UPDATE public.%I SET version = $3, data = $4 WHERE id = $1 AND owner_id = $2 AND version = $5',
        public.ep_sync_table(r ->> 'table'))
        USING (r ->> 'id')::uuid, owner, (r ->> 'version')::integer, r -> 'data',
              (r ->> 'baseVersion')::integer;
      GET DIAGNOSTICS n = ROW_COUNT;
      IF n <> 1 THEN
        RAISE EXCEPTION 'VERSION_CONFLICT: % %', r ->> 'table', r ->> 'id' USING ERRCODE = 'P0409';
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.ledger_entries (id, owner_id, server_seq, data)
    SELECT (e ->> 'id')::uuid, owner, 0, e FROM jsonb_array_elements(writes -> 'entries') AS e;
  INSERT INTO public.record_revisions (id, owner_id, server_seq, data)
    SELECT (v ->> 'id')::uuid, owner, 0, v FROM jsonb_array_elements(writes -> 'revisions') AS v;
  INSERT INTO public.processed_commands (owner_id, key, server_seq, data)
    SELECT owner, p ->> 'key', 0, p -> 'data' FROM jsonb_array_elements(writes -> 'processed') AS p;

  mark := nextval('public.sync_seq');
  INSERT INTO public.sync_owners (owner_id, last_seq) VALUES (owner, mark)
    ON CONFLICT (owner_id) DO UPDATE SET last_seq = EXCLUDED.last_seq;
  RETURN mark;
END $$;

REVOKE ALL ON FUNCTION public.ep_sync_table(text), public.sync_watermark(uuid),
  public.sync_wallet_balances(uuid), public.apply_push(uuid, bigint, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_watermark(uuid), public.sync_wallet_balances(uuid),
  public.apply_push(uuid, bigint, jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- Pull: the caller's rows of every table after a cursor, in server_seq order (ADR-007).
-- Runs as the caller, so RLS limits it to their own rows.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.pull_changes(after bigint, max_rows integer) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
  AS $$
    WITH rows AS (
      SELECT 'profiles' AS tbl, server_seq AS seq, data FROM public.profiles WHERE server_seq > after
      UNION ALL SELECT 'wallets', server_seq, data FROM public.wallets WHERE server_seq > after
      UNION ALL SELECT 'categories', server_seq, data FROM public.categories WHERE server_seq > after
      UNION ALL SELECT 'budgets', server_seq, data FROM public.budgets WHERE server_seq > after
      UNION ALL SELECT 'templates', server_seq, data FROM public.templates WHERE server_seq > after
      UNION ALL SELECT 'exchange_rates', server_seq, data FROM public.exchange_rates WHERE server_seq > after
      UNION ALL SELECT 'recurring_rules', server_seq, data FROM public.recurring_rules WHERE server_seq > after
      UNION ALL SELECT 'recurring_rule_versions', server_seq, data FROM public.recurring_rule_versions WHERE server_seq > after
      UNION ALL SELECT 'record_links', server_seq, data FROM public.record_links WHERE server_seq > after
      UNION ALL SELECT 'transactions', server_seq, data FROM public.transactions WHERE server_seq > after
      UNION ALL SELECT 'transfers', server_seq, data FROM public.transfers WHERE server_seq > after
      UNION ALL SELECT 'movements', server_seq, data FROM public.movements WHERE server_seq > after
      UNION ALL SELECT 'refunds', server_seq, data FROM public.refunds WHERE server_seq > after
      UNION ALL SELECT 'recurring_occurrences', server_seq, data FROM public.recurring_occurrences WHERE server_seq > after
      UNION ALL SELECT 'ledger_entries', server_seq, data FROM public.ledger_entries WHERE server_seq > after
      UNION ALL SELECT 'record_revisions', server_seq, data FROM public.record_revisions WHERE server_seq > after
      UNION ALL SELECT 'processed_commands', server_seq, data || jsonb_build_object('key', key)
        FROM public.processed_commands WHERE server_seq > after
    ), page AS (
      SELECT * FROM rows ORDER BY seq LIMIT least(greatest(max_rows, 1), 1000)
    )
    SELECT jsonb_build_object(
      'minDataFormat', (SELECT min_data_format FROM public.sync_config),
      'rows', coalesce(
        (SELECT jsonb_agg(jsonb_build_object('table', tbl, 'seq', seq, 'data', data) ORDER BY seq) FROM page),
        '[]'::jsonb))
  $$;

REVOKE ALL ON FUNCTION public.pull_changes(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pull_changes(bigint, integer) TO authenticated;
