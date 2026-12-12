ALTER TABLE public.fronts DROP CONSTRAINT fronts_status_check;
ALTER TABLE public.fronts ADD CONSTRAINT fronts_status_check CHECK (status IN ('active','paused','closed','archived'));
GRANT DELETE ON public.fronts TO authenticated;
CREATE POLICY fronts_delete_archived_owner ON public.fronts FOR DELETE TO authenticated
 USING (user_id=(SELECT auth.uid()) AND status='archived');

-- Guard applies even when a privileged caller bypasses RLS. User deletion remains RESTRICT.
CREATE FUNCTION digital_brain_private.guard_front_deletion() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.status<>'archived' THEN
  RAISE EXCEPTION 'Archive this front before deleting it.' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION digital_brain_private.guard_front_deletion() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER fronts_guard_deletion BEFORE DELETE ON public.fronts
 FOR EACH ROW EXECUTE FUNCTION digital_brain_private.guard_front_deletion();

ALTER TABLE public.whatsapp_log DROP CONSTRAINT whatsapp_log_front_owner_fk;
ALTER TABLE public.whatsapp_log ADD CONSTRAINT whatsapp_log_front_owner_fk
 FOREIGN KEY(front_id,user_id) REFERENCES public.fronts(id,user_id) ON DELETE CASCADE;
ALTER TABLE public.pending_actions DROP CONSTRAINT pending_actions_front_owner_fk;
ALTER TABLE public.pending_actions ADD CONSTRAINT pending_actions_front_owner_fk
 FOREIGN KEY(front_id,user_id) REFERENCES public.fronts(id,user_id) ON DELETE CASCADE;
ALTER TABLE public.front_summary_log DROP CONSTRAINT front_summary_log_front_owner_fk;
ALTER TABLE public.front_summary_log ADD CONSTRAINT front_summary_log_front_owner_fk
 FOREIGN KEY(front_id,user_id) REFERENCES public.fronts(id,user_id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION digital_brain_private.lock_summary_front() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f uuid; u uuid;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.front_id IS DISTINCT FROM OLD.front_id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
  RAISE EXCEPTION 'Only summary content can be edited.' USING ERRCODE='42501';
 END IF;
 IF TG_OP='DELETE' THEN f:=OLD.front_id; u:=OLD.user_id; ELSE f:=NEW.front_id; u:=NEW.user_id; END IF;
 IF auth.uid() IS NULL OR u IS DISTINCT FROM auth.uid() THEN
  RAISE EXCEPTION 'Summary owner must match the signed-in user.' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public.fronts WHERE id=f AND user_id=u FOR NO KEY UPDATE;
 IF NOT FOUND AND TG_OP<>'DELETE' THEN
  RAISE EXCEPTION 'The selected front is unavailable.' USING ERRCODE='23503';
 END IF;
 -- A cascading DELETE has already removed the parent in this transaction.
 -- It needs no cache lock; normal entry deletes still lock the existing parent.
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

CREATE OR REPLACE FUNCTION digital_brain_private.refresh_summary_cache() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f uuid; u uuid; latest_content text;
BEGIN
 IF TG_OP='DELETE' THEN f:=OLD.front_id; u:=OLD.user_id; ELSE f:=NEW.front_id; u:=NEW.user_id; END IF;
 IF auth.uid() IS NULL OR u IS DISTINCT FROM auth.uid() THEN
  RAISE EXCEPTION 'Summary owner must match the signed-in user.' USING ERRCODE='42501';
 END IF;
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT FROM public.fronts WHERE id=f AND user_id=u) THEN
  RETURN NULL;
 END IF;
 -- BEFORE holds the parent lock. Obtain a fresh snapshot after any lock wait.
 SELECT content INTO latest_content FROM public.front_summary_log
 WHERE front_id=f AND user_id=u ORDER BY created_at DESC,id DESC LIMIT 1;
 UPDATE public.fronts SET summary=coalesce(latest_content,'') WHERE id=f AND user_id=u;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION digital_brain_private.on_message_inserted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE front_status text;
BEGIN
 IF auth.uid() IS NULL OR NEW.user_id IS DISTINCT FROM auth.uid() THEN
  RAISE EXCEPTION 'Message owner must match the signed-in user.' USING ERRCODE='42501';
 END IF;
 SELECT status INTO front_status FROM public.fronts
 WHERE id=NEW.front_id AND user_id=NEW.user_id FOR NO KEY UPDATE;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'The selected front is unavailable.' USING ERRCODE='23503';
 END IF;
 IF front_status='archived' THEN
  RAISE EXCEPTION 'Restore this archived front before adding messages.' USING ERRCODE='23514';
 END IF;
 UPDATE public.fronts SET status='active'
 WHERE id=NEW.front_id AND user_id=NEW.user_id AND status IN ('paused','closed');
 INSERT INTO public.pending_actions(user_id,front_id,title,description,origin)
 VALUES(NEW.user_id,NEW.front_id,'Review new messages',
 'Review the new messages in this front and decide the next step.','automatic')
 ON CONFLICT(front_id) WHERE origin='automatic' AND status IN ('pending','in_progress') DO NOTHING;
 RETURN NEW;
END $$;

-- The client invokes this with its own session: no SECURITY DEFINER and no service key.
-- Lock before comparing the confirmation snapshot, then delete atomically.
CREATE FUNCTION public.delete_archived_front(
 p_front_id uuid, p_version timestamptz, p_counts jsonb, p_confirmation text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE f public.fronts%ROWTYPE; actual jsonb;
BEGIN
 SELECT * INTO f FROM public.fronts WHERE id=p_front_id AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Front unavailable.' USING ERRCODE='P0002'; END IF;
 IF f.status<>'archived' OR p_confirmation IS DISTINCT FROM 'DELETE' THEN
  RAISE EXCEPTION 'Archive and confirm this front before deleting.' USING ERRCODE='23514';
 END IF;
 SELECT jsonb_build_object(
  'messages',(SELECT count(*) FROM public.whatsapp_log WHERE front_id=f.id),
  'summaries',(SELECT count(*) FROM public.front_summary_log WHERE front_id=f.id),
  'actions',(SELECT count(*) FROM public.pending_actions WHERE front_id=f.id),
  'open_actions',(SELECT count(*) FROM public.pending_actions WHERE front_id=f.id AND status IN ('pending','in_progress'))
 ) INTO actual;
 IF f.updated_at IS DISTINCT FROM p_version OR actual IS DISTINCT FROM p_counts THEN
  RAISE EXCEPTION 'Front contents changed. Review a new confirmation.' USING ERRCODE='40001';
 END IF;
 DELETE FROM public.fronts WHERE id=f.id AND user_id=auth.uid() AND status='archived';
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.delete_archived_front(uuid,timestamptz,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.delete_archived_front(uuid,timestamptz,jsonb,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
