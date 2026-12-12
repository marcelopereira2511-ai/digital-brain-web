-- Etapa 1: serialize writes to the SAME project across concurrent multi-device sessions
-- (several Claude accounts sharing one Supabase login). pg_advisory_xact_lock is
-- transaction-scoped -- acquired here, auto-released at COMMIT/ROLLBACK -- and keyed by a
-- hash of project_id, so two writes to the SAME project queue and apply one at a time,
-- while writes to DIFFERENT projects never block each other.
--
-- Each PostgREST call from the client (insert/update/delete via supabase-js) is already its
-- own single-statement transaction, so no server action or RPC wrapping is needed: this
-- BEFORE trigger, attached to every table a session writes directly (messages, summary
-- entries, actions), covers the write's whole transaction -- including the AFTER triggers
-- that feed log_entries, which run in the same transaction and so are already covered.
-- projects itself (creation, manual status changes) is intentionally left out: a direct
-- UPDATE to a specific project row already takes Postgres's own row lock, and a brand-new
-- project has no existing project_id for anything else to contend on.
--
-- Reentrant and cheap in the common solo-use case: the same transaction may re-acquire the
-- same key any number of times without self-blocking (e.g. inserting a message also inserts
-- an automatic pending_actions row in the same transaction), and acquiring/releasing an
-- uncontended advisory lock is an in-memory operation, not a disk write.
CREATE FUNCTION digital_brain_private.lock_project_for_write()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE target uuid;
BEGIN
 target := CASE WHEN TG_OP='DELETE' THEN OLD.project_id ELSE NEW.project_id END;
 PERFORM pg_advisory_xact_lock(hashtextextended(target::text,0));
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $function$;
REVOKE ALL ON FUNCTION digital_brain_private.lock_project_for_write() FROM PUBLIC,anon,authenticated;

CREATE TRIGGER whatsapp_log_project_write_lock BEFORE INSERT OR UPDATE OR DELETE ON public.whatsapp_log
 FOR EACH ROW EXECUTE FUNCTION digital_brain_private.lock_project_for_write();
CREATE TRIGGER project_summary_log_project_write_lock BEFORE INSERT OR UPDATE OR DELETE ON public.project_summary_log
 FOR EACH ROW EXECUTE FUNCTION digital_brain_private.lock_project_for_write();
CREATE TRIGGER pending_actions_project_write_lock BEFORE INSERT OR UPDATE OR DELETE ON public.pending_actions
 FOR EACH ROW EXECUTE FUNCTION digital_brain_private.lock_project_for_write();

NOTIFY pgrst, 'reload schema';
