-- EP-023 PR A: the server side of the admin portal. Plan: docs/architecture/ep-023-plan.md
-- (revision 2, D1 to D10, approved 2026-12-25). Local stack only (ADR-008).
--
-- Admin data lives in its own schema, `admin_private`, which the API does not expose: no client,
-- admin or not, can read or write its tables. Admin work goes through the `public.admin_*`
-- functions below, each of which checks the caller's role and that the session passed a second
-- factor (aal2), and returns only the columns listed in it: never a financial table's rows.
-- Every change and every account lookup writes one audit event in the same transaction; the
-- audit table refuses updates, deletes and truncation for every role.
--
-- Sync: a suspended account (D6) and an admin account (D9) are refused by sync-push (through
-- ep_push_gate) and by pull_changes (through ep_pull_gate), which answer with a refusal the
-- device turns into a pause. Local data on the device is never touched.

CREATE SCHEMA admin_private;
REVOKE ALL ON SCHEMA admin_private FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- D2: roles. One person may hold several.
-- ---------------------------------------------------------------------------
CREATE TABLE admin_private.roles (
  user_id    uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('support', 'operations', 'platform', 'auditor')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  granted_by text NOT NULL,
  PRIMARY KEY (user_id, role)
);

-- ---------------------------------------------------------------------------
-- D8: append-only audit events. The target has no foreign key, so an event outlives the
-- account it touched; purge_owner() leaves this table alone.
-- ---------------------------------------------------------------------------
CREATE TABLE admin_private.audit_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id   uuid,
  -- 'script' when a role is granted from the server machine (D3), otherwise the admin.
  actor_kind text NOT NULL CHECK (actor_kind IN ('admin', 'script')),
  action     text NOT NULL,
  target_id  uuid,
  details    jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_events_at_idx ON admin_private.audit_events (at DESC, id DESC);

CREATE FUNCTION admin_private.no_change() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog
  AS $$
BEGIN
  RAISE EXCEPTION 'audit events cannot be changed or deleted' USING ERRCODE = '42501';
END $$;

CREATE TRIGGER no_update_or_delete BEFORE UPDATE OR DELETE ON admin_private.audit_events
  FOR EACH ROW EXECUTE FUNCTION admin_private.no_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON admin_private.audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.no_change();

