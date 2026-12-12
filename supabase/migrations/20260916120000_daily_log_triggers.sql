-- Daily Log, step 2: SECURITY DEFINER triggers that feed public.log_entries from the 4
-- source tables. log_entries grants authenticated no INSERT (see step 1), same pattern as
-- pending_actions, so every function here needs SECURITY DEFINER to write it. None of them
-- re-check ownership: the source row's user_id is already guaranteed to be the signed-in
-- owner by that table's own RLS/trigger before this AFTER trigger ever runs.

CREATE FUNCTION digital_brain_private.log_project_created()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 INSERT INTO public.log_entries(event_type,source_id,project_id,title,icon,happened_at,recorded_by,user_id)
 VALUES ('project_created',NEW.id,NEW.id,NEW.title,'project-created',NEW.created_at,NEW.recorded_by,NEW.user_id);
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.log_project_created() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER log_project_created AFTER INSERT ON public.projects
 FOR EACH ROW EXECUTE FUNCTION digital_brain_private.log_project_created();

-- icon carries the destination status (status-active/paused/closed/archived): event_type
-- alone doesn't distinguish which status was entered, and the frontend needs a distinct
-- glyph per destination. recorded_by is intentionally omitted (defaults to 'web'):
-- projects.recorded_by is the creation-time label, not who triggered this later transition.
CREATE FUNCTION digital_brain_private.log_project_status_changed()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 INSERT INTO public.log_entries(event_type,source_id,project_id,title,icon,happened_at,user_id)
 VALUES ('project_status_changed',NEW.id,NEW.id,initcap(NEW.status),'status-'||NEW.status,NEW.updated_at,NEW.user_id);
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.log_project_status_changed() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER log_project_status_changed AFTER UPDATE OF status ON public.projects
 FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status)
 EXECUTE FUNCTION digital_brain_private.log_project_status_changed();

-- happened_at is the message's own sent_at (its real-world timestamp, which the sender may
-- backdate), not the row's created_at -- this is exactly why log_entries keeps both columns.
CREATE FUNCTION digital_brain_private.log_message_added()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 INSERT INTO public.log_entries(event_type,source_id,project_id,title,icon,happened_at,recorded_by,user_id)
 VALUES ('message_added',NEW.id,NEW.project_id,NEW.title,'message-added',NEW.sent_at,NEW.recorded_by,NEW.user_id);
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.log_message_added() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER log_message_added AFTER INSERT ON public.whatsapp_log
 FOR EACH ROW EXECUTE FUNCTION digital_brain_private.log_message_added();

CREATE FUNCTION digital_brain_private.log_summary_added()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 INSERT INTO public.log_entries(event_type,source_id,project_id,title,icon,happened_at,recorded_by,user_id)
 VALUES ('summary_added',NEW.id,NEW.project_id,NEW.title,'summary-added',NEW.created_at,NEW.recorded_by,NEW.user_id);
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.log_summary_added() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER log_summary_added AFTER INSERT ON public.project_summary_log
 FOR EACH ROW EXECUTE FUNCTION digital_brain_private.log_summary_added();

CREATE FUNCTION digital_brain_private.log_action_created()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 INSERT INTO public.log_entries(event_type,source_id,project_id,title,icon,happened_at,recorded_by,user_id)
 VALUES ('action_created',NEW.id,NEW.project_id,NEW.title,'action-created',NEW.created_at,NEW.recorded_by,NEW.user_id);
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.log_action_created() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER log_action_created AFTER INSERT ON public.pending_actions
 FOR EACH ROW EXECUTE FUNCTION digital_brain_private.log_action_created();

-- action_* transitions: event_type is fully determined by the destination status. 'pending'
-- is reachable here only via reopen (done -> pending); initial creation is handled by the
-- INSERT trigger above, never by this UPDATE trigger. recorded_by is omitted for the same
-- reason as project_status_changed: the action's recorded_by is its creation-time label.
CREATE FUNCTION digital_brain_private.log_action_status_changed()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE evt text;
BEGIN
 evt := CASE NEW.status
   WHEN 'in_progress' THEN 'action_in_progress'
   WHEN 'paused' THEN 'action_paused'
   WHEN 'done' THEN 'action_done'
   WHEN 'pending' THEN 'action_reopened'
 END;
 INSERT INTO public.log_entries(event_type,source_id,project_id,title,icon,happened_at,user_id)
 VALUES (evt,NEW.id,NEW.project_id,NEW.title,evt,NEW.updated_at,NEW.user_id);
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.log_action_status_changed() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER log_action_status_changed AFTER UPDATE OF status ON public.pending_actions
 FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status)
 EXECUTE FUNCTION digital_brain_private.log_action_status_changed();

NOTIFY pgrst, 'reload schema';
