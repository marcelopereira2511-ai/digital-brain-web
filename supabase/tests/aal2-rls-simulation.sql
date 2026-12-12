-- Regression check for the require_aal2 RESTRICTIVE policies
-- (20260915100000_require_aal2.sql, later extended to log_entries).
--
-- This file began as the pre-flight simulation that proved the policy safe
-- before it was applied (it created "require_aal2_sim" on the old fronts /
-- front_summary_log tables). The real policies exist now, so it asserts them
-- directly. Read-only, inside a transaction that is always rolled back.
--   1. Every protected table has a RESTRICTIVE require_aal2 policy.
--   2. An AAL1-only session sees zero rows on every protected table.
--   3. There is data to prove (2) with: the AAL2 session sees some rows, so an
--      empty result for AAL1 is the policy, not an empty database.
BEGIN;

SELECT set_config(
  'request.jwt.claims',
  jsonb_build_object('sub', (SELECT id FROM auth.users LIMIT 1), 'aal', 'aal2')::text,
  true
);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  t text;
  n_aal2 int;
  n_aal1 int;
  total_aal2 int := 0;
  sub_claim text := current_setting('request.jwt.claims')::jsonb ->> 'sub';
BEGIN
  FOREACH t IN ARRAY ARRAY['projects','whatsapp_log','project_summary_log','pending_actions','log_entries'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t AND policyname = 'require_aal2' AND permissive = 'RESTRICTIVE'
    ) THEN
      RAISE EXCEPTION 'public.% has no RESTRICTIVE require_aal2 policy', t;
    END IF;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', sub_claim, 'aal', 'aal2')::text, true);
    EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n_aal2;
    total_aal2 := total_aal2 + n_aal2;
    IF n_aal2 = 0 THEN
      RAISE NOTICE 'public.% has no rows visible to AAL2: its AAL1 check below passes vacuously', t;
    END IF;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', sub_claim, 'aal', 'aal1')::text, true);
    EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n_aal1;
    IF n_aal1 <> 0 THEN
      RAISE EXCEPTION 'AAL1 leaked % rows from public.% (AAL2 sees %)', n_aal1, t, n_aal2;
    END IF;
  END LOOP;

  IF total_aal2 = 0 THEN
    RAISE EXCEPTION 'No rows visible to AAL2 on any protected table: this run cannot prove the gate';
  END IF;
END $$;

ROLLBACK;
SELECT 'PASS: require_aal2 present on all 5 tables, AAL1 sees zero rows on each while AAL2 sees data' AS result;
