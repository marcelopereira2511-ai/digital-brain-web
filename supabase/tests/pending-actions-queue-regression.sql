-- Regression check for the queued-fila feature (Section 3, rules a-e), run as
-- anon through the real MCP RPCs (mirrors mcp-rpc-regression.sql's harness).
--   a) create_pending_action queues instead of erroring when one is already
--      open; promotion on finish/pause is FIFO among queued actions.
--   b) reopening a done action while another is open queues it instead,
--      jump_queue=true, ahead of everyone already queued, without displacing
--      the open action.
--   c/d) done and paused both release the open slot and promote the queue
--      front. The Daily Log entry for that (and for entering 'queued' itself)
--      is trigger-driven, not RPC-driven, so it is covered in
--      daily-log-triggers-regression.sql, which can read log_entries (anon
--      cannot).
--   e) resuming a paused action behaves like a reopen when something is open
--      (jumps the queue); when nothing is open it goes straight to
--      pending/in_progress, replacing the previous 23505 error.
-- Also: two reopens/resumes queued at once are promoted oldest-jump-first,
-- an automatic promotion is visible to a p_since incremental read (Section 2
-- x Section 3), and 'queued' is never a status a caller may request directly.
BEGIN;

SELECT digital_brain_private.add_mcp_token(repeat('12', 32), 'queue regression');

SET LOCAL ROLE anon;

DO $$
DECLARE
  v_tok text := repeat('12', 32);
  v_project public.projects%ROWTYPE;
  x1 public.pending_actions%ROWTYPE;
  x2 public.pending_actions%ROWTYPE;
  x3 public.pending_actions%ROWTYPE;
  v_row public.pending_actions%ROWTYPE;
  n int;
  ok boolean;
  st text;
  v_since timestamptz;
  v_read jsonb;
