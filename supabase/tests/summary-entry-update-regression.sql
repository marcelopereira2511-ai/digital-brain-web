-- Regression check for mcp_update_summary_entry, run as anon through the real
-- RPCs (mirrors playbooks-regression.sql's harness).
--   1. Bad/null/revoked tokens raise 28000.
--   2. updated_at is taken from mcp_read_project's JSON text exactly as the
--      MCP client would send it (microsecond precision); an edit with it
--      passes.
--   3. That same value, reused after the edit, is now stale: it raises 40001
--      and changes nothing (checked via read_project, not the table).
--   4. Unknown entry / wrong project raise P0002 (not 40001).
--   5. Partial update changes only the given field; confidence, created_at
--      and project_id are never touched; last_modified_by becomes 'mcp'.
--   6. Editing the most recent entry refreshes projects.summary; editing an
--      older one does not.
BEGIN;

SELECT digital_brain_private.add_mcp_token(repeat('6e', 32), 'summary update regression');
INSERT INTO digital_brain_private.mcp_tokens (token_hash, label, revoked_at)
VALUES (encode(sha256(convert_to(repeat('6f', 32), 'utf8')), 'hex'), 'summary update regression revoked', now());

SET LOCAL ROLE anon;

DO $$
DECLARE
  v_tok text := repeat('6e', 32);
  v_revoked text := repeat('6f', 32);
  t record;
  ok boolean;
  st text;
  v_proj public.projects%ROWTYPE;
  v_other public.projects%ROWTYPE;
  v_old public.project_summary_log%ROWTYPE;
  v_new public.project_summary_log%ROWTYPE;
  v_row public.project_summary_log%ROWTYPE;
  v_read jsonb;
  v_ts_text text;
  v_stale_text text;
  v_chk_title text;
  v_chk_content text;
BEGIN
  -- 1. authentication boundaries
  FOR t IN SELECT * FROM (VALUES
    ('bad token', format('select public.mcp_update_summary_entry(%L, %L, %L, now(), %L)', 'nope', gen_random_uuid(), gen_random_uuid(), 'x')),
    ('null token', format('select public.mcp_update_summary_entry(null, %L, %L, now(), %L)', gen_random_uuid(), gen_random_uuid(), 'x')),
    ('revoked token', format('select public.mcp_update_summary_entry(%L, %L, %L, now(), %L)', v_revoked, gen_random_uuid(), gen_random_uuid(), 'x'))
  ) AS x(name, q) LOOP
    ok := false;
    BEGIN
      EXECUTE t.q;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
      ok := (st = '28000');
    END;
    IF NOT ok THEN RAISE EXCEPTION 'expected 28000 for: % (got %)', t.name, st; END IF;
  END LOOP;

  -- fixtures: two projects, an older and a newer entry on the first
  v_proj := public.mcp_create_project(v_tok, 'QA summary entry update');
  v_other := public.mcp_create_project(v_tok, 'QA summary entry update (other)');
  v_old := public.mcp_add_summary_entry(v_tok, v_proj.id, 'Old entry', 'old v1', 'INFERRED');
  PERFORM pg_sleep(0.01);
  v_new := public.mcp_add_summary_entry(v_tok, v_proj.id, 'New entry', 'new v1', 'EXTRACTED');

  -- 2. updated_at exactly as read_project returns it (JSON text, microseconds)
  v_read := public.mcp_read_project(v_tok, v_proj.id);
  SELECT e->>'updated_at' INTO v_ts_text
    FROM jsonb_array_elements(v_read->'summary_log') e WHERE (e->>'id')::uuid = v_new.id;
  IF v_ts_text !~ '\.\d{1,6}' THEN
    RAISE EXCEPTION 'read_project updated_at has no fractional seconds: %', v_ts_text;
  END IF;
  IF v_ts_text::timestamptz <> v_new.updated_at THEN
    RAISE EXCEPTION 'JSON updated_at (%) does not round-trip to the row value (%)', v_ts_text, v_new.updated_at;
  END IF;

  v_row := public.mcp_update_summary_entry(v_tok, v_proj.id, v_new.id, v_ts_text::timestamptz, NULL, 'new v2');
  IF v_row.content <> 'new v2' OR v_row.title <> 'New entry' THEN
    RAISE EXCEPTION 'partial update (content only) changed the wrong fields';
  END IF;
  IF v_row.confidence <> v_new.confidence OR v_row.created_at <> v_new.created_at OR v_row.project_id <> v_new.project_id THEN
    RAISE EXCEPTION 'update touched confidence/created_at/project_id';
  END IF;
  IF v_row.last_modified_by IS DISTINCT FROM 'mcp' THEN RAISE EXCEPTION 'last_modified_by not set to mcp'; END IF;
  IF v_row.updated_at <= v_new.updated_at THEN RAISE EXCEPTION 'updated_at was not bumped'; END IF;

  -- 3. the now-stale value is rejected with 40001 and nothing changes
  v_stale_text := v_ts_text;
  ok := false;
  BEGIN
    PERFORM public.mcp_update_summary_entry(v_tok, v_proj.id, v_new.id, v_stale_text::timestamptz, 'Stale title', NULL);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
    ok := (st = '40001');
  END;
  IF NOT ok THEN RAISE EXCEPTION 'stale updated_at should raise 40001 (got %)', st; END IF;
  v_read := public.mcp_read_project(v_tok, v_proj.id);
  SELECT e->>'title', e->>'content' INTO v_chk_title, v_chk_content
    FROM jsonb_array_elements(v_read->'summary_log') e WHERE (e->>'id')::uuid = v_new.id;
  IF v_chk_title IS DISTINCT FROM 'New entry' OR v_chk_content IS DISTINCT FROM 'new v2' THEN
    RAISE EXCEPTION 'stale update changed the row (title %, content %)', v_chk_title, v_chk_content;
  END IF;

  -- current value (from the step-2 result) is accepted; title+content together
  v_row := public.mcp_update_summary_entry(v_tok, v_proj.id, v_new.id, v_row.updated_at, 'New title', 'new v3');
  IF v_row.title <> 'New title' OR v_row.content <> 'new v3' THEN RAISE EXCEPTION 'title+content update failed'; END IF;

  -- 4. P0002 for unknown entry and for an entry under the wrong project
  FOR t IN SELECT * FROM (VALUES
    ('unknown entry', format('select public.mcp_update_summary_entry(%L, %L, %L, now(), %L)', v_tok, v_proj.id, gen_random_uuid(), 'x')),
    ('entry of another project', format('select public.mcp_update_summary_entry(%L, %L, %L, now(), %L)', v_tok, v_other.id, v_new.id, 'x'))
  ) AS x(name, q) LOOP
    ok := false;
    BEGIN
      EXECUTE t.q;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
      ok := (st = 'P0002');
    END;
    IF NOT ok THEN RAISE EXCEPTION 'expected P0002 for: % (got %)', t.name, st; END IF;
  END LOOP;

  -- 5. title-only partial update leaves content alone
  v_row := public.mcp_update_summary_entry(v_tok, v_proj.id, v_new.id, v_row.updated_at, 'Title only', NULL);
  IF v_row.title <> 'Title only' OR v_row.content <> 'new v3' THEN RAISE EXCEPTION 'title-only update changed content'; END IF;

  -- 6. projects.summary follows the most recent entry only
  v_read := public.mcp_read_project(v_tok, v_proj.id);
  IF v_read->'project'->>'summary' IS DISTINCT FROM 'new v3' THEN
    RAISE EXCEPTION 'editing the latest entry did not refresh projects.summary (got %)', v_read->'project'->>'summary';
  END IF;
  PERFORM public.mcp_update_summary_entry(v_tok, v_proj.id, v_old.id, v_old.updated_at, NULL, 'old v2');
  v_read := public.mcp_read_project(v_tok, v_proj.id);
  IF v_read->'project'->>'summary' IS DISTINCT FROM 'new v3' THEN
    RAISE EXCEPTION 'editing an older entry changed projects.summary (got %)', v_read->'project'->>'summary';
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
SELECT 'PASS: mcp_update_summary_entry auth, microsecond updated_at round-trip, stale -> 40001, not found -> P0002, partial updates, projects.summary refresh' AS result;
