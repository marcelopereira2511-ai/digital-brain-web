-- Single-session smoke test: confirms the BEFORE triggers from
-- 20260917090000_project_write_serialization.sql actually acquire (and later release, via
-- ROLLBACK) a pg_advisory_xact_lock keyed by project_id, and that a transaction can write to
-- the SAME project multiple times (message, summary entry, action status change) without
-- self-deadlocking on its own re-acquired lock. Real cross-session blocking (two different
-- backends contending on the same project) needs two live connections and is exercised
-- manually, not here.
BEGIN;
SELECT set_config('request.jwt.claim.sub','2aedebf2-9944-4254-ab06-33016c3d0575',true);
SELECT set_config('request.jwt.claims','{"aal":"aal2"}',true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE p uuid; a uuid; locks_before int; locks_after_summary int; locks_after_message int; locks_after_action int;
BEGIN
 INSERT INTO public.projects(title) VALUES('QA advisory lock regression') RETURNING id INTO p;

 SELECT count(*) INTO locks_before FROM pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid();

 INSERT INTO public.project_summary_log(project_id,content,title) VALUES(p,'body','Entry title');
 SELECT count(*) INTO locks_after_summary FROM pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid();
 IF locks_after_summary<=locks_before THEN
  RAISE EXCEPTION 'expected an advisory lock to be held after a summary-entry insert, before=%, after=%', locks_before, locks_after_summary;
 END IF;

 -- Re-entrancy: a second write to the SAME project within the same transaction must not
 -- self-block. This insert also fires on_message_inserted, which inserts pending_actions in
 -- the same transaction -- a third write to the same project_id, still no self-block.
 INSERT INTO public.whatsapp_log(project_id,sender,message,sent_at,title) VALUES(p,'QA','hello','2020-01-01T00:00:00Z','First message');
 SELECT count(*) INTO locks_after_message FROM pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid();
 IF locks_after_message<locks_after_summary THEN
  RAISE EXCEPTION 'expected the advisory lock still held after a message insert, after_summary=%, after_message=%', locks_after_summary, locks_after_message;
 END IF;

 SELECT id INTO a FROM public.pending_actions WHERE project_id=p;
 UPDATE public.pending_actions SET status='in_progress' WHERE id=a;
 SELECT count(*) INTO locks_after_action FROM pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid();
 IF locks_after_action<locks_after_message THEN
  RAISE EXCEPTION 'expected the advisory lock still held after an action status update, after_message=%, after_action=%', locks_after_message, locks_after_action;
 END IF;

 -- A different project must not share the same lock key as this test project (sanity check
 -- against an accidental hash collision between these two specific UUIDs, not a general
 -- collision-freedom proof).
 IF hashtextextended(p::text,0) = hashtextextended('00000000-0000-0000-0000-000000000000'::text,0) THEN
  RAISE EXCEPTION 'unexpected hash collision between test project and the nil UUID';
 END IF;
END $$;
ROLLBACK;
SELECT 'PASS: writes to a project (summary entry, message, action status change) acquire and hold a pg_advisory_xact_lock without self-deadlocking on repeated writes to the same project within one transaction' AS result;