-- ---------------------------------------------------------------------------
-- D6: account status, read by the sync gates. No row means active.
-- ---------------------------------------------------------------------------
CREATE TABLE admin_private.account_status (
  owner_id   uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  status     text NOT NULL CHECK (status IN ('active', 'suspended')),
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- D7: sync activity, with no record data: one row per account, and push outcomes per hour.
-- ---------------------------------------------------------------------------
CREATE TABLE admin_private.sync_activity (
  owner_id        uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  last_push_at    timestamptz,
  last_pull_at    timestamptz,
  last_error_code text,
  last_error_at   timestamptz
);
CREATE INDEX sync_activity_error_idx ON admin_private.sync_activity (last_error_at DESC)
  WHERE last_error_at IS NOT NULL;

CREATE TABLE admin_private.sync_outcomes (
  hour    timestamptz NOT NULL,
  outcome text NOT NULL CHECK (outcome IN
            ('accepted', 'replay', 'conflict', 'rejected', 'suspended', 'adminAccount',
             'formatTooOld', 'retryLater')),
  count   integer NOT NULL DEFAULT 0,
  PRIMARY KEY (hour, outcome)
);

-- ---------------------------------------------------------------------------
-- Role check (D2, D4). False, after writing a `denied` audit event, unless the caller holds
-- the role and the session passed a second factor. Callers return FORBIDDEN on false: raising
-- would roll back the audit event of the refusal (D8).
-- ---------------------------------------------------------------------------
CREATE FUNCTION admin_private.allowed(needed text, action text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
DECLARE
  caller uuid := auth.uid();
  aal    text := coalesce(auth.jwt() ->> 'aal', '');
BEGIN
  IF caller IS NOT NULL AND aal = 'aal2' AND EXISTS (
       SELECT 1 FROM admin_private.roles r WHERE r.user_id = caller AND r.role = needed) THEN
    RETURN true;
  END IF;
  IF caller IS NOT NULL THEN
    INSERT INTO admin_private.audit_events (actor_id, actor_kind, action, details)
      VALUES (caller, 'admin', 'denied',
              jsonb_build_object('attempted', action, 'role', needed, 'aal', aal));
  END IF;
  RETURN false;
END $$;

CREATE FUNCTION admin_private.audit(action text, target uuid, details jsonb) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
    INSERT INTO admin_private.audit_events (actor_id, actor_kind, action, target_id, details)
      VALUES (auth.uid(), 'admin', action, target, coalesce(details, '{}'::jsonb))
  $$;

CREATE FUNCTION admin_private.forbidden() RETURNS jsonb
  LANGUAGE sql IMMUTABLE SET search_path = pg_catalog
  AS $$ SELECT jsonb_build_object('error', 'FORBIDDEN') $$;

-- ---------------------------------------------------------------------------
-- The caller's own roles, at any assurance level, so the admin app knows whether to ask for a
-- second factor and which screens to offer. Reveals nothing about anyone else.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.admin_my_roles() RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
  AS $$
    SELECT jsonb_build_object(
      'roles', coalesce((SELECT jsonb_agg(r.role ORDER BY r.role) FROM admin_private.roles r
                         WHERE r.user_id = auth.uid()), '[]'::jsonb),
      'aal', coalesce(auth.jwt() ->> 'aal', ''))
  $$;

-- D8: an admin sign-in, once the second factor has passed.
CREATE FUNCTION public.admin_record_sign_in() RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' OR NOT EXISTS (
       SELECT 1 FROM admin_private.roles r WHERE r.user_id = auth.uid()) THEN
    RETURN admin_private.forbidden();
  END IF;
  PERFORM admin_private.audit('admin.signIn', NULL, '{}'::jsonb);
  RETURN jsonb_build_object('ok', true);
END $$;

-- ---------------------------------------------------------------------------
-- D5: one account, by its exact email or id; no list. Logged, as it reveals an email. Returns
-- no record counts and nothing from a financial table: only whether a live profile is linked.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.admin_lookup_account(query text) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
DECLARE
  q      text := btrim(coalesce(query, ''));
  target uuid;
  result jsonb;
BEGIN
  IF NOT admin_private.allowed('support', 'account.lookup') THEN
    RETURN admin_private.forbidden();
  END IF;
  IF q ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT u.id INTO target FROM auth.users u WHERE u.id = q::uuid;
  ELSIF q <> '' THEN
    SELECT u.id INTO target FROM auth.users u WHERE lower(u.email) = lower(q);
  END IF;
  PERFORM admin_private.audit('account.lookup', target,
                              jsonb_build_object('found', target IS NOT NULL));
  IF target IS NULL THEN
    RETURN jsonb_build_object('account', NULL);
  END IF;
  SELECT jsonb_build_object(
           'id', u.id,
           'email', u.email,
           'createdAt', u.created_at,
           'lastSignInAt', u.last_sign_in_at,
           'status', coalesce(s.status, 'active'),
           'statusChangedAt', s.changed_at,
           'profileLinked', EXISTS (
             SELECT 1 FROM public.profiles p WHERE p.owner_id = u.id AND p.deleted_at IS NULL),
           'isAdmin', EXISTS (SELECT 1 FROM admin_private.roles r WHERE r.user_id = u.id),
           'lastPushAt', a.last_push_at,
           'lastPullAt', a.last_pull_at,
           'lastErrorCode', a.last_error_code,
           'lastErrorAt', a.last_error_at)
    INTO result
    FROM auth.users u
    LEFT JOIN admin_private.account_status s ON s.owner_id = u.id
    LEFT JOIN admin_private.sync_activity a ON a.owner_id = u.id
   WHERE u.id = target;
  RETURN jsonb_build_object('account', result);
END $$;

-- ---------------------------------------------------------------------------
-- D6: suspend or restore. The status and its audit event commit together; the admin-action
-- function then bans or unbans the auth user. Calling it again with the same status changes
-- nothing and writes no event, so a ban that failed is retried by repeating the action.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.admin_set_account_status(target uuid, new_status text, reason text)
  RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
DECLARE
  cur_status text;
BEGIN
  IF NOT admin_private.allowed('support', 'account.' || coalesce(new_status, '')) THEN
    RETURN admin_private.forbidden();
  END IF;
  IF new_status NOT IN ('active', 'suspended') THEN
    RETURN jsonb_build_object('error', 'INVALID_STATUS');
  END IF;
  IF reason IS NULL OR reason NOT IN ('security', 'abuse', 'userRequest', 'other') THEN
    RETURN jsonb_build_object('error', 'INVALID_REASON');
  END IF;
  IF target IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = target) THEN
    RETURN jsonb_build_object('error', 'NOT_FOUND');
  END IF;
  IF target = auth.uid() THEN
    RETURN jsonb_build_object('error', 'SELF');
  END IF;
  SELECT s.status INTO cur_status FROM admin_private.account_status s WHERE s.owner_id = target
    FOR UPDATE;
  IF coalesce(cur_status, 'active') = new_status THEN
    RETURN jsonb_build_object('status', new_status, 'changed', false);
  END IF;
  INSERT INTO admin_private.account_status (owner_id, status, changed_at)
    VALUES (target, new_status, now())
    ON CONFLICT (owner_id) DO UPDATE SET status = EXCLUDED.status, changed_at = EXCLUDED.changed_at;
  PERFORM admin_private.audit(
    CASE new_status WHEN 'suspended' THEN 'account.suspend' ELSE 'account.restore' END,
    target, jsonb_build_object('reason', reason));
  RETURN jsonb_build_object('status', new_status, 'changed', true);
