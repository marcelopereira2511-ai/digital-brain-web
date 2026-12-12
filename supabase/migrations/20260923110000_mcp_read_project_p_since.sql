-- Adds an optional p_since to mcp_read_project so a client can ask for only
-- what changed since a previous read instead of re-fetching everything.
-- p_since NULL keeps the exact previous behaviour. With p_since given:
--   - project is returned only if its updated_at is newer than p_since (else
--     null) -- note a summary entry write also bumps it, via the cached-
--     summary refresh trigger (refresh_summary_cache), not just a direct edit.
--   - summary_log and whatsapp_log rows are matched by created_at OR
--     updated_at, since both are editable and an edit alone must not be
--     invisible to an incremental read.
--   - pending_actions rows are matched by updated_at.
-- messages_total, summary_log_total and limits are unchanged by p_since: they
-- stay the real full-table counts/limits, not counts of what p_since matched,
-- exactly as before 20260919100006.
-- as_of (the server's own clock_timestamp() at the start of the call) is
-- always returned; the client should use it, not its own clock, as the next
-- call's p_since, to avoid clock/timezone drift. Capturing it before the
-- reads run means a write racing this call is included now AND again next
-- time (redundant, never lost) rather than missed by both.
-- Deletions are still invisible to an incremental read; see
-- docs/mcp-known-limitations.md.
--
-- The added parameter changes the function's identity (text, uuid) ->
-- (text, uuid, timestamptz), so the old overload must be dropped first or
-- both would exist and a 2-arg call would become ambiguous.
DROP FUNCTION public.mcp_read_project(text, uuid);

CREATE FUNCTION public.mcp_read_project(p_token text, p_project_id uuid, p_since timestamptz DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
 v_owner_id uuid;
 v_project public.projects%ROWTYPE;
 v_message_limit CONSTANT integer := 150;
 v_summary_limit CONSTANT integer := 40;
 v_as_of CONSTANT timestamptz := clock_timestamp();
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 SELECT * INTO v_project FROM public.projects WHERE id = p_project_id AND user_id = v_owner_id;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
 END IF;

 RETURN jsonb_build_object(
   'as_of', v_as_of,
   'project', CASE WHEN p_since IS NULL OR v_project.updated_at > p_since THEN to_jsonb(v_project) END,
   'limits', jsonb_build_object('messages', v_message_limit, 'summary_log', v_summary_limit),
   'summary_log_total', (SELECT count(*) FROM public.project_summary_log WHERE project_id = p_project_id),
   'summary_log', COALESCE((
     SELECT jsonb_agg(to_jsonb(s) ORDER BY s.created_at DESC, s.id DESC)
     FROM (
       SELECT * FROM public.project_summary_log WHERE project_id = p_project_id
         AND (p_since IS NULL OR created_at > p_since OR updated_at > p_since)
       ORDER BY created_at DESC, id DESC LIMIT v_summary_limit
     ) s
   ), '[]'::jsonb),
   'messages_total', (SELECT count(*) FROM public.whatsapp_log WHERE project_id = p_project_id),
   'messages', COALESCE((
     SELECT jsonb_agg(to_jsonb(m) ORDER BY m.sent_at DESC, m.id DESC)
     FROM (
       SELECT * FROM public.whatsapp_log WHERE project_id = p_project_id
         AND (p_since IS NULL OR created_at > p_since OR updated_at > p_since)
       ORDER BY sent_at DESC, id DESC LIMIT v_message_limit
     ) m
   ), '[]'::jsonb),
   'pending_actions', COALESCE((
     SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC)
     FROM public.pending_actions a WHERE a.project_id = p_project_id
       AND (p_since IS NULL OR a.updated_at > p_since)
   ), '[]'::jsonb)
 );
END $function$;
REVOKE ALL ON FUNCTION public.mcp_read_project(text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_read_project(text, uuid, timestamptz) TO anon;

NOTIFY pgrst, 'reload schema';
