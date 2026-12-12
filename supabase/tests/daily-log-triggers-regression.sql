BEGIN;
SELECT set_config('request.jwt.claim.sub','2aedebf2-9944-4254-ab06-33016c3d0575',true);
SELECT set_config('request.jwt.claims','{"aal":"aal2"}',true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE p uuid; m uuid; s uuid; a uuid; b uuid; cnt int;
BEGIN
 -- project_created
 INSERT INTO public.projects(title) VALUES('QA daily log regression') RETURNING id INTO p;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='project_created' AND source_id=p AND project_id=p AND icon='project-created' AND title='QA daily log regression') THEN
  RAISE EXCEPTION 'project_created not logged';
 END IF;

 -- project_status_changed: manual pause
 UPDATE public.projects SET status='paused' WHERE id=p;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='project_status_changed' AND source_id=p AND icon='status-paused' AND title='Paused') THEN
  RAISE EXCEPTION 'manual project_status_changed (paused) not logged';
 END IF;

 -- message_added, plus the automatic paused -> active reactivation should log a 2nd status change
 INSERT INTO public.whatsapp_log(project_id,sender,message,sent_at,title) VALUES(p,'QA','hello','2020-01-01T00:00:00Z','First message') RETURNING id INTO m;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='message_added' AND source_id=m AND project_id=p AND title='First message' AND happened_at='2020-01-01T00:00:00Z') THEN
  RAISE EXCEPTION 'message_added not logged with sent_at as happened_at';
 END IF;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='project_status_changed' AND source_id=p AND icon='status-active') THEN
  RAISE EXCEPTION 'automatic reactivation project_status_changed not logged';
 END IF;
 SELECT count(*) INTO cnt FROM public.log_entries WHERE event_type='project_status_changed' AND source_id=p;
 IF cnt<>2 THEN RAISE EXCEPTION 'expected exactly 2 status-change log entries, got %',cnt; END IF;

 -- summary_added
 INSERT INTO public.project_summary_log(project_id,content,title) VALUES(p,'Summary body','Summary title') RETURNING id INTO s;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='summary_added' AND source_id=s AND project_id=p AND title='Summary title') THEN
  RAISE EXCEPTION 'summary_added not logged';
 END IF;

 -- pending_actions full cycle: created (automatic, from the message above) -> in_progress -> paused -> in_progress -> done -> reopened
 SELECT id INTO a FROM public.pending_actions WHERE project_id=p;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='action_created' AND source_id=a AND project_id=p) THEN
  RAISE EXCEPTION 'action_created not logged';
 END IF;

 UPDATE public.pending_actions SET status='in_progress' WHERE id=a;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='action_in_progress' AND source_id=a) THEN
  RAISE EXCEPTION 'action_in_progress (1st) not logged';
 END IF;

 UPDATE public.pending_actions SET status='paused' WHERE id=a;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='action_paused' AND source_id=a) THEN
  RAISE EXCEPTION 'action_paused not logged';
 END IF;

 UPDATE public.pending_actions SET status='in_progress' WHERE id=a;
 SELECT count(*) INTO cnt FROM public.log_entries WHERE event_type='action_in_progress' AND source_id=a;
 IF cnt<>2 THEN RAISE EXCEPTION 'expected 2 action_in_progress entries (before and after pause), got %',cnt; END IF;

 UPDATE public.pending_actions SET status='done' WHERE id=a;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='action_done' AND source_id=a) THEN
  RAISE EXCEPTION 'action_done not logged';
 END IF;

 UPDATE public.pending_actions SET status='pending' WHERE id=a;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='action_reopened' AND source_id=a) THEN
  RAISE EXCEPTION 'action_reopened not logged';
 END IF;

 -- a no-op status update (same value) must not log a spurious entry
 SELECT count(*) INTO cnt FROM public.log_entries WHERE source_id=a;
 UPDATE public.pending_actions SET status=status WHERE id=a;
 IF (SELECT count(*) FROM public.log_entries WHERE source_id=a)<>cnt THEN
  RAISE EXCEPTION 'no-op status update logged a spurious entry';
 END IF;

 -- full lifecycle total: created, in_progress x2, paused, done, reopened
 IF cnt<>6 THEN RAISE EXCEPTION 'expected 6 log entries for the action lifecycle, got %',cnt; END IF;

 -- queued-fila trigger mechanics (Section 3 rules c/d): the RPC-level decision
 -- logic (queue instead of error, jump the queue) is covered in
 -- pending-actions-queue-regression.sql, which cannot read log_entries as
 -- anon; this only exercises the CHECK constraint, the promotion trigger and
 -- its logging, direct on the table. authenticated has no INSERT grant on
 -- pending_actions (only the message trigger creates rows), so a second
 -- action is obtained that way, not by inserting one directly.
 -- `a` is currently 'pending' (open) here.
 UPDATE public.pending_actions SET status='done' WHERE id=a; -- vacate the open slot
 INSERT INTO public.whatsapp_log(project_id,sender,message,sent_at,title) VALUES(p,'QA','third',now(),'Third message');
 SELECT id INTO b FROM public.pending_actions WHERE project_id=p AND status='pending';

 -- setting a row straight to 'queued' must be accepted (CHECK constraint) and
 -- logged as action_queued, not crash on log_entries.event_type NOT NULL.
 -- jump_queue itself is intentionally not grantable to authenticated (see the
 -- migration comment) -- its reset-on-promotion is covered, via the real
 -- redirect path, in pending-actions-queue-regression.sql.
 UPDATE public.pending_actions SET status='queued' WHERE id=b;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='action_queued' AND source_id=b) THEN
  RAISE EXCEPTION 'a done/paused -> queued transition must be logged as action_queued';
 END IF;

 -- reopen a (nothing open right now, so this succeeds directly), then pause
 -- it: pausing the open action must promote the queued one (rule d)
 UPDATE public.pending_actions SET status='pending' WHERE id=a;
 UPDATE public.pending_actions SET status='paused' WHERE id=a;
 IF (SELECT status FROM public.pending_actions WHERE id=b)<>'pending' THEN
  RAISE EXCEPTION 'pausing the open action must promote the queued one to pending';
 END IF;
 IF NOT EXISTS(SELECT FROM public.log_entries WHERE event_type='action_reopened' AND source_id=b) THEN
  RAISE EXCEPTION 'the promotion must be logged';
 END IF;

 -- finishing with an empty queue must not promote or log anything spurious
 SELECT count(*) INTO cnt FROM public.log_entries;
 UPDATE public.pending_actions SET status='done' WHERE id=b;
 IF EXISTS(SELECT FROM public.pending_actions WHERE project_id=p AND status IN ('pending','in_progress')) THEN
  RAISE EXCEPTION 'finishing with nothing queued must not open anything';
 END IF;
 IF (SELECT count(*) FROM public.log_entries)<>cnt+1 THEN
  RAISE EXCEPTION 'finishing with an empty queue must log exactly the one action_done entry, no promotion';
 END IF;
END $$;
ROLLBACK;
SELECT 'PASS: project_created, project_status_changed (manual and automatic reactivation), message_added (sent_at as happened_at), summary_added, and the full pending_actions cycle created->in_progress->paused->in_progress->done->reopened are all logged, with no entry on a no-op status update; entering queued is logged as action_queued without crashing, pausing the open action promotes the queue front and logs it as action_reopened, and finishing with an empty queue logs nothing extra' AS result;
