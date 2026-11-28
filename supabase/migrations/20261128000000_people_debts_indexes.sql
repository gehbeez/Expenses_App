-- EP-100: cloud people, debts and payments. Plan: docs/architecture/ep-100-plan.md.
--
-- 20261115000000 made these tables with `LIKE public.profiles INCLUDING ALL`, which copied the
-- profiles' "one active row per owner" unique index (20261112000100): an account could hold only
-- one live person, debt and payment, and a second one was refused on every push. It also made
-- (owner_id, server_seq) indexes on top of the copied ones, so each table had two the same (D1).
--
-- Only indexes are dropped. No row is changed, deleted or rewritten; RLS, triggers, the version
-- check, server_seq and purge_owner() are untouched.

DROP INDEX public.people_owner_id_idx;
DROP INDEX public.debts_owner_id_idx;
DROP INDEX public.debt_settlements_owner_id_idx;

DROP INDEX public.people_owner_id_server_seq_idx1;
DROP INDEX public.debts_owner_id_server_seq_idx1;
DROP INDEX public.debt_settlements_owner_id_server_seq_idx1;
