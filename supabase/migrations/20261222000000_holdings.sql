-- EP-043 core (Batch 13 PR C): gold holdings, their trades and manual prices (ADR-023, ADR-031).
-- Plan: docs/architecture/batch-13-plan.md.
-- A holding and its trades are financial records written only through `sync-push`, which replays
-- their ledger commands; prices post nothing (settings-class). Investment tracking is an optional
-- field in the wallet's `data` and needs no column. Same shape and rules as the other tables; no
-- existing row changes.

CREATE TABLE public.holdings (
  LIKE public.profiles INCLUDING ALL
);
-- The copied "one active row per owner" index is dropped (EP-100).
DROP INDEX public.holdings_owner_id_idx;

ALTER TABLE public.holdings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holdings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.holdings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.holdings TO authenticated;
CREATE POLICY owner_select ON public.holdings FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
ALTER TABLE public.holdings
  ADD FOREIGN KEY (owner_id) REFERENCES auth.users (id) ON DELETE CASCADE;
CREATE TRIGGER a_server_seq BEFORE INSERT OR UPDATE ON public.holdings
  FOR EACH ROW EXECUTE FUNCTION public.ep_set_server_seq();
CREATE TRIGGER b_no_delete BEFORE DELETE ON public.holdings
  FOR EACH ROW EXECUTE FUNCTION public.ep_no_delete();
CREATE TRIGGER c_check_version BEFORE UPDATE ON public.holdings
  FOR EACH ROW EXECUTE FUNCTION public.ep_check_version();

CREATE TABLE public.holding_trades (
  LIKE public.profiles INCLUDING ALL
);
-- The copied "one active row per owner" index is dropped (EP-100).
DROP INDEX public.holding_trades_owner_id_idx;

ALTER TABLE public.holding_trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holding_trades FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.holding_trades FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.holding_trades TO authenticated;
CREATE POLICY owner_select ON public.holding_trades FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
ALTER TABLE public.holding_trades
  ADD FOREIGN KEY (owner_id) REFERENCES auth.users (id) ON DELETE CASCADE;
CREATE TRIGGER a_server_seq BEFORE INSERT OR UPDATE ON public.holding_trades
  FOR EACH ROW EXECUTE FUNCTION public.ep_set_server_seq();
CREATE TRIGGER b_no_delete BEFORE DELETE ON public.holding_trades
  FOR EACH ROW EXECUTE FUNCTION public.ep_no_delete();
CREATE TRIGGER c_check_version BEFORE UPDATE ON public.holding_trades
  FOR EACH ROW EXECUTE FUNCTION public.ep_check_version();

CREATE TABLE public.holding_prices (
  LIKE public.profiles INCLUDING ALL
);
-- The copied "one active row per owner" index is dropped (EP-100).
DROP INDEX public.holding_prices_owner_id_idx;

ALTER TABLE public.holding_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holding_prices FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.holding_prices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.holding_prices TO authenticated;
CREATE POLICY owner_select ON public.holding_prices FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
ALTER TABLE public.holding_prices
  ADD FOREIGN KEY (owner_id) REFERENCES auth.users (id) ON DELETE CASCADE;
CREATE TRIGGER a_server_seq BEFORE INSERT OR UPDATE ON public.holding_prices
  FOR EACH ROW EXECUTE FUNCTION public.ep_set_server_seq();
CREATE TRIGGER b_no_delete BEFORE DELETE ON public.holding_prices
  FOR EACH ROW EXECUTE FUNCTION public.ep_no_delete();
CREATE TRIGGER c_check_version BEFORE UPDATE ON public.holding_prices
  FOR EACH ROW EXECUTE FUNCTION public.ep_check_version();

-- apply_push() may now write the new tables.
CREATE OR REPLACE FUNCTION public.ep_sync_table(name text) RETURNS text
  LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog
  AS $$
BEGIN
  IF name = ANY (ARRAY['profiles', 'wallets', 'categories', 'budgets', 'templates',
                       'exchange_rates', 'recurring_rules', 'recurring_rule_versions',
                       'record_links', 'transactions', 'transfers', 'movements', 'refunds',
                       'recurring_occurrences', 'people', 'debts', 'debt_settlements',
                       'goals', 'goal_entries', 'tags', 'events',
                       'dashboard_preferences', 'debt_schedule_versions',
                       'debt_schedule_items', 'member_budgets', 'payment_cards',
                       'wallet_details', 'household', 'transaction_groups',
                       'receipts', 'merchants', 'products', 'assets',
                       'asset_valuations', 'asset_ownership', 'asset_events',
                       'holdings', 'holding_trades', 'holding_prices']) THEN
    RETURN name;
  END IF;
  RAISE EXCEPTION 'unknown sync table %', name USING ERRCODE = '22023';
END $$;

-- Pull also returns the new tables, in the same server_seq order. Both functions keep every table
-- of the earlier migrations, EP-042 part 2 (20261221000000) included, as this replaces them.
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
      UNION ALL SELECT 'dashboard_preferences', server_seq, data FROM public.dashboard_preferences WHERE server_seq > after
      UNION ALL SELECT 'debt_schedule_versions', server_seq, data FROM public.debt_schedule_versions WHERE server_seq > after
      UNION ALL SELECT 'debt_schedule_items', server_seq, data FROM public.debt_schedule_items WHERE server_seq > after
      UNION ALL SELECT 'member_budgets', server_seq, data FROM public.member_budgets WHERE server_seq > after
      UNION ALL SELECT 'payment_cards', server_seq, data FROM public.payment_cards WHERE server_seq > after
      UNION ALL SELECT 'wallet_details', server_seq, data FROM public.wallet_details WHERE server_seq > after
      UNION ALL SELECT 'household', server_seq, data FROM public.household WHERE server_seq > after
      UNION ALL SELECT 'transaction_groups', server_seq, data FROM public.transaction_groups WHERE server_seq > after
      UNION ALL SELECT 'receipts', server_seq, data FROM public.receipts WHERE server_seq > after
      UNION ALL SELECT 'merchants', server_seq, data FROM public.merchants WHERE server_seq > after
      UNION ALL SELECT 'products', server_seq, data FROM public.products WHERE server_seq > after
      UNION ALL SELECT 'assets', server_seq, data FROM public.assets WHERE server_seq > after
      UNION ALL SELECT 'asset_valuations', server_seq, data FROM public.asset_valuations WHERE server_seq > after
      UNION ALL SELECT 'asset_ownership', server_seq, data FROM public.asset_ownership WHERE server_seq > after
      UNION ALL SELECT 'asset_events', server_seq, data FROM public.asset_events WHERE server_seq > after
      UNION ALL SELECT 'holdings', server_seq, data FROM public.holdings WHERE server_seq > after
      UNION ALL SELECT 'holding_trades', server_seq, data FROM public.holding_trades WHERE server_seq > after
      UNION ALL SELECT 'holding_prices', server_seq, data FROM public.holding_prices WHERE server_seq > after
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
