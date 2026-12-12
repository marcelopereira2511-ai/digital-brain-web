-- Regression check for the pending migration that adds read-only web access
-- to public.playbooks for the signed-in owner (GRANT SELECT TO authenticated
-- + a permissive USING (true) policy + the usual RESTRICTIVE require_aal2),
-- alongside the existing MCP RPC surface (playbooks-regression.sql covers
-- that separately and must keep passing, unaffected by this migration).
-- Mirrors aal2-rls-simulation.sql's set_config approach for simulating AAL1
-- vs AAL2, and playbooks-regression.sql's SQLSTATE-assertion loop for denials.
--   1. public.playbooks has a RESTRICTIVE require_aal2 policy.
--   2. authenticated + aal2 can SELECT; authenticated + aal1 sees zero rows.
--   3. authenticated (even at aal2) cannot INSERT, UPDATE or DELETE -- only
--      SELECT was granted; writes stay exclusive to the mcp_*_playbook RPCs.
--   4. anon is unaffected by this migration: SELECT, INSERT, UPDATE and
--      DELETE all still raise 42501, exactly as before.
BEGIN;

INSERT INTO public.playbooks (title, summary, content)
VALUES ('Authenticated-read regression seed', 'Seed row for this test', 'content');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'playbooks' AND policyname = 'require_aal2' AND permissive = 'RESTRICTIVE'
  ) THEN
    RAISE EXCEPTION 'public.playbooks has no RESTRICTIVE require_aal2 policy';
  END IF;
END $$;

SELECT set_config(
  'request.jwt.claims',
  jsonb_build_object('sub', (SELECT id FROM auth.users LIMIT 1), 'aal', 'aal2')::text,
  true
);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  sub_claim text := current_setting('request.jwt.claims')::jsonb ->> 'sub';
  n_aal2 int;
  n_aal1 int;
  t record;
  ok boolean;
  st text;
BEGIN
  -- 2. aal2 reads, aal1 does not
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', sub_claim, 'aal', 'aal2')::text, true);
  SELECT count(*) INTO n_aal2 FROM public.playbooks;
  IF n_aal2 = 0 THEN
    RAISE EXCEPTION 'AAL2 sees no rows: cannot prove the AAL1 check below is the policy, not an empty table';
  END IF;

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', sub_claim, 'aal', 'aal1')::text, true);
  SELECT count(*) INTO n_aal1 FROM public.playbooks;
  IF n_aal1 <> 0 THEN
    RAISE EXCEPTION 'AAL1 leaked % rows from public.playbooks (AAL2 sees %)', n_aal1, n_aal2;
  END IF;

  -- 3. back to aal2: SELECT works, writes don't
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', sub_claim, 'aal', 'aal2')::text, true);
  FOR t IN SELECT * FROM (VALUES
    ('authenticated inserts', 'insert into public.playbooks (title, summary, content) values (''t'', ''s'', ''c'')'),
    ('authenticated updates', 'update public.playbooks set title = ''x'''),
    ('authenticated deletes', 'delete from public.playbooks')
  ) AS x(name, q) LOOP
    ok := false;
    BEGIN
      EXECUTE t.q;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
      ok := (st = '42501');
    END;
    IF NOT ok THEN RAISE EXCEPTION 'expected 42501 (permission denied) for: %', t.name; END IF;
  END LOOP;
END $$;

RESET ROLE;
SET LOCAL ROLE anon;

DO $$
DECLARE
  t record;
  ok boolean;
  st text;
BEGIN
  -- 4. anon unaffected by this migration
  FOR t IN SELECT * FROM (VALUES
    ('anon reads', 'select count(*) from public.playbooks'),
    ('anon inserts', 'insert into public.playbooks (title, summary, content) values (''t'', ''s'', ''c'')'),
    ('anon updates', 'update public.playbooks set title = ''x'''),
    ('anon deletes', 'delete from public.playbooks')
  ) AS x(name, q) LOOP
    ok := false;
    BEGIN
      EXECUTE t.q;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
      ok := (st = '42501');
    END;
    IF NOT ok THEN RAISE EXCEPTION 'expected 42501 (permission denied) for: %', t.name; END IF;
  END LOOP;
END $$;

RESET ROLE;
ROLLBACK;
SELECT 'PASS: playbooks require_aal2 present, AAL2 reads / AAL1 blocked, authenticated cannot write, anon still fully blocked' AS result;
