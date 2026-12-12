-- mcp_update_summary_entry: edits an existing project_summary_log entry's
-- title and/or content via MCP. Never touches confidence, created_at or
-- project_id. Mandatory optimistic concurrency via p_expected_updated_at
-- (same column/trigger the web app's changeEntry already uses, see
-- history-actions.ts and 20260923100000_project_summary_log_updated_at.sql).
-- A plain UPDATE on the most recent entry already refreshes projects.summary
-- via the existing summary_refresh_cache trigger (AFTER INSERT OR UPDATE OR
-- DELETE) -- no extra logic needed here for that. Editing an older (not the
-- most recent) entry leaves projects.summary untouched, since that trigger's
-- function always recomputes from ORDER BY created_at DESC, id DESC LIMIT 1.
-- Two distinct failure modes, deliberately different SQLSTATEs:
--   P0002  -- the entry truly doesn't exist (or isn't this project's/owner's)
--   40001  -- it exists, but updated_at no longer matches: someone/something
--             else edited it first. Mapped in mcp-errors.ts to a message that
--             tells the caller to read_project again and retry.
-- Same SECURITY DEFINER + mcp_authorize + GRANT-to-anon-only pattern as the
-- other RPCs (20260918100005_mcp_rpc_functions.sql). No table CHECK added:
-- decided to validate non-blank title/content and "at least one of the two"
-- in Zod only (route.ts), not here -- project_summary_log keeps today's
-- constraints (title non-blank, content unconstrained) for every write path.

CREATE OR REPLACE FUNCTION public.mcp_update_summary_entry(
  p_token text, p_project_id uuid, p_entry_id uuid, p_expected_updated_at timestamptz,
  p_title text DEFAULT NULL, p_content text DEFAULT NULL
) RETURNS public.project_summary_log LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_row public.project_summary_log%ROWTYPE;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 IF NOT EXISTS (
   SELECT 1 FROM public.project_summary_log
   WHERE id = p_entry_id AND project_id = p_project_id AND user_id = v_owner_id
 ) THEN
   RAISE EXCEPTION 'Summary entry not found.' USING ERRCODE = 'P0002';
 END IF;

 UPDATE public.project_summary_log SET
   title = COALESCE(p_title, title),
   content = COALESCE(p_content, content),
   last_modified_by = 'mcp'
   WHERE id = p_entry_id AND project_id = p_project_id AND user_id = v_owner_id AND updated_at = p_expected_updated_at
   RETURNING * INTO v_row;

 IF NOT FOUND THEN
   RAISE EXCEPTION 'This entry was edited since you last read it. Call read_project again and retry with the current updated_at.' USING ERRCODE = '40001';
 END IF;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_update_summary_entry(text, uuid, uuid, timestamptz, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_update_summary_entry(text, uuid, uuid, timestamptz, text, text) TO anon;

NOTIFY pgrst, 'reload schema';
