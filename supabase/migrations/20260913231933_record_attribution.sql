-- Unknown historical creators remain NULL. The default applies only to future inserts.
ALTER TABLE public.fronts ADD COLUMN recorded_by text;
ALTER TABLE public.fronts ALTER COLUMN recorded_by SET DEFAULT 'web';
COMMENT ON COLUMN public.fronts.recorded_by IS 'Informational creator label, not authenticated identity. NULL means unknown. Preserve on edits.';
ALTER TABLE public.whatsapp_log ADD COLUMN recorded_by text;
ALTER TABLE public.whatsapp_log ALTER COLUMN recorded_by SET DEFAULT 'web';
COMMENT ON COLUMN public.whatsapp_log.recorded_by IS 'Informational creator label, not authenticated identity. NULL means unknown. Preserve on edits.';
ALTER TABLE public.front_summary_log ADD COLUMN recorded_by text;
ALTER TABLE public.front_summary_log ALTER COLUMN recorded_by SET DEFAULT 'web';
COMMENT ON COLUMN public.front_summary_log.recorded_by IS 'Informational creator label, not authenticated identity. NULL means unknown. Preserve on edits.';
ALTER TABLE public.pending_actions ADD COLUMN recorded_by text;
ALTER TABLE public.pending_actions ALTER COLUMN recorded_by SET DEFAULT 'web';
COMMENT ON COLUMN public.pending_actions.recorded_by IS 'Informational creator label, not authenticated identity. NULL means unknown. Preserve on edits.';
-- Preserve row ownership policies and existing write boundaries.
GRANT INSERT(recorded_by) ON public.fronts, public.whatsapp_log, public.front_summary_log TO authenticated;
-- No INSERT privilege is granted on pending_actions; only its existing trigger creates actions.
CREATE OR REPLACE FUNCTION digital_brain_private.on_message_inserted()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 INSERT INTO public.pending_actions(user_id,front_id,title,description,origin,recorded_by)
 VALUES(NEW.user_id,NEW.front_id,'Review new messages',
 'Review the new messages in this front and decide the next step.','automatic',NEW.recorded_by)
 ON CONFLICT(front_id) WHERE origin='automatic' AND status IN ('pending','in_progress') DO NOTHING;
 RETURN NEW;
END $function$
;
NOTIFY pgrst, 'reload schema';
