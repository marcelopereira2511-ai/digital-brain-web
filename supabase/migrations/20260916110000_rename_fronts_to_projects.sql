-- Rename the "Front" concept to "Project" everywhere: table, columns, constraints,
-- indexes, RLS policies, triggers, functions and the public delete RPC. Applied as one
-- transaction so the renamed columns and the function bodies that reference them (which
-- Postgres does not rewrite automatically on a column rename) land atomically together.
BEGIN;

-- 1) Rename tables
ALTER TABLE public.fronts RENAME TO projects;
ALTER TABLE public.front_summary_log RENAME TO project_summary_log;

-- 2) Rename columns
ALTER TABLE public.whatsapp_log RENAME COLUMN front_id TO project_id;
ALTER TABLE public.project_summary_log RENAME COLUMN front_id TO project_id;
ALTER TABLE public.pending_actions RENAME COLUMN front_id TO project_id;
ALTER TABLE public.log_entries RENAME COLUMN front_id TO project_id;

-- 3) Rename constraints
ALTER TABLE public.projects RENAME CONSTRAINT fronts_id_user_unique TO projects_id_user_unique;
ALTER TABLE public.projects RENAME CONSTRAINT fronts_pkey TO projects_pkey;
ALTER TABLE public.projects RENAME CONSTRAINT fronts_project_check TO projects_project_check;
ALTER TABLE public.projects RENAME CONSTRAINT fronts_status_check TO projects_status_check;
ALTER TABLE public.projects RENAME CONSTRAINT fronts_title_check TO projects_title_check;
ALTER TABLE public.projects RENAME CONSTRAINT fronts_user_id_fkey TO projects_user_id_fkey;

ALTER TABLE public.whatsapp_log RENAME CONSTRAINT whatsapp_log_front_owner_fk TO whatsapp_log_project_owner_fk;

ALTER TABLE public.pending_actions RENAME CONSTRAINT pending_actions_front_owner_fk TO pending_actions_project_owner_fk;

ALTER TABLE public.project_summary_log RENAME CONSTRAINT front_summary_log_pkey TO project_summary_log_pkey;
ALTER TABLE public.project_summary_log RENAME CONSTRAINT front_summary_log_front_owner_fk TO project_summary_log_project_owner_fk;
ALTER TABLE public.project_summary_log RENAME CONSTRAINT front_summary_log_title_check TO project_summary_log_title_check;

ALTER TABLE public.log_entries RENAME CONSTRAINT log_entries_front_owner_fk TO log_entries_project_owner_fk;

-- event_type values themselves change (not just a name), so drop/add rather than rename
ALTER TABLE public.log_entries DROP CONSTRAINT log_entries_event_type_check;
ALTER TABLE public.log_entries ADD CONSTRAINT log_entries_event_type_check CHECK (event_type = ANY (ARRAY[
  'project_created','project_status_changed','message_added','summary_added',
  'action_created','action_in_progress','action_paused','action_done','action_reopened'
]));

-- 4) Rename plain (non-constraint-backed) indexes
ALTER INDEX public.fronts_user_status_idx RENAME TO projects_user_status_idx;
ALTER INDEX public.front_summary_log_latest_idx RENAME TO project_summary_log_latest_idx;
ALTER INDEX public.front_summary_log_owner_idx RENAME TO project_summary_log_owner_idx;
ALTER INDEX public.pending_actions_user_front_idx RENAME TO pending_actions_user_project_idx;
ALTER INDEX public.log_entries_front_idx RENAME TO log_entries_project_idx;

-- 5) Rename RLS policies
ALTER POLICY "fronts_delete_archived_owner" ON public.projects RENAME TO "projects_delete_archived_owner";
ALTER POLICY "fronts_insert_owner" ON public.projects RENAME TO "projects_insert_owner";
ALTER POLICY "fronts_select_owner" ON public.projects RENAME TO "projects_select_owner";
ALTER POLICY "fronts_update_owner" ON public.projects RENAME TO "projects_update_owner";

-- 6) Rename triggers
ALTER TRIGGER fronts_guard_deletion ON public.projects RENAME TO projects_guard_deletion;
ALTER TRIGGER fronts_updated_at ON public.projects RENAME TO projects_updated_at;
ALTER TRIGGER summary_lock_front ON public.project_summary_log RENAME TO summary_lock_project;

-- 7) Rename + update function bodies. ALTER FUNCTION RENAME keeps the same object (and its
-- existing REVOKE/GRANT history) so these three need no ACL changes.
ALTER FUNCTION digital_brain_private.guard_front_deletion() RENAME TO guard_project_deletion;
CREATE OR REPLACE FUNCTION digital_brain_private.guard_project_deletion()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $function$
BEGIN
 IF OLD.status<>'archived' THEN
  RAISE EXCEPTION 'Archive this project before deleting it.' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $function$;

