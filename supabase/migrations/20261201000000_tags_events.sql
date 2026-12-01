-- EP-039: tags and events. Plan: docs/architecture/ep-039-plan.md. ADR-045: both are
-- settings-class records; links to them are record_links rows, which already sync.
--
-- Same rules as the EP-019 tables: the full record in `data`, RLS for the owner, read-only for
-- clients (every write comes through sync-push, EP-021 D3), versions checked, server_seq, no
-- physical delete outside purge_owner(). Made with a plain CREATE TABLE rather than
-- `LIKE public.profiles INCLUDING ALL`, which copied the profiles' "one active row per owner"
-- index onto people, debts and payments (EP-100). Existing rows are untouched.

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tags', 'events'] LOOP
    EXECUTE format(
      'CREATE TABLE public.%I (
         id          uuid PRIMARY KEY,
         owner_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
         version     integer NOT NULL CHECK (version >= 0),
         server_seq  bigint NOT NULL,
         data        jsonb NOT NULL,
         deleted_at  timestamptz GENERATED ALWAYS AS (public.ep_ts(data ->> ''deletedAt'')) STORED,
         CHECK (id = (data ->> ''id'')::uuid AND version = (data ->> ''version'')::integer)
       )', t);
    EXECUTE format('CREATE INDEX ON public.%I (owner_id, server_seq)', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format(
      'CREATE POLICY owner_select ON public.%I FOR SELECT TO authenticated
         USING (owner_id = (SELECT auth.uid()))', t);
    EXECUTE format(
      'CREATE TRIGGER a_server_seq BEFORE INSERT OR UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.ep_set_server_seq()', t);
    EXECUTE format(
      'CREATE TRIGGER b_no_delete BEFORE DELETE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.ep_no_delete()', t);
    EXECUTE format(
      'CREATE TRIGGER c_check_version BEFORE UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.ep_check_version()', t);
  END LOOP;
END $$;

-- apply_push() may now write the new tables.
CREATE OR REPLACE FUNCTION public.ep_sync_table(name text) RETURNS text
  LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog
  AS $$
BEGIN
  IF name = ANY (ARRAY['profiles', 'wallets', 'categories', 'budgets', 'templates',
                       'exchange_rates', 'recurring_rules', 'recurring_rule_versions',
                       'record_links', 'transactions', 'transfers', 'movements', 'refunds',
                       'recurring_occurrences', 'people', 'debts', 'debt_settlements',
                       'goals', 'goal_entries', 'tags', 'events']) THEN
    RETURN name;
  END IF;
  RAISE EXCEPTION 'unknown sync table %', name USING ERRCODE = '22023';
END $$;

-- Pull also returns the new tables, in the same server_seq order.
CREATE OR REPLACE FUNCTION public.pull_changes(after bigint, max_rows integer) RETURNS jsonb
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
      UNION ALL SELECT 'people', server_seq, data FROM public.people WHERE server_seq > after
      UNION ALL SELECT 'transactions', server_seq, data FROM public.transactions WHERE server_seq > after
      UNION ALL SELECT 'transfers', server_seq, data FROM public.transfers WHERE server_seq > after
      UNION ALL SELECT 'movements', server_seq, data FROM public.movements WHERE server_seq > after
      UNION ALL SELECT 'refunds', server_seq, data FROM public.refunds WHERE server_seq > after
      UNION ALL SELECT 'debts', server_seq, data FROM public.debts WHERE server_seq > after
      UNION ALL SELECT 'debt_settlements', server_seq, data FROM public.debt_settlements WHERE server_seq > after
      UNION ALL SELECT 'recurring_occurrences', server_seq, data FROM public.recurring_occurrences WHERE server_seq > after
      UNION ALL SELECT 'goals', server_seq, data FROM public.goals WHERE server_seq > after
      UNION ALL SELECT 'goal_entries', server_seq, data FROM public.goal_entries WHERE server_seq > after
      UNION ALL SELECT 'tags', server_seq, data FROM public.tags WHERE server_seq > after
      UNION ALL SELECT 'events', server_seq, data FROM public.events WHERE server_seq > after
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

REVOKE ALL ON FUNCTION public.ep_sync_table(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pull_changes(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pull_changes(bigint, integer) TO authenticated;
