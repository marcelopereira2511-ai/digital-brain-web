BEGIN;
SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM auth.users), true);
SELECT set_config('request.jwt.claims', '{"aal":"aal2"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE p uuid; ok boolean := false; c text;
BEGIN
  INSERT INTO public.projects(title) VALUES ('grant check rollback') RETURNING id INTO p;

  -- what the web app does: column omitted, DEFAULT applies, no privilege needed
  INSERT INTO public.whatsapp_log(project_id,sender,message,sent_at,title) VALUES (p,'QA','one',now(),'One');
  INSERT INTO public.project_summary_log(project_id,title,content) VALUES (p,'T','C');
  SELECT confidence INTO c FROM public.whatsapp_log WHERE project_id = p;
  IF c IS DISTINCT FROM 'EXTRACTED' THEN RAISE EXCEPTION 'whatsapp_log default not applied: %', c; END IF;
  SELECT confidence INTO c FROM public.project_summary_log WHERE project_id = p;
  IF c IS DISTINCT FROM 'EXTRACTED' THEN RAISE EXCEPTION 'project_summary_log default not applied: %', c; END IF;

  -- setting it explicitly is no longer possible for a signed-in session
  BEGIN
    INSERT INTO public.whatsapp_log(project_id,sender,message,sent_at,title,confidence) VALUES (p,'QA','two',now(),'Two','INFERRED');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'authenticated could still set confidence on whatsapp_log'; END IF;

  ok := false;
  BEGIN
    INSERT INTO public.project_summary_log(project_id,title,content,confidence) VALUES (p,'T2','C2','AMBIGUOUS');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'authenticated could still set confidence on project_summary_log'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS: web-style inserts keep the EXTRACTED default, explicit confidence is refused for authenticated' AS result;
