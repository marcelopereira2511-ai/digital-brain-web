BEGIN;
SELECT set_config('request.jwt.claim.sub','2aedebf2-9944-4254-ab06-33016c3d0575',true);
SELECT set_config('request.jwt.claims','{"aal":"aal2"}',true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE f uuid; s uuid; t0 timestamptz; t1 timestamptz; n int;
BEGIN
 INSERT INTO public.projects(title) VALUES('QA summary updated_at regression') RETURNING id INTO f;
 INSERT INTO public.project_summary_log(project_id,title,content) VALUES(f,'Entry','v1') RETURNING id,updated_at INTO s,t0;
 IF t0 IS NULL THEN RAISE EXCEPTION 'updated_at not set on insert'; END IF;
 PERFORM pg_sleep(0.01);
 UPDATE public.project_summary_log SET content='v2' WHERE id=s RETURNING updated_at INTO t1;
 IF t1<=t0 THEN RAISE EXCEPTION 'trigger did not bump updated_at'; END IF;
 UPDATE public.project_summary_log SET content='v3' WHERE id=s AND updated_at=t0; GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'stale version allowed'; END IF;
 UPDATE public.project_summary_log SET content='v3' WHERE id=s AND updated_at=t1; GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'current version rejected'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS: project_summary_log.updated_at set on insert, bumped by trigger on update, stale version rejected, current version accepted' AS result;