END $$;

-- ---------------------------------------------------------------------------
-- D7: sync health, as totals only: no record data and no emails.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.admin_sync_health() RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
BEGIN
  IF NOT admin_private.allowed('operations', 'sync.health') THEN
    RETURN admin_private.forbidden();
  END IF;
  RETURN jsonb_build_object(
    'synced24h', (SELECT count(*) FROM admin_private.sync_activity a
                   WHERE greatest(a.last_push_at, a.last_pull_at) > now() - interval '24 hours'),
    'synced7d', (SELECT count(*) FROM admin_private.sync_activity a
                  WHERE greatest(a.last_push_at, a.last_pull_at) > now() - interval '7 days'),
    'suspended', (SELECT count(*) FROM admin_private.account_status s
                   WHERE s.status = 'suspended'),
    'outcomes24h', coalesce((
      SELECT jsonb_object_agg(o.outcome, o.total) FROM (
        SELECT c.outcome, sum(c.count) AS total FROM admin_private.sync_outcomes c
         WHERE c.hour > date_trunc('hour', now()) - interval '24 hours'
         GROUP BY c.outcome) o), '{}'::jsonb),
    'latestRefusals', coalesce((
      SELECT jsonb_agg(jsonb_build_object('at', a.last_error_at, 'code', a.last_error_code,
                                          'accountId', a.owner_id)
                       ORDER BY a.last_error_at DESC)
        FROM (SELECT * FROM admin_private.sync_activity a
               WHERE a.last_error_at IS NOT NULL
               ORDER BY a.last_error_at DESC LIMIT 20) a), '[]'::jsonb));
END $$;

-- ---------------------------------------------------------------------------
-- D1: configuration, the minimum data format only (ADR-018).
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.admin_get_config() RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
BEGIN
  IF NOT admin_private.allowed('platform', 'config.read') THEN
    RETURN admin_private.forbidden();
  END IF;
  RETURN jsonb_build_object('minDataFormat', (SELECT c.min_data_format FROM public.sync_config c));
END $$;

CREATE FUNCTION public.admin_set_min_data_format(value integer) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
DECLARE
  previous integer;
BEGIN
  IF NOT admin_private.allowed('platform', 'config.minDataFormat') THEN
    RETURN admin_private.forbidden();
  END IF;
  IF value IS NULL OR value < 1 THEN
    RETURN jsonb_build_object('error', 'INVALID_VALUE');
  END IF;
  SELECT c.min_data_format INTO previous FROM public.sync_config c FOR UPDATE;
  IF previous = value THEN
    RETURN jsonb_build_object('minDataFormat', value, 'changed', false);
  END IF;
  UPDATE public.sync_config SET min_data_format = value WHERE id;
  PERFORM admin_private.audit('config.minDataFormat', NULL,
                              jsonb_build_object('from', previous, 'to', value));
  RETURN jsonb_build_object('minDataFormat', value, 'changed', true);
END $$;

-- ---------------------------------------------------------------------------
-- D8: the audit log, newest first, in pages. Reading it is not logged.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.admin_audit_log(before_id bigint, max_rows integer) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
BEGIN
  IF NOT admin_private.allowed('auditor', 'audit.read') THEN
    RETURN admin_private.forbidden();
  END IF;
  RETURN jsonb_build_object('events', coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', e.id, 'at', e.at, 'actorId', e.actor_id,
                                        'actorKind', e.actor_kind, 'action', e.action,
                                        'targetId', e.target_id, 'details', e.details)
                     ORDER BY e.id DESC)
      FROM (SELECT * FROM admin_private.audit_events e
             WHERE before_id IS NULL OR e.id < before_id
             ORDER BY e.id DESC
             LIMIT least(greatest(coalesce(max_rows, 50), 1), 200)) e), '[]'::jsonb));
END $$;

-- ---------------------------------------------------------------------------
-- D3: roles are granted and removed only from the server machine, with the service role
-- (scripts/admin-roles.mjs). Each change writes an audit event.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.admin_grant_role(p_email text, p_role text, p_granted boolean)
  RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