BEGIN
  v_project := public.mcp_create_project(v_tok, 'Queue regression project');

  -- (a) first action opens directly; a second/third while one is open queue, FIFO
  x1 := public.mcp_create_pending_action(v_tok, v_project.id, 'X1');
  IF x1.status <> 'pending' THEN RAISE EXCEPTION 'first action must open directly, got %', x1.status; END IF;

  x2 := public.mcp_create_pending_action(v_tok, v_project.id, 'X2');
  IF x2.status <> 'queued' OR x2.jump_queue THEN
    RAISE EXCEPTION 'second action while one is open must queue without jumping (status=%, jump_queue=%)', x2.status, x2.jump_queue;
  END IF;

  PERFORM pg_sleep(0.02);
  x3 := public.mcp_create_pending_action(v_tok, v_project.id, 'X3');

  SELECT count(*) INTO n FROM public.mcp_list_pending_actions(v_tok, v_project.id, 'queued');
  IF n <> 2 THEN RAISE EXCEPTION 'expected 2 queued actions (X2, X3), got %', n; END IF;

  -- finishing X1 promotes the oldest queued action (X2), not X3
  PERFORM public.mcp_update_pending_action_status(v_tok, x1.id, 'done');
  SELECT * INTO v_row FROM public.mcp_list_pending_actions(v_tok, v_project.id) a WHERE a.id = x2.id;
  IF v_row.status <> 'pending' THEN RAISE EXCEPTION 'finishing the open action must promote the oldest queued one (X2), got %', v_row.status; END IF;
  SELECT * INTO v_row FROM public.mcp_list_pending_actions(v_tok, v_project.id) a WHERE a.id = x3.id;
  IF v_row.status <> 'queued' THEN RAISE EXCEPTION 'X3 must still be queued, got %', v_row.status; END IF;

  -- (b) reopening X1 (done) while X2 is open must queue it, jumping ahead of
  -- X3, without displacing X2
  v_row := public.mcp_update_pending_action_status(v_tok, x1.id, 'pending');
  IF v_row.status <> 'queued' OR NOT v_row.jump_queue THEN
    RAISE EXCEPTION 'reopening into a conflict must queue with jump_queue, got status=%, jump_queue=%', v_row.status, v_row.jump_queue;
  END IF;
  SELECT * INTO v_row FROM public.mcp_list_pending_actions(v_tok, v_project.id) a WHERE a.id = x2.id;
  IF v_row.status <> 'pending' THEN RAISE EXCEPTION 'the reopen must not displace the open action (X2)'; END IF;

  -- X2 finishing must promote X1 (jump_queue) ahead of X3, even though X3 has
  -- been queued for longer
  PERFORM public.mcp_update_pending_action_status(v_tok, x2.id, 'done');
  SELECT * INTO v_row FROM public.mcp_list_pending_actions(v_tok, v_project.id) a WHERE a.id = x1.id;
  IF v_row.status <> 'pending' THEN RAISE EXCEPTION 'the jump_queue action (X1) must be promoted ahead of an older queued one, got %', v_row.status; END IF;
  IF v_row.jump_queue THEN RAISE EXCEPTION 'jump_queue must be reset once an action is promoted'; END IF;
  SELECT * INTO v_row FROM public.mcp_list_pending_actions(v_tok, v_project.id) a WHERE a.id = x3.id;
  IF v_row.status <> 'queued' THEN RAISE EXCEPTION 'X3 must still be queued behind the reopened action'; END IF;

  -- (d) pausing the open action also promotes the queue front
  PERFORM public.mcp_update_pending_action_status(v_tok, x1.id, 'paused');
  SELECT * INTO v_row FROM public.mcp_list_pending_actions(v_tok, v_project.id) a WHERE a.id = x3.id;
  IF v_row.status <> 'pending' THEN RAISE EXCEPTION 'pausing the open action must also promote the queue front, got %', v_row.status; END IF;

  -- two reopens/resumes queued at once: whichever was reopened/resumed first wins
  v_row := public.mcp_update_pending_action_status(v_tok, x1.id, 'pending'); -- resume X1 (paused) while X3 is open
  IF v_row.status <> 'queued' OR NOT v_row.jump_queue THEN
    RAISE EXCEPTION 'resuming a paused action into a conflict must queue with jump_queue, got status=%, jump_queue=%', v_row.status, v_row.jump_queue;
  END IF;
  PERFORM pg_sleep(0.02);
  v_row := public.mcp_update_pending_action_status(v_tok, x2.id, 'pending'); -- reopen X2 (done) while X3 is open, after X1
  IF v_row.status <> 'queued' OR NOT v_row.jump_queue THEN
    RAISE EXCEPTION 'a second jump_queue entry must also queue, got status=%, jump_queue=%', v_row.status, v_row.jump_queue;
  END IF;

  PERFORM public.mcp_update_pending_action_status(v_tok, x3.id, 'done');
  SELECT * INTO v_row FROM public.mcp_list_pending_actions(v_tok, v_project.id) a WHERE a.id = x1.id;
  IF v_row.status <> 'pending' THEN RAISE EXCEPTION 'the earlier of two jump_queue entries (X1) must be promoted first, got %', v_row.status; END IF;
  SELECT * INTO v_row FROM public.mcp_list_pending_actions(v_tok, v_project.id) a WHERE a.id = x2.id;
  IF v_row.status <> 'queued' THEN RAISE EXCEPTION 'X2 must still be queued behind X1'; END IF;

  -- (e) resume direct when nothing is open
  PERFORM public.mcp_update_pending_action_status(v_tok, x1.id, 'done');
  SELECT * INTO v_row FROM public.mcp_list_pending_actions(v_tok, v_project.id) a WHERE a.id = x2.id;
  IF v_row.status <> 'pending' THEN RAISE EXCEPTION 'X2 must be promoted once X1 finishes, got %', v_row.status; END IF;

  PERFORM public.mcp_update_pending_action_status(v_tok, x2.id, 'paused');
  SELECT count(*) INTO n FROM public.mcp_list_pending_actions(v_tok, v_project.id, 'pending');
  IF n <> 0 THEN RAISE EXCEPTION 'expected nothing open after pausing X2 with an empty queue, got %', n; END IF;

  v_row := public.mcp_update_pending_action_status(v_tok, x2.id, 'pending');
  IF v_row.status <> 'pending' OR v_row.jump_queue THEN
    RAISE EXCEPTION 'resuming when nothing is open must go straight to pending, got status=%, jump_queue=%', v_row.status, v_row.jump_queue;
  END IF;

  -- an automatic promotion must be visible to a p_since incremental read
  -- (Section 2 x Section 3): promote_queued_action()'s UPDATE is an ordinary
  -- UPDATE, so the existing pending_actions_updated_at trigger bumps
  -- updated_at for it exactly as for any other status change -- no
  -- special-casing needed in mcp_read_project's p_since filter.
  v_project := public.mcp_create_project(v_tok, 'Queue regression p_since project');
  x1 := public.mcp_create_pending_action(v_tok, v_project.id, 'Y1');
  x2 := public.mcp_create_pending_action(v_tok, v_project.id, 'Y2');
  v_read := public.mcp_read_project(v_tok, v_project.id);
  v_since := (v_read ->> 'as_of')::timestamptz;

  PERFORM pg_sleep(0.02);
  PERFORM public.mcp_update_pending_action_status(v_tok, x1.id, 'done'); -- promotes Y2

  v_read := public.mcp_read_project(v_tok, v_project.id, v_since);
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_read -> 'pending_actions') a
    WHERE (a ->> 'id')::uuid = x2.id AND a ->> 'status' = 'pending'
  ) THEN
    RAISE EXCEPTION 'an incremental read (p_since) must pick up an automatic queue promotion, got %', v_read -> 'pending_actions';
  END IF;

  -- 'queued' is never a status a caller may request directly
  ok := false;
  BEGIN
    PERFORM public.mcp_update_pending_action_status(v_tok, x2.id, 'queued');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
    ok := (st = '22023');
  END;
  IF NOT ok THEN RAISE EXCEPTION 'queued must never be accepted as a directly requested status'; END IF;
END $$;

RESET ROLE;
ROLLBACK;
SELECT 'PASS: create_pending_action queues (FIFO) instead of erroring; reopen/resume jump the queue without displacing the open action; two jumped entries resolve oldest-first; pause also promotes; resume goes direct when nothing is open; an automatic promotion is visible to a p_since incremental read; queued is never a directly requestable status' AS result;
