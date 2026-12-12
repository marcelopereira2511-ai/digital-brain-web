-- Lets the MCP server create pending actions while keeping the invariant
-- "at most one open action (pending or in_progress) per project" enforced by
-- the database for every origin, not just the automatic one.
--
-- 1) origin_check accepted only 'automatic', so mcp_create_pending_action (which
--    inserted 'manual') could never succeed. It now also accepts 'mcp'.
-- 2) pending_actions_one_open_automatic_idx only covered origin = 'automatic',
--    so an 'mcp' row could sit next to an open automatic one. Postgres cannot
--    change an index predicate in place: DROP + CREATE, in this one transaction,
--    so no writer can slip in between (DROP takes an exclusive table lock held
--    until COMMIT). The new index has the same effect on existing data, which is
--    all 'automatic'. The message trigger's ON CONFLICT (project_id) WHERE
--    origin = 'automatic' AND status IN (...) still infers this index, since its
--    predicate implies the new one; it is unchanged. It now also skips creating
--    "Review new messages" while an mcp action is open, and reopening an
--    automatic action conflicts (23505) with an open mcp one.
-- 3) due_date is a date column, but the RPC took a timestamptz and cast it in the
--    session time zone, which could store the previous day for an offset such as
--    +01:00. The parameter is now a date, taken as given.
ALTER TABLE public.pending_actions DROP CONSTRAINT pending_actions_origin_check;
ALTER TABLE public.pending_actions
  ADD CONSTRAINT pending_actions_origin_check CHECK (origin IN ('automatic', 'mcp'));

DROP INDEX public.pending_actions_one_open_automatic_idx;
CREATE UNIQUE INDEX pending_actions_one_open_idx
  ON public.pending_actions (project_id)
  WHERE status IN ('pending', 'in_progress');

DROP FUNCTION public.mcp_create_pending_action(text, uuid, text, text, timestamptz, text);

CREATE FUNCTION public.mcp_create_pending_action(p_token text, p_project_id uuid, p_title text, p_description text DEFAULT NULL, p_due_date date DEFAULT NULL, p_confidence text DEFAULT 'EXTRACTED')
 RETURNS public.pending_actions LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_row public.pending_actions%ROWTYPE;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = p_project_id AND user_id = v_owner_id) THEN
   RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
 END IF;

 -- The unique index is the guard (and is race-free); this only turns its
 -- violation into a message the caller can act on. P0002 is already "not found".
 BEGIN
   INSERT INTO public.pending_actions (user_id, project_id, title, description, due_date, confidence, origin, recorded_by)
   VALUES (v_owner_id, p_project_id, p_title, p_description, p_due_date, p_confidence, 'mcp', 'mcp')
   RETURNING * INTO v_row;
 EXCEPTION WHEN unique_violation THEN
   RAISE EXCEPTION 'This project already has an open action (pending or in progress). Finish it before creating another.' USING ERRCODE = '23505';
 END;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_create_pending_action(text, uuid, text, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_create_pending_action(text, uuid, text, text, date, text) TO anon;

NOTIFY pgrst, 'reload schema';