ALTER FUNCTION digital_brain_private.lock_summary_front() RENAME TO lock_summary_project;
CREATE OR REPLACE FUNCTION digital_brain_private.lock_summary_project()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE f uuid; u uuid;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
  RAISE EXCEPTION 'Only summary content can be edited.' USING ERRCODE='42501';
 END IF;
 IF TG_OP='DELETE' THEN f:=OLD.project_id; u:=OLD.user_id; ELSE f:=NEW.project_id; u:=NEW.user_id; END IF;
 IF auth.uid() IS NULL OR u IS DISTINCT FROM auth.uid() THEN
  RAISE EXCEPTION 'Summary owner must match the signed-in user.' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public.projects WHERE id=f AND user_id=u FOR NO KEY UPDATE;
 IF NOT FOUND AND TG_OP<>'DELETE' THEN
  RAISE EXCEPTION 'The selected project is unavailable.' USING ERRCODE='23503';
 END IF;
 -- A cascading DELETE has already removed the parent in this transaction.
 -- It needs no cache lock; normal entry deletes still lock the existing parent.
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $function$;

CREATE OR REPLACE FUNCTION digital_brain_private.refresh_summary_cache()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE f uuid; u uuid; latest_content text;
BEGIN
 IF TG_OP='DELETE' THEN f:=OLD.project_id; u:=OLD.user_id; ELSE f:=NEW.project_id; u:=NEW.user_id; END IF;
 IF auth.uid() IS NULL OR u IS DISTINCT FROM auth.uid() THEN
  RAISE EXCEPTION 'Summary owner must match the signed-in user.' USING ERRCODE='42501';
 END IF;
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT FROM public.projects WHERE id=f AND user_id=u) THEN
  RETURN NULL;
 END IF;
 -- BEFORE holds the parent lock. Obtain a fresh snapshot after any lock wait.
 SELECT content INTO latest_content FROM public.project_summary_log
 WHERE project_id=f AND user_id=u ORDER BY created_at DESC,id DESC LIMIT 1;
 UPDATE public.projects SET summary=coalesce(latest_content,'') WHERE id=f AND user_id=u;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION digital_brain_private.on_message_inserted()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE project_status text;
BEGIN
 IF auth.uid() IS NULL OR NEW.user_id IS DISTINCT FROM auth.uid() THEN
  RAISE EXCEPTION 'Message owner must match the signed-in user.' USING ERRCODE='42501';
 END IF;
 SELECT status INTO project_status FROM public.projects
 WHERE id=NEW.project_id AND user_id=NEW.user_id FOR NO KEY UPDATE;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'The selected project is unavailable.' USING ERRCODE='23503';
 END IF;
 IF project_status='archived' THEN
  RAISE EXCEPTION 'Restore this archived project before adding messages.' USING ERRCODE='23514';
 END IF;
 UPDATE public.projects SET status='active'
 WHERE id=NEW.project_id AND user_id=NEW.user_id AND status IN ('paused','closed');
 INSERT INTO public.pending_actions(user_id,project_id,title,description,origin,recorded_by)
 VALUES(NEW.user_id,NEW.project_id,'Review new messages',
 'Review the new messages in this project and decide the next step.','automatic',NEW.recorded_by)
 ON CONFLICT(project_id) WHERE origin='automatic' AND status IN ('pending','in_progress') DO NOTHING;
 RETURN NEW;
END $function$;

-- delete_archived_front -> delete_archived_project: name AND parameter names change, so
-- create the new function, grant it the same way as the old one, then drop the old one.
-- (A brand-new function gets this project's default ACL, which grants EXECUTE to
-- anon/authenticated/service_role automatically -- see the log_entries lesson in the
-- previous migration -- so it needs its own explicit REVOKE/GRANT.)
CREATE FUNCTION public.delete_archived_project(
 p_project_id uuid, p_version timestamptz, p_counts jsonb, p_confirmation text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE f public.projects%ROWTYPE; actual jsonb;
BEGIN
 SELECT * INTO f FROM public.projects WHERE id=p_project_id AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project unavailable.' USING ERRCODE='P0002'; END IF;
 IF f.status<>'archived' OR p_confirmation IS DISTINCT FROM 'DELETE' THEN
  RAISE EXCEPTION 'Archive and confirm this project before deleting.' USING ERRCODE='23514';
 END IF;
 SELECT jsonb_build_object(
  'messages',(SELECT count(*) FROM public.whatsapp_log WHERE project_id=f.id),
  'summaries',(SELECT count(*) FROM public.project_summary_log WHERE project_id=f.id),
  'actions',(SELECT count(*) FROM public.pending_actions WHERE project_id=f.id),
  'open_actions',(SELECT count(*) FROM public.pending_actions WHERE project_id=f.id AND status IN ('pending','in_progress'))
 ) INTO actual;
 IF f.updated_at IS DISTINCT FROM p_version OR actual IS DISTINCT FROM p_counts THEN
  RAISE EXCEPTION 'Project contents changed. Review a new confirmation.' USING ERRCODE='40001';
 END IF;
 DELETE FROM public.projects WHERE id=f.id AND user_id=auth.uid() AND status='archived';
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.delete_archived_project(uuid,timestamptz,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.delete_archived_project(uuid,timestamptz,jsonb,text) TO authenticated;

DROP FUNCTION public.delete_archived_front(uuid,timestamptz,jsonb,text);

NOTIFY pgrst, 'reload schema';

COMMIT;
