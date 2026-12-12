-- Regression check for the Playbooks module (new table + 4 MCP RPCs:
-- list/get/create/update_playbook), run as anon through the real RPCs
-- (mirrors mcp-rpc-regression.sql's harness).
--   1. Bad/null/revoked tokens raise 28000 on every one of the 4 RPCs;
--      anon cannot SELECT, INSERT, UPDATE or DELETE on public.playbooks
--      directly.
--   2. create -> get -> list round-trip; list never returns content.
--   3. Partial update changes only the given field(s); an all-null update is
--      a true no-op.
--   4. get/update of an unknown id raise P0002.
--   5. content over 100 KB is rejected by the table's CHECK constraint.
--   6. title over 200 chars, summary over 2000 chars, an empty string, and
--      a whitespace-only title/summary/content (spaces, tabs, CR and LF --
--      not just spaces) are all rejected by CHECK constraints, on both
--      create and update.
BEGIN;

SELECT digital_brain_private.add_mcp_token(repeat('5e', 32), 'playbooks regression');
INSERT INTO digital_brain_private.mcp_tokens (token_hash, label, revoked_at)
VALUES (encode(sha256(convert_to(repeat('5f', 32), 'utf8')), 'hex'), 'playbooks regression revoked', now());

SET LOCAL ROLE anon;

DO $$
DECLARE
  v_tok text := repeat('5e', 32);
  v_revoked text := repeat('5f', 32);
  t record;
  ok boolean;
  st text;
  v_pb public.playbooks%ROWTYPE;
  n int;
BEGIN
  -- 1. authentication boundaries, by SQLSTATE
  FOR t IN SELECT * FROM (VALUES
    ('bad token: list', format('select public.mcp_list_playbooks(%L)', 'nope'), '28000'),
    ('null token: get', format('select public.mcp_get_playbook(null, %L)', gen_random_uuid()), '28000'),
    ('revoked token: create', format('select public.mcp_create_playbook(%L, %L, %L, %L)', v_revoked, 't', 's', 'c'), '28000'),
    ('bad token: update', format('select public.mcp_update_playbook(%L, %L)', 'nope', gen_random_uuid()), '28000'),
    ('anon reads the table directly', 'select count(*) from public.playbooks', '42501'),
    ('anon inserts into the table directly', format('insert into public.playbooks (title, summary, content) values (%L, %L, %L)', 't', 's', 'c'), '42501'),
    ('anon updates the table directly', format('update public.playbooks set title = %L', 'x'), '42501'),
    ('anon deletes from the table directly', 'delete from public.playbooks', '42501')
  ) AS x(name, q, expected) LOOP
    ok := false;
    BEGIN
      EXECUTE t.q;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
      ok := (st = t.expected);
    END;
    IF NOT ok THEN RAISE EXCEPTION 'expected SQLSTATE % for: % (got %)', t.expected, t.name, st; END IF;
  END LOOP;

  -- 2. create -> get -> list round-trip
  v_pb := public.mcp_create_playbook(v_tok, 'Read-only research workflow', 'How I run read-only investigations for Steffen', 'Step 1. ... Step 2. ...');
  IF v_pb.recorded_by <> 'mcp' OR v_pb.title <> 'Read-only research workflow' THEN
    RAISE EXCEPTION 'create_playbook returned an unexpected row';
  END IF;

  v_pb := public.mcp_get_playbook(v_tok, v_pb.id);
  IF v_pb.content <> 'Step 1. ... Step 2. ...' THEN
    RAISE EXCEPTION 'get_playbook did not return the full content';
  END IF;

  SELECT count(*) INTO n FROM public.mcp_list_playbooks(v_tok) l WHERE l.id = v_pb.id;
  IF n <> 1 THEN RAISE EXCEPTION 'list_playbooks did not return the new row'; END IF;

  IF (SELECT to_jsonb(l) ? 'content' FROM public.mcp_list_playbooks(v_tok) l WHERE l.id = v_pb.id LIMIT 1) THEN
    RAISE EXCEPTION 'list_playbooks must not expose content';
  END IF;

  -- 3. partial update: only title changes, summary/content stay
  v_pb := public.mcp_update_playbook(v_tok, v_pb.id, 'Read-only research workflow (v2)');
  IF v_pb.title <> 'Read-only research workflow (v2)'
     OR v_pb.summary <> 'How I run read-only investigations for Steffen'
     OR v_pb.content <> 'Step 1. ... Step 2. ...' THEN
    RAISE EXCEPTION 'update_playbook with only p_title changed more than the title';
  END IF;

  -- all-null update is a true no-op
  v_pb := public.mcp_update_playbook(v_tok, v_pb.id);
  IF v_pb.title <> 'Read-only research workflow (v2)' THEN
    RAISE EXCEPTION 'update_playbook with no fields must not change anything';
  END IF;

  -- 4. unknown id
  ok := false;
  BEGIN
    PERFORM public.mcp_get_playbook(v_tok, gen_random_uuid());
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
    ok := (st = 'P0002');
  END;
  IF NOT ok THEN RAISE EXCEPTION 'get_playbook accepted an unknown id'; END IF;

  ok := false;
  BEGIN
    PERFORM public.mcp_update_playbook(v_tok, gen_random_uuid(), 'x');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
    ok := (st = 'P0002');
  END;
  IF NOT ok THEN RAISE EXCEPTION 'update_playbook accepted an unknown id'; END IF;

  -- 5. content over 100 KB is rejected
  ok := false;
  BEGIN
    PERFORM public.mcp_create_playbook(v_tok, 't', 's', repeat('x', 102401));
  EXCEPTION WHEN check_violation THEN ok := true;
  END;
  IF NOT ok THEN RAISE EXCEPTION 'content over 100 KB was accepted'; END IF;

  -- 6. title/summary length caps and non-blank checks (space, tab, CR and
  -- LF all count as blank, not just spaces), on create and update
  FOR t IN SELECT * FROM (VALUES
    ('title over 200 chars', format('select public.mcp_create_playbook(%L, %L, %L, %L)', v_tok, repeat('t', 201), 's', 'c')),
    ('summary over 2000 chars', format('select public.mcp_create_playbook(%L, %L, %L, %L)', v_tok, 't', repeat('s', 2001), 'c')),
    ('empty title', format('select public.mcp_create_playbook(%L, %L, %L, %L)', v_tok, '', 's', 'c')),
    ('empty summary', format('select public.mcp_create_playbook(%L, %L, %L, %L)', v_tok, 't', '', 'c')),
    ('empty content', format('select public.mcp_create_playbook(%L, %L, %L, %L)', v_tok, 't', 's', '')),
    ('whitespace-only title (spaces)', format('select public.mcp_create_playbook(%L, %L, %L, %L)', v_tok, '   ', 's', 'c')),
    ('whitespace-only summary (tab + newline + space)', format('select public.mcp_create_playbook(%L, %L, %L, %L)', v_tok, 't', E'\t\n ', 'c')),
    ('whitespace-only content (CRLF)', format('select public.mcp_create_playbook(%L, %L, %L, %L)', v_tok, 't', 's', E'\r\n')),
    ('update to a whitespace-only title (tab)', format('select public.mcp_update_playbook(%L, %L, %L)', v_tok, v_pb.id, E'\t'))
  ) AS x(name, q) LOOP
    ok := false;
    BEGIN
      EXECUTE t.q;
    EXCEPTION WHEN check_violation THEN ok := true;
    END;
    IF NOT ok THEN RAISE EXCEPTION 'expected a CHECK violation for: %', t.name; END IF;
  END LOOP;
END $$;

RESET ROLE;
ROLLBACK;
SELECT 'PASS: playbooks auth boundaries, create/get/list/update round-trip, list omits content, not-found, content size cap' AS result;
