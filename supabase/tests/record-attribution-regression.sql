BEGIN;
SELECT set_config('request.jwt.claim.sub','2aedebf2-9944-4254-ab06-33016c3d0575',true);
SELECT set_config('request.jwt.claims','{"aal":"aal2"}',true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE f uuid; g uuid; m uuid; a uuid;
BEGIN
 INSERT INTO public.projects(title) VALUES('QA web attribution') RETURNING id INTO f;
 IF (SELECT recorded_by FROM public.projects WHERE id=f)<>'web' THEN RAISE EXCEPTION 'project default'; END IF;
 INSERT INTO public.projects(title,recorded_by) VALUES('QA agent attribution','claude:account-2') RETURNING id INTO g;
 INSERT INTO public.whatsapp_log(project_id,sender,message,sent_at,title) VALUES(f,'QA','web',now(),'Web message') RETURNING id INTO m;
 IF (SELECT recorded_by FROM public.whatsapp_log WHERE id=m)<>'web' OR (SELECT recorded_by FROM public.pending_actions WHERE project_id=f)<>'web' THEN RAISE EXCEPTION 'web propagation'; END IF;
 INSERT INTO public.whatsapp_log(project_id,sender,message,sent_at,title,recorded_by) VALUES(g,'QA','agent',now(),'Agent message','claude:account-2');
 SELECT id INTO a FROM public.pending_actions WHERE project_id=g;
 IF (SELECT recorded_by FROM public.pending_actions WHERE id=a)<>'claude:account-2' OR (SELECT origin FROM public.pending_actions WHERE id=a)<>'automatic' THEN RAISE EXCEPTION 'agent/origin propagation'; END IF;
 INSERT INTO public.project_summary_log(project_id,content,title,recorded_by) VALUES(g,'agent summary','Agent summary','chatgpt:account-1');
 INSERT INTO public.project_summary_log(project_id,content,title) VALUES(f,'web summary','Web summary');
 IF EXISTS(SELECT FROM public.project_summary_log WHERE project_id=f AND recorded_by<>'web') THEN RAISE EXCEPTION 'summary default'; END IF;
 UPDATE public.pending_actions SET status='in_progress' WHERE id=a;
 UPDATE public.projects SET status='closed' WHERE id=g;
 UPDATE public.project_summary_log SET content='edited in web' WHERE project_id=g;
 IF (SELECT recorded_by FROM public.pending_actions WHERE id=a)<>'claude:account-2' OR (SELECT recorded_by FROM public.projects WHERE id=g)<>'claude:account-2' OR (SELECT recorded_by FROM public.project_summary_log WHERE project_id=g)<>'chatgpt:account-1' THEN RAISE EXCEPTION 'creator overwritten'; END IF;
 BEGIN UPDATE public.projects SET recorded_by='web' WHERE id=g; RAISE EXCEPTION 'creator editable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.pending_actions(project_id,title,recorded_by) VALUES(g,'forbidden','web'); RAISE EXCEPTION 'manual action insert allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
SELECT 'PASS: defaults, agent labels, trigger propagation, origin preserved, creators preserved, manual action INSERT denied' AS result;
