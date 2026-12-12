-- mcp_read_project returned every message, summary entry and action of a project.
-- A project with thousands of messages produced a payload of megabytes that goes
-- straight into the model context. Messages and summary entries are now capped
-- at the most recent N; pending actions stay unbounded (a project has at most
-- one open action, and the list is what the model needs to reason about them).
--
-- A silently truncated list would make the model assume it has seen everything,
-- so the result also reports the real totals and the limits applied
-- (messages_total, summary_log_total, limits). Same signature, so existing
-- grants and callers are untouched.
--
-- Ties are broken by id so "the most recent N" is deterministic.
CREATE OR REPLACE FUNCTION public.mcp_read_project(p_token text, p_project_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
 v_owner_id uuid;
 v_project public.projects%ROWTYPE;
 v_message_limit CONSTANT integer := 150;
 v_summary_limit CONSTANT integer := 40;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 SELECT * INTO v_project FROM public.projects WHERE id = p_project_id AND user_id = v_owner_id;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
 END IF;

 RETURN jsonb_build_object(
   'project', to_jsonb(v_project),
   'limits', jsonb_build_object('messages', v_message_limit, 'summary_log', v_summary_limit),
   'summary_log_total', (SELECT count(*) FROM public.project_summary_log WHERE project_id = p_project_id),
   'summary_log', COALESCE((
     SELECT jsonb_agg(to_jsonb(s) ORDER BY s.created_at DESC, s.id DESC)
     FROM (
       SELECT * FROM public.project_summary_log WHERE project_id = p_project_id
       ORDER BY created_at DESC, id DESC LIMIT v_summary_limit
     ) s
   ), '[]'::jsonb),
   'messages_total', (SELECT count(*) FROM public.whatsapp_log WHERE project_id = p_project_id),
   'messages', COALESCE((
     SELECT jsonb_agg(to_jsonb(m) ORDER BY m.sent_at DESC, m.id DESC)
     FROM (
       SELECT * FROM public.whatsapp_log WHERE project_id = p_project_id
       ORDER BY sent_at DESC, id DESC LIMIT v_message_limit
     ) m
   ), '[]'::jsonb),
   'pending_actions', COALESCE((
     SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC)
     FROM public.pending_actions a WHERE a.project_id = p_project_id
   ), '[]'::jsonb)
 );
END $function$;
REVOKE ALL ON FUNCTION public.mcp_read_project(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_read_project(text, uuid) TO anon;

NOTIFY pgrst, 'reload schema';
