-- Regression check for the MCP RPCs and the token table (20260918100005 and
-- 20260919100000..100004). Runs as the role the API really uses (anon) inside a
-- transaction that is always rolled back; the two test tokens exist only there.
--   1. add_mcp_token refuses anything that is not exactly 64 lowercase hex.
--   2. mcp_owner_id refuses to guess when there is more than one user.
--   3. Bad, null and revoked tokens raise 28000; anon cannot touch tables or
--      the private schema directly.
--   4. Every write path works end to end: project, summary entry, messages
--      (which spawn the automatic action), action status changes, due_date
--      stored as the date given, confidence CHECKs.
--   5. At most one open action per project, for every origin, in both directions.
--   6. increment_mcp_rate_limit counts per minute for a valid token.
--   7. read_project bounds messages and summary entries, never actions.
--   8. p_since: project/summary_log/whatsapp_log/pending_actions are filtered by
--      updated_at (summary_log and whatsapp_log also by created_at, since they are
--      editable), *_total stays the real total, as_of advances and is an exact
--      exclusive boundary for the next call.
BEGIN;

SELECT digital_brain_private.add_mcp_token(repeat('ab', 32), 'regression active');
INSERT INTO digital_brain_private.mcp_tokens (token_hash, label, revoked_at)
VALUES (encode(sha256(convert_to(repeat('cd', 32), 'utf8')), 'hex'), 'regression revoked', now());

-- 1. add_mcp_token input validation (as the owner role)
DO $$
DECLARE t record; ok boolean;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    ('wrapped in angle brackets', '<' || repeat('a', 64) || '>', 'x'),
    ('too short', 'abc', 'x'),
    ('upper case', repeat('A', 64), 'x'),
    ('blank label', repeat('e', 64), '   ')
  ) AS x(name, tok, label) LOOP
    ok := false;
    BEGIN
      PERFORM digital_brain_private.add_mcp_token(t.tok, t.label);
    EXCEPTION WHEN raise_exception THEN ok := true;
    END;
    IF NOT ok THEN RAISE EXCEPTION 'add_mcp_token accepted: %', t.name; END IF;
  END LOOP;
END $$;

-- 2. a second auth user makes mcp_owner_id refuse
DO $$
DECLARE ok boolean := false;
BEGIN
  INSERT INTO auth.users (id, aud, role, email)
  VALUES (gen_random_uuid(), 'authenticated', 'authenticated', 'mcp-regression@example.invalid');
  BEGIN
    PERFORM digital_brain_private.mcp_owner_id();
  EXCEPTION WHEN raise_exception THEN ok := true;
  END;
  DELETE FROM auth.users WHERE email = 'mcp-regression@example.invalid';
  IF NOT ok THEN RAISE EXCEPTION 'mcp_owner_id accepted more than one user'; END IF;
END $$;

SET LOCAL ROLE anon;

DO $$
DECLARE
  v_tok text := repeat('ab', 32);
  v_revoked text := repeat('cd', 32);
  t record;
  ok boolean;
  st text;
  msg text;
  n1 int;
  n2 int;
  v_project public.projects%ROWTYPE;
  v_summary public.project_summary_log%ROWTYPE;
  v_action public.pending_actions%ROWTYPE;
  v_read jsonb;
  v_auto uuid;
  i int;
  v_since0 timestamptz;
  v_since1 timestamptz;
  v_since2 timestamptz;
  v_since3 timestamptz;
  v_action_id uuid;
