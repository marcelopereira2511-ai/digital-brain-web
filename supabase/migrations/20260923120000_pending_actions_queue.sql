-- Queued fila for pending_actions: at most one OPEN (pending/in_progress)
-- action per project already holds via pending_actions_one_open_idx; this
-- adds a queue behind it instead of erroring when a second action needs to
-- open.
--
-- a) mcp_create_pending_action: if the project already has an open action,
--    the new one is inserted as 'queued' instead of erroring. Promotion (the
--    new trigger below) is FIFO among queued rows with the same jump_queue
--    value, ordered by updated_at -- no new queued_at column: updated_at is
--    already trigger-maintained (touch_updated_at) and, since pending_actions
--    has no edit-in-place feature (only status changes), it already means
--    exactly "when did this row last enter its current status", including
--    'queued'.
-- b/e) mcp_update_pending_action_status: a caller-requested 'pending' on a
--    done or paused action is a reopen/resume. If another action is already
--    open for the project, it is NOT displaced -- the requested action
--    becomes 'queued' with jump_queue=true instead, which promotion always
--    prefers over a normal (jump_queue=false) queued row, regardless of how
--    long that one has waited. Two jump_queue rows tie-break by updated_at,
--    i.e. whichever was reopened/resumed first. If nothing is open, the
--    request is granted directly, exactly as asked -- this replaces the
--    previous 23505 error. 'queued' itself is never an accepted p_status: it
--    is reachable only through this redirect, never requested outright (the
--    Next.js tool schema already excludes it; this is defense in depth for
--    the RPCs' direct-anon-key reachability, see docs/mcp-known-limitations.md).
-- c/d) promotion (done or paused releasing the open slot) is a normal status
--    UPDATE, so it is automatically covered by pending_actions_project_write_lock
--    (the pg_advisory_xact_lock trigger already on this table) and by
--    log_action_status_changed below -- which needed a 'queued' branch or it
--    would try to log a NULL event_type (log_entries.event_type is NOT NULL)
--    the moment anything is redirected into 'queued'. The promotion itself
--    (queued -> pending) reuses the existing 'action_reopened' label rather
--    than adding a new event type, so it is not distinguished from a manual
--    reopen in the Daily Log -- matches how project_status_changed doesn't
--    distinguish a manual pause from automatic reactivation either.
--
-- The decision ("is one already open?") must be made after taking this
-- project's advisory lock, not before: EXISTS-then-INSERT/UPDATE without the
-- lock first would let two concurrent calls both decide 'pending' and the
-- second would still hit 23505 at the row level. The lock is reentrant, so
-- taking it explicitly here and then again in the INSERT/UPDATE's own BEFORE
-- trigger is a safe no-op re-acquisition (same pattern already documented in
-- 20260917090000_project_write_serialization.sql).
--
-- UI: the web Actions page is out of scope for this migration. It has no
-- code path to 'queued' at all (nor, pre-existing, to 'paused') -- see
-- docs/mcp-known-limitations.md.
ALTER TABLE public.pending_actions DROP CONSTRAINT pending_actions_status_check;
ALTER TABLE public.pending_actions ADD CONSTRAINT pending_actions_status_check
  CHECK (status = ANY (ARRAY['pending','in_progress','paused','done','queued']));
