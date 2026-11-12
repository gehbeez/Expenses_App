-- EP-020 (E4): a signed-in user deletes their own cloud rows and account, through the
-- account purge of the first migration (plan section 5). Local data on devices is untouched.
-- It takes no argument: the caller is always auth.uid(), so nobody can purge another account.

CREATE FUNCTION public.delete_my_cloud_data() RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
  AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'delete_my_cloud_data needs a signed-in user' USING ERRCODE = '42501';
  END IF;
  PERFORM public.purge_owner(caller);
END $$;

REVOKE ALL ON FUNCTION public.delete_my_cloud_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_cloud_data() TO authenticated;