BEGIN
  -- 3. authentication and privilege boundaries, by SQLSTATE
  FOR t IN SELECT * FROM (VALUES
    ('bad token', format('select public.mcp_list_projects(%L)', 'nope'), '28000'),
    ('null token', 'select public.mcp_list_projects(null)', '28000'),
    ('revoked token', format('select public.mcp_list_projects(%L)', v_revoked), '28000'),
    ('rate limit with a bad token', format('select public.increment_mcp_rate_limit(%L)', 'nope'), '28000'),
    ('anon reads a table', 'select count(*) from public.projects', '42501'),
    ('anon reads the token table', 'select count(*) from digital_brain_private.mcp_tokens', '42501'),
    ('anon calls add_mcp_token', 'select digital_brain_private.add_mcp_token(repeat(''a'', 64), ''x'')', '42501'),
    ('anon calls mcp_authorize', format('select digital_brain_private.mcp_authorize(%L)', v_tok), '42501'),
    ('project of nobody', format('select public.mcp_read_project(%L, %L)', v_tok, gen_random_uuid()), 'P0002'),
    ('project cannot be created archived', format('select public.mcp_create_project(%L, %L, null, %L)', v_tok, 'x', 'archived'), '23514'),
    ('action on an unknown project', format('select public.mcp_create_pending_action(%L, %L, %L)', v_tok, gen_random_uuid(), 't'), 'P0002'),
    ('status of an unknown action', format('select public.mcp_update_pending_action_status(%L, %L, %L)', v_tok, gen_random_uuid(), 'done'), 'P0002')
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

  -- 4. write paths
  v_project := public.mcp_create_project(v_tok, 'MCP regression project', 'created by the regression suite');
  IF v_project.status <> 'active' OR v_project.recorded_by <> 'mcp' THEN
    RAISE EXCEPTION 'create_project returned an unexpected row';
  END IF;

  v_summary := public.mcp_add_summary_entry(v_tok, v_project.id, 'Title', 'Content', 'INFERRED');
  IF v_summary.confidence <> 'INFERRED' OR v_summary.recorded_by <> 'mcp' THEN
    RAISE EXCEPTION 'add_summary_entry returned an unexpected row';
  END IF;

  ok := false;
  BEGIN
    PERFORM public.mcp_add_summary_entry(v_tok, v_project.id, 'T', 'C', 'MAYBE');
  EXCEPTION WHEN check_violation THEN ok := true;
  END;
  IF NOT ok THEN RAISE EXCEPTION 'an invalid confidence was accepted'; END IF;

  PERFORM public.mcp_add_message(v_tok, v_project.id, 'QA', 'first', now(), 'First', 'EXTRACTED');
  PERFORM public.mcp_add_message(v_tok, v_project.id, 'QA', 'second', now(), 'Second', 'AMBIGUOUS');

  v_read := public.mcp_read_project(v_tok, v_project.id);
  IF jsonb_array_length(v_read -> 'messages') <> 2 OR jsonb_array_length(v_read -> 'summary_log') <> 1 THEN
    RAISE EXCEPTION 'read_project did not return the rows just written';
  END IF;
  IF jsonb_array_length(v_read -> 'pending_actions') <> 1 THEN
    RAISE EXCEPTION 'two messages must leave exactly one automatic action, got %', jsonb_array_length(v_read -> 'pending_actions');
  END IF;
  IF (v_read ->> 'messages_total')::int IS DISTINCT FROM 2 OR (v_read ->> 'summary_log_total')::int IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'read_project totals must equal the row counts of a small project';
  END IF;
  v_auto := ((v_read -> 'pending_actions') -> 0 ->> 'id')::uuid;

  -- 5. one open action per project, for every origin -- queues instead of erroring
  v_action := public.mcp_create_pending_action(v_tok, v_project.id, 'blocked');
  IF v_action.status <> 'queued' OR v_action.jump_queue THEN
    RAISE EXCEPTION 'create_pending_action must queue (not jump) while an action is open, got status=%, jump_queue=%', v_action.status, v_action.jump_queue;
  END IF;
  -- clean it up now: it exists for real (unlike the old 23505 behaviour), so
  -- left queued it would get promoted the moment v_auto closes below and
  -- throw off every assertion after this point.
  PERFORM public.mcp_update_pending_action_status(v_tok, v_action.id, 'done');

  v_action := public.mcp_update_pending_action_status(v_tok, v_auto, 'in_progress');
  IF v_action.status <> 'in_progress' OR v_action.last_modified_by <> 'mcp' THEN
    RAISE EXCEPTION 'update_pending_action_status returned an unexpected row';
  END IF;
  ok := false;
  BEGIN
    PERFORM public.mcp_update_pending_action_status(v_tok, v_auto, 'bogus');
  EXCEPTION WHEN check_violation THEN ok := true;
  END;
  IF NOT ok THEN RAISE EXCEPTION 'an invalid action status was accepted'; END IF;
  PERFORM public.mcp_update_pending_action_status(v_tok, v_auto, 'done');

  v_action := public.mcp_create_pending_action(v_tok, v_project.id, 'Follow up', 'from the suite', date '2026-10-01', 'INFERRED');
  IF v_action.due_date IS DISTINCT FROM date '2026-10-01' OR v_action.origin <> 'mcp'
     OR v_action.confidence <> 'INFERRED' OR v_action.status <> 'pending' THEN
    RAISE EXCEPTION 'create_pending_action stored an unexpected row (due_date %)', v_action.due_date;
  END IF;

  v_action := public.mcp_create_pending_action(v_tok, v_project.id, 'second open');
  IF v_action.status <> 'queued' THEN RAISE EXCEPTION 'a second create while one is open must queue, got %', v_action.status; END IF;

  v_action := public.mcp_update_pending_action_status(v_tok, v_auto, 'pending');
  IF v_action.status <> 'queued' OR NOT v_action.jump_queue THEN
    RAISE EXCEPTION 'reopening the automatic action while an mcp one is open must queue with jump_queue, got status=%, jump_queue=%', v_action.status, v_action.jump_queue;
  END IF;

  PERFORM public.mcp_add_message(v_tok, v_project.id, 'QA', 'third', now(), 'Third', 'EXTRACTED');
  v_read := public.mcp_read_project(v_tok, v_project.id);
  SELECT count(*) INTO n1 FROM jsonb_array_elements(v_read -> 'pending_actions') a
   WHERE a ->> 'status' IN ('pending', 'in_progress');
  IF n1 <> 1 THEN RAISE EXCEPTION 'a message with an mcp action open must add no open action, got %', n1; END IF;

  SELECT count(*) INTO n1 FROM public.mcp_list_pending_actions(v_tok, v_project.id, 'pending');
  SELECT count(*) INTO n2 FROM public.mcp_list_projects(v_tok, 'active') p WHERE p.id = v_project.id;
  IF n1 <> 1 OR n2 <> 1 THEN RAISE EXCEPTION 'list functions disagree with the data (% / %)', n1, n2; END IF;

  -- 6. rate limit counter
  n1 := public.increment_mcp_rate_limit(v_tok);
  n2 := public.increment_mcp_rate_limit(v_tok);
  IF n2 <> n1 + 1 THEN RAISE EXCEPTION 'increment_mcp_rate_limit did not count (% then %)', n1, n2; END IF;

  -- 7. read_project bounds messages (150) and summary entries (40), never actions
  v_project := public.mcp_create_project(v_tok, 'MCP read limits project');
  FOR i IN 1..151 LOOP
    PERFORM public.mcp_add_message(v_tok, v_project.id, 'QA', 'm' || i, now() - make_interval(secs => 200 - i), 'M' || i, 'EXTRACTED');
  END LOOP;
  FOR i IN 1..41 LOOP
    PERFORM public.mcp_add_summary_entry(v_tok, v_project.id, 'S' || i, 'entry ' || i, 'EXTRACTED');
  END LOOP;
  -- one automatic action exists already (from the messages); close it and open five more, one at a time
  FOR i IN 1..5 LOOP
    v_read := public.mcp_read_project(v_tok, v_project.id);
    PERFORM public.mcp_update_pending_action_status(
      v_tok,
      (SELECT (a ->> 'id')::uuid FROM jsonb_array_elements(v_read -> 'pending_actions') a
        WHERE a ->> 'status' IN ('pending', 'in_progress') LIMIT 1),
      'done');
    PERFORM public.mcp_create_pending_action(v_tok, v_project.id, 'action ' || i);
  END LOOP;

  v_read := public.mcp_read_project(v_tok, v_project.id);
  IF jsonb_array_length(v_read -> 'messages') IS DISTINCT FROM 150 OR (v_read ->> 'messages_total')::int IS DISTINCT FROM 151 THEN
    RAISE EXCEPTION 'messages: expected 150 of 151, got % of %', jsonb_array_length(v_read -> 'messages'), v_read ->> 'messages_total';
  END IF;
  IF (v_read -> 'messages' -> 0 ->> 'message') IS DISTINCT FROM 'm151' OR (v_read -> 'messages' -> 149 ->> 'message') IS DISTINCT FROM 'm2' THEN
    RAISE EXCEPTION 'messages must be the newest 150, newest first (got % ... %)', v_read -> 'messages' -> 0 ->> 'message', v_read -> 'messages' -> 149 ->> 'message';
  END IF;
  IF jsonb_array_length(v_read -> 'summary_log') IS DISTINCT FROM 40 OR (v_read ->> 'summary_log_total')::int IS DISTINCT FROM 41 THEN
    RAISE EXCEPTION 'summary_log: expected 40 of 41, got % of %', jsonb_array_length(v_read -> 'summary_log'), v_read ->> 'summary_log_total';
  END IF;
  IF jsonb_array_length(v_read -> 'pending_actions') IS DISTINCT FROM 6 THEN
    RAISE EXCEPTION 'pending_actions must not be limited: expected 6, got %', jsonb_array_length(v_read -> 'pending_actions');
  END IF;
  IF (v_read -> 'limits' ->> 'messages')::int IS DISTINCT FROM 150 OR (v_read -> 'limits' ->> 'summary_log')::int IS DISTINCT FROM 40 THEN
    RAISE EXCEPTION 'read_project must report its limits';
  END IF;

  -- 8. p_since incremental reads
  v_project := public.mcp_create_project(v_tok, 'MCP p_since project');
  v_read := public.mcp_read_project(v_tok, v_project.id);
  IF v_read -> 'project' IS NULL OR v_read ->> 'as_of' IS NULL THEN
    RAISE EXCEPTION 'read_project without p_since must return project and as_of';
  END IF;
  v_since0 := (v_read ->> 'as_of')::timestamptz;

  PERFORM pg_sleep(0.02);
  PERFORM public.mcp_add_message(v_tok, v_project.id, 'QA', 'm1', now(), 'M1', 'EXTRACTED');

  v_read := public.mcp_read_project(v_tok, v_project.id, v_since0);
  IF v_read -> 'project' IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'project must be null when p_since is newer than its updated_at, got %', v_read -> 'project';
  END IF;
  IF jsonb_array_length(v_read -> 'messages') <> 1 OR (v_read ->> 'messages_total')::int <> 1 THEN
    RAISE EXCEPTION 'p_since must return only the new message';
  END IF;
  v_since1 := (v_read ->> 'as_of')::timestamptz;
  IF v_since1 <= v_since0 THEN RAISE EXCEPTION 'as_of did not advance'; END IF;

  PERFORM pg_sleep(0.02);
  -- inserting a summary entry also bumps projects.updated_at, via the
  -- cached-summary refresh trigger, not just a direct edit of the project
  PERFORM public.mcp_add_summary_entry(v_tok, v_project.id, 'S1', 'content', 'EXTRACTED');

  v_read := public.mcp_read_project(v_tok, v_project.id, v_since1);
  IF v_read -> 'project' IS NULL OR v_read -> 'project' = 'null'::jsonb THEN
    RAISE EXCEPTION 'a summary insert bumps the project cache and updated_at, so project must be returned';
  END IF;
  IF jsonb_array_length(v_read -> 'messages') <> 0 THEN
    RAISE EXCEPTION 'the older message must not reappear once already past p_since';
  END IF;
  IF (v_read ->> 'messages_total')::int <> 1 THEN
    RAISE EXCEPTION 'messages_total must stay the real total regardless of p_since, got %', v_read ->> 'messages_total';
  END IF;
  IF jsonb_array_length(v_read -> 'summary_log') <> 1 OR (v_read ->> 'summary_log_total')::int <> 1 THEN
    RAISE EXCEPTION 'p_since must return the new summary entry';
  END IF;
  v_since2 := (v_read ->> 'as_of')::timestamptz;

  v_read := public.mcp_read_project(v_tok, v_project.id, v_since2);
  IF jsonb_array_length(v_read -> 'pending_actions') <> 0 THEN
    RAISE EXCEPTION 'no action change since v_since2, pending_actions must be empty';
  END IF;

  SELECT id INTO v_action_id FROM public.mcp_list_pending_actions(v_tok, v_project.id, 'pending') LIMIT 1;
  PERFORM pg_sleep(0.02);
  PERFORM public.mcp_update_pending_action_status(v_tok, v_action_id, 'in_progress');

  v_read := public.mcp_read_project(v_tok, v_project.id, v_since2);
  IF jsonb_array_length(v_read -> 'pending_actions') <> 1 THEN
    RAISE EXCEPTION 'the status change must appear in an incremental read';
  END IF;
  v_since3 := (v_read ->> 'as_of')::timestamptz;

  -- boundary: p_since equal to the response's own as_of excludes everything
  -- already seen in that response (as_of is captured before the reads run,
  -- so it is always <= every updated_at it returned)
  v_read := public.mcp_read_project(v_tok, v_project.id, v_since3);
  IF jsonb_array_length(v_read -> 'pending_actions') <> 0 OR jsonb_array_length(v_read -> 'messages') <> 0
     OR jsonb_array_length(v_read -> 'summary_log') <> 0 OR v_read -> 'project' IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'p_since equal to as_of must exclude everything unchanged since, got %', v_read;
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
SELECT 'PASS: token validation, owner guard, auth boundaries, all write paths, one open action per project for every origin, rate limit counter' AS result;
