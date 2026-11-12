-- EP-020 (owner, 2026-11-12): an account holds at most one active profile. When two devices
-- link at the same time, the first commit wins and the second insert fails (23505); the app
-- then asks the user to choose (case C or D). A tombstoned profile does not count.
CREATE UNIQUE INDEX profiles_one_active_per_owner
  ON public.profiles (owner_id)
  WHERE deleted_at IS NULL;
