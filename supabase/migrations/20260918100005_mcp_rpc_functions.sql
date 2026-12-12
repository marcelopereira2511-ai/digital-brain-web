-- MCP-facing RPC functions. All SECURITY DEFINER, GRANTed EXECUTE only to
-- `anon` (MCP calls carry no Supabase-issued JWT, so `authenticated` never
-- applies here). Each one's first action is mcp_authorize(p_token), which:
--   1) checks p_token against digital_brain_private.mcp_tokens (own gate,
--      independent of the Next.js layer's check in lib/mcp-auth.ts -- these
--      functions are directly reachable over Supabase's REST API by anyone
--      holding the public anon key, so they cannot rely on that layer);
--   2) impersonates the app's single owner for the rest of this transaction
--      by setting request.jwt.claims, so existing triggers on whatsapp_log/
--      project_summary_log (lock_summary_project, refresh_summary_cache,
--      on_message_inserted -- all of which independently check auth.uid())
--      keep working completely unmodified. They cannot tell this
--      transaction apart from one made by the real signed-in owner through
--      the web app.
-- No signup flow, single pre-existing owner (see AGENTS.md) -- mcp_owner_id
-- is safe to resolve as "the only row in auth.users".

CREATE OR REPLACE FUNCTION digital_brain_private.mcp_owner_id()
 RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT id FROM auth.users LIMIT 1;
$$;
REVOKE ALL ON FUNCTION digital_brain_private.mcp_owner_id() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION digital_brain_private.mcp_authorize(p_token text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid;
BEGIN
 IF p_token IS NULL OR NOT EXISTS (
   SELECT 1 FROM digital_brain_private.mcp_tokens
   WHERE token = p_token AND revoked_at IS NULL
 ) THEN
   RAISE EXCEPTION 'Invalid or revoked MCP token.' USING ERRCODE = '28000';
 END IF;

 v_owner_id := digital_brain_private.mcp_owner_id();

 PERFORM set_config(
   'request.jwt.claims',
   jsonb_build_object('sub', v_owner_id, 'role', 'authenticated', 'aal', 'aal2')::text,
   true
 );

 RETURN v_owner_id;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.mcp_authorize(text) FROM PUBLIC, anon, authenticated;

-- Reads ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mcp_list_projects(p_token text, p_status text DEFAULT NULL)
 RETURNS SETOF public.projects LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);
 RETURN QUERY SELECT * FROM public.projects p
   WHERE p.user_id = v_owner_id
     AND (p_status IS NULL OR p.status = p_status)
   ORDER BY p.updated_at DESC;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_list_projects(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_list_projects(text, text) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_read_project(p_token text, p_project_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_project public.projects%ROWTYPE;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 SELECT * INTO v_project FROM public.projects WHERE id = p_project_id AND user_id = v_owner_id;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
 END IF;

 RETURN jsonb_build_object(
   'project', to_jsonb(v_project),
   'summary_log', COALESCE((
     SELECT jsonb_agg(to_jsonb(s) ORDER BY s.created_at DESC)
     FROM public.project_summary_log s WHERE s.project_id = p_project_id
   ), '[]'::jsonb),
   'messages', COALESCE((
     SELECT jsonb_agg(to_jsonb(m) ORDER BY m.sent_at DESC)
     FROM public.whatsapp_log m WHERE m.project_id = p_project_id
   ), '[]'::jsonb),
   'pending_actions', COALESCE((
     SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC)
     FROM public.pending_actions a WHERE a.project_id = p_project_id
   ), '[]'::jsonb)
 );
END $function$;
REVOKE ALL ON FUNCTION public.mcp_read_project(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_read_project(text, uuid) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_list_pending_actions(p_token text, p_project_id uuid DEFAULT NULL, p_status text DEFAULT NULL)
 RETURNS SETOF public.pending_actions LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);
 RETURN QUERY SELECT * FROM public.pending_actions a
   WHERE a.user_id = v_owner_id
     AND (p_project_id IS NULL OR a.project_id = p_project_id)
     AND (p_status IS NULL OR a.status = p_status)
   ORDER BY a.created_at DESC;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_list_pending_actions(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_list_pending_actions(text, uuid, text) TO anon;

-- Writes ----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mcp_create_project(p_token text, p_title text, p_description text DEFAULT NULL, p_status text DEFAULT 'active')
 RETURNS public.projects LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_row public.projects%ROWTYPE;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 IF p_status NOT IN ('active','paused','closed') THEN
   RAISE EXCEPTION 'A project can only be created as active, paused or closed.' USING ERRCODE = '23514';
 END IF;

 INSERT INTO public.projects (user_id, title, project, status, recorded_by)
 VALUES (v_owner_id, p_title, p_description, p_status, 'mcp')
 RETURNING * INTO v_row;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_create_project(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_create_project(text, text, text, text) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_add_summary_entry(p_token text, p_project_id uuid, p_title text, p_content text, p_confidence text)
 RETURNS public.project_summary_log LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_row public.project_summary_log%ROWTYPE;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = p_project_id AND user_id = v_owner_id) THEN
   RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
 END IF;

 INSERT INTO public.project_summary_log (user_id, project_id, title, content, confidence, recorded_by)
 VALUES (v_owner_id, p_project_id, p_title, p_content, p_confidence, 'mcp')
 RETURNING * INTO v_row;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_add_summary_entry(text, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_add_summary_entry(text, uuid, text, text, text) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_add_message(p_token text, p_project_id uuid, p_sender text, p_message text, p_sent_at timestamptz, p_title text, p_confidence text)
 RETURNS public.whatsapp_log LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_row public.whatsapp_log%ROWTYPE;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = p_project_id AND user_id = v_owner_id) THEN
   RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
 END IF;

 INSERT INTO public.whatsapp_log (user_id, project_id, sender, message, sent_at, title, confidence, recorded_by)
 VALUES (v_owner_id, p_project_id, p_sender, p_message, p_sent_at, p_title, p_confidence, 'mcp')
 RETURNING * INTO v_row;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_add_message(text, uuid, text, text, timestamptz, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_add_message(text, uuid, text, text, timestamptz, text, text) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_create_pending_action(p_token text, p_project_id uuid, p_title text, p_description text DEFAULT NULL, p_due_date timestamptz DEFAULT NULL, p_confidence text DEFAULT 'EXTRACTED')
 RETURNS public.pending_actions LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_row public.pending_actions%ROWTYPE;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = p_project_id AND user_id = v_owner_id) THEN
   RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
 END IF;

 INSERT INTO public.pending_actions (user_id, project_id, title, description, due_date, confidence, origin, recorded_by)
 VALUES (v_owner_id, p_project_id, p_title, p_description, p_due_date, p_confidence, 'manual', 'mcp')
 RETURNING * INTO v_row;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_create_pending_action(text, uuid, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_create_pending_action(text, uuid, text, text, timestamptz, text) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_update_pending_action_status(p_token text, p_action_id uuid, p_status text)
 RETURNS public.pending_actions LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_owner_id uuid; v_row public.pending_actions%ROWTYPE;
BEGIN
 v_owner_id := digital_brain_private.mcp_authorize(p_token);

 UPDATE public.pending_actions
   SET status = p_status, last_modified_by = 'mcp'
   WHERE id = p_action_id AND user_id = v_owner_id
   RETURNING * INTO v_row;

 IF NOT FOUND THEN
   RAISE EXCEPTION 'Pending action not found.' USING ERRCODE = 'P0002';
 END IF;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_update_pending_action_status(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_update_pending_action_status(text, uuid, text) TO anon;

NOTIFY pgrst, 'reload schema';