-- No GRANT UPDATE(jump_queue) for authenticated, unlike status/last_modified_by:
-- it is set only by the RPCs above and by promote_queued_action() below, both
-- SECURITY DEFINER (grants don't apply to them); the web app never needs to
-- set it directly.
ALTER TABLE public.pending_actions ADD COLUMN jump_queue boolean NOT NULL DEFAULT false;

-- log_entries.event_type has its own whitelist CHECK, separate from the CASE
-- in log_action_status_changed() below -- both need the new value.
ALTER TABLE public.log_entries DROP CONSTRAINT log_entries_event_type_check;
ALTER TABLE public.log_entries ADD CONSTRAINT log_entries_event_type_check
  CHECK (event_type = ANY (ARRAY['project_created','project_status_changed','message_added','summary_added','action_created','action_in_progress','action_paused','action_done','action_reopened','action_queued']));

CREATE OR REPLACE FUNCTION digital_brain_private.log_action_status_changed()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE evt text;
BEGIN
 evt := CASE NEW.status
   WHEN 'in_progress' THEN 'action_in_progress'
   WHEN 'paused' THEN 'action_paused'
   WHEN 'done' THEN 'action_done'
   WHEN 'pending' THEN 'action_reopened'
   WHEN 'queued' THEN 'action_queued'
 END;
 INSERT INTO public.log_entries(event_type,source_id,project_id,title,icon,happened_at,user_id)
 VALUES (evt,NEW.id,NEW.project_id,NEW.title,evt,NEW.updated_at,NEW.user_id);
 RETURN NULL;
END $function$;

CREATE FUNCTION digital_brain_private.promote_queued_action()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_next uuid;
BEGIN
 SELECT id INTO v_next FROM public.pending_actions
  WHERE project_id = NEW.project_id AND status = 'queued'
  ORDER BY jump_queue DESC, updated_at ASC
  LIMIT 1;
 IF FOUND THEN
   UPDATE public.pending_actions SET status = 'pending', jump_queue = false WHERE id = v_next;
 END IF;
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.promote_queued_action() FROM PUBLIC,anon,authenticated;

CREATE TRIGGER pending_actions_promote_queued AFTER UPDATE OF status ON public.pending_actions
 FOR EACH ROW WHEN (OLD.status IN ('pending','in_progress') AND NEW.status IN ('done','paused'))
 EXECUTE FUNCTION digital_brain_private.promote_queued_action();

CREATE OR REPLACE FUNCTION public.mcp_create_pending_action(p_token text, p_project_id uuid, p_title text, p_description text DEFAULT NULL, p_due_date date DEFAULT NULL, p_confidence text DEFAULT 'EXTRACTED')
 RETURNS public.pending_actions LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_row public.pending_actions%ROWTYPE; v_status text;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = p_project_id AND user_id = v_owner_id) THEN
   RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
 END IF;

 PERFORM pg_advisory_xact_lock(hashtextextended(p_project_id::text, 0));

 v_status := CASE WHEN EXISTS (
   SELECT 1 FROM public.pending_actions WHERE project_id = p_project_id AND status IN ('pending','in_progress')
 ) THEN 'queued' ELSE 'pending' END;

 INSERT INTO public.pending_actions (user_id, project_id, title, description, due_date, confidence, origin, recorded_by, status)
 VALUES (v_owner_id, p_project_id, p_title, p_description, p_due_date, p_confidence, 'mcp', 'mcp', v_status)
 RETURNING * INTO v_row;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_create_pending_action(text, uuid, text, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_create_pending_action(text, uuid, text, text, date, text) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_update_pending_action_status(p_token text, p_action_id uuid, p_status text)
 RETURNS public.pending_actions LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_row public.pending_actions%ROWTYPE; v_project_id uuid; v_target text;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 IF p_status = 'queued' THEN
   RAISE EXCEPTION 'queued is a derived status, not a valid target; request pending instead.' USING ERRCODE = '22023';
 END IF;

 SELECT project_id INTO v_project_id FROM public.pending_actions WHERE id = p_action_id AND user_id = v_owner_id;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Pending action not found.' USING ERRCODE = 'P0002';
 END IF;

 PERFORM pg_advisory_xact_lock(hashtextextended(v_project_id::text, 0));

 v_target := p_status;
 IF p_status = 'pending' AND EXISTS (
   SELECT 1 FROM public.pending_actions
   WHERE project_id = v_project_id AND status IN ('pending','in_progress') AND id <> p_action_id
 ) THEN
   v_target := 'queued';
 END IF;

 UPDATE public.pending_actions
   SET status = v_target, jump_queue = (v_target = 'queued'), last_modified_by = 'mcp'
   WHERE id = p_action_id AND user_id = v_owner_id
   RETURNING * INTO v_row;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_update_pending_action_status(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_update_pending_action_status(text, uuid, text) TO anon;

NOTIFY pgrst, 'reload schema';