DECLARE
  target uuid;
  n      integer;
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('support', 'operations', 'platform', 'auditor') THEN
    RETURN jsonb_build_object('error', 'INVALID_ROLE');
  END IF;
  SELECT u.id INTO target FROM auth.users u WHERE lower(u.email) = lower(btrim(p_email));
  IF target IS NULL THEN
    RETURN jsonb_build_object('error', 'NOT_FOUND');
  END IF;
  IF p_granted THEN
    INSERT INTO admin_private.roles (user_id, role, granted_by) VALUES (target, p_role, 'script')
      ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM admin_private.roles r WHERE r.user_id = target AND r.role = p_role;
  END IF;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN
    INSERT INTO admin_private.audit_events (actor_kind, action, target_id, details)
      VALUES ('script', CASE WHEN p_granted THEN 'role.grant' ELSE 'role.remove' END, target,
              jsonb_build_object('role', p_role));
  END IF;
  RETURN jsonb_build_object('accountId', target, 'changed', n > 0);
END $$;

-- ---------------------------------------------------------------------------
-- Sync gates (D6, D9). sync-push calls ep_push_gate with the service role for the signed-in
-- owner; pull_changes calls ep_pull_gate as the caller. Each is one primary-key read.
-- ---------------------------------------------------------------------------
CREATE FUNCTION admin_private.refusal_of(owner uuid) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
  AS $$
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM admin_private.account_status s
                    WHERE s.owner_id = owner AND s.status = 'suspended') THEN 'accountSuspended'
      WHEN EXISTS (SELECT 1 FROM admin_private.roles r WHERE r.user_id = owner) THEN 'adminAccount'
      ELSE NULL END
  $$;

CREATE FUNCTION public.ep_push_gate(owner uuid) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
  AS $$ SELECT admin_private.refusal_of(owner) $$;

-- One push's outcome (D7): the account's last push and last refusal, and the hourly count.
CREATE FUNCTION public.ep_record_push(p_owner uuid, p_outcome text, p_code text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
BEGIN
  INSERT INTO admin_private.sync_outcomes AS o (hour, outcome, count)
    VALUES (date_trunc('hour', now()), p_outcome, 1)
    ON CONFLICT (hour, outcome) DO UPDATE SET count = o.count + 1;
  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_owner) THEN
    INSERT INTO admin_private.sync_activity AS a (owner_id, last_push_at, last_error_code,
                                                  last_error_at)
      VALUES (p_owner, now(), p_code, CASE WHEN p_code IS NULL THEN NULL ELSE now() END)
      ON CONFLICT (owner_id) DO UPDATE SET
        last_push_at = now(),
        last_error_code = coalesce(EXCLUDED.last_error_code, a.last_error_code),
        last_error_at = coalesce(EXCLUDED.last_error_at, a.last_error_at);
  END IF;
END $$;

CREATE FUNCTION public.ep_pull_gate() RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
  AS $$
DECLARE
  caller  uuid := auth.uid();
  refusal text;
BEGIN
  IF caller IS NULL THEN
    RETURN NULL;
  END IF;
  refusal := admin_private.refusal_of(caller);
  INSERT INTO admin_private.sync_activity AS a (owner_id, last_pull_at)
    VALUES (caller, now())
    ON CONFLICT (owner_id) DO UPDATE SET last_pull_at = now();
  RETURN refusal;
END $$;

-- Pull answers a refusal instead of rows for a suspended or admin account. Same rows and order
-- as 20261223000000 otherwise; a later migration that adds a table replaces this whole
-- function, keeping the gate.
CREATE OR REPLACE FUNCTION public.pull_changes(after bigint, max_rows integer) RETURNS jsonb
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, public
  AS $$
DECLARE
  refusal text := public.ep_pull_gate();
BEGIN
  IF refusal IS NOT NULL THEN
    RETURN jsonb_build_object(
      'minDataFormat', (SELECT min_data_format FROM public.sync_config),
      'rows', '[]'::jsonb,
      'refused', refusal);
  END IF;
  RETURN (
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
      UNION ALL SELECT 'profile_settings', server_seq, data FROM public.profile_settings WHERE server_seq > after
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
        '[]'::jsonb)));
END $$;

-- ---------------------------------------------------------------------------
-- Grants. admin_private stays closed; each function is granted only where it is called.
-- ---------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA admin_private FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA admin_private FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_my_roles() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_record_sign_in() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_lookup_account(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_account_status(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_sync_health() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_config() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_min_data_format(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_audit_log(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_my_roles() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_sign_in() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_lookup_account(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_account_status(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_sync_health() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_config() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_min_data_format(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_audit_log(bigint, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_grant_role(text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_grant_role(text, text, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.ep_push_gate(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ep_record_push(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ep_push_gate(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.ep_record_push(uuid, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.ep_pull_gate() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ep_pull_gate() TO authenticated;
REVOKE ALL ON FUNCTION public.pull_changes(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pull_changes(bigint, integer) TO authenticated;
