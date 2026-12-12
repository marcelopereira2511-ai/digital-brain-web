-- New "Playbooks" module: a loose library of reusable reference text (e.g.
-- Steffen's read-only research workflow), not tied to any project. Spec
-- confirmed by Marcelo (prompt-claude-code-playbooks.md + follow-up decision,
-- option A, plus a length/non-blank review pass): content capped at 100 KB,
-- title at 200 chars, summary at 2000 chars, none of the three may be
-- blank/whitespace-only -- and "whitespace" here is explicitly space, tab,
-- CR and LF (btrim's default, with no characters argument, strips spaces
-- only), matching the Zod .refine() in route.ts so both layers reject the
-- same inputs. mcp_list_playbooks omits content (kept light), and a 4th RPC
-- (mcp_get_playbook) fetches it. Same SECURITY DEFINER + mcp_authorize +
-- GRANT-to-anon-only pattern as the other 11 RPCs
-- (20260918100005_mcp_rpc_functions.sql).

CREATE TABLE IF NOT EXISTS public.playbooks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  summary text not null,
  content text not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  recorded_by text not null default 'mcp',
  constraint playbooks_title_length_check check (char_length(title) <= 200),
  constraint playbooks_title_not_blank_check check (length(btrim(title, E' \t\r\n')) > 0),
  constraint playbooks_summary_length_check check (char_length(summary) <= 2000),
  constraint playbooks_summary_not_blank_check check (length(btrim(summary, E' \t\r\n')) > 0),
  constraint playbooks_content_not_blank_check check (length(btrim(content, E' \t\r\n')) > 0),
  constraint playbooks_content_size_check check (octet_length(content) <= 102400)
);
COMMENT ON TABLE public.playbooks IS 'Cross-project reference text (e.g. reusable workflows), independent of public.projects. No version history: an update overwrites directly. Written and read only through the mcp_*_playbook RPCs.';

CREATE TRIGGER playbooks_updated_at BEFORE UPDATE ON public.playbooks
  FOR EACH ROW EXECUTE FUNCTION digital_brain_private.touch_updated_at();

-- Defense-in-depth for anon, same as digital_brain_private.mcp_tokens
-- (20260919100002_mcp_tokens_rls.sql): anon is never granted anything here.
-- This table lives in `public` and so is reachable over PostgREST if a grant
-- ever slipped through by accident; RLS with no policy for anon still
-- returns zero rows in that case. Write access (INSERT/UPDATE) stays
-- exclusive to the SECURITY DEFINER RPCs below, which run as the table owner
-- and so are unaffected by RLS. Read-only access for the signed-in web owner
-- was added later via a GRANT SELECT + policy for `authenticated`, see
-- 20261004100000_playbooks_authenticated_read.sql.
REVOKE ALL ON public.playbooks FROM PUBLIC, anon, authenticated;
ALTER TABLE public.playbooks ENABLE ROW LEVEL SECURITY;

-- RPCs --------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mcp_list_playbooks(p_token text)
 RETURNS TABLE (id uuid, title text, summary text, created_at timestamptz, updated_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 PERFORM digital_brain_private.mcp_authorize(p_token);
 RETURN QUERY SELECT p.id, p.title, p.summary, p.created_at, p.updated_at
   FROM public.playbooks p ORDER BY p.updated_at DESC;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_list_playbooks(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_list_playbooks(text) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_get_playbook(p_token text, p_playbook_id uuid)
 RETURNS public.playbooks LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_row public.playbooks%ROWTYPE;
BEGIN
 PERFORM digital_brain_private.mcp_authorize(p_token);

 SELECT * INTO v_row FROM public.playbooks WHERE id = p_playbook_id;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Playbook not found.' USING ERRCODE = 'P0002';
 END IF;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_get_playbook(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_get_playbook(text, uuid) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_create_playbook(p_token text, p_title text, p_summary text, p_content text)
 RETURNS public.playbooks LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_row public.playbooks%ROWTYPE;
BEGIN
 PERFORM digital_brain_private.mcp_authorize(p_token);

 INSERT INTO public.playbooks (title, summary, content, recorded_by)
 VALUES (p_title, p_summary, p_content, 'mcp')
 RETURNING * INTO v_row;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_create_playbook(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_create_playbook(text, text, text, text) TO anon;

CREATE OR REPLACE FUNCTION public.mcp_update_playbook(
  p_token text, p_playbook_id uuid,
  p_title text DEFAULT NULL, p_summary text DEFAULT NULL, p_content text DEFAULT NULL
) RETURNS public.playbooks LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_row public.playbooks%ROWTYPE;
BEGIN
 PERFORM digital_brain_private.mcp_authorize(p_token);

 UPDATE public.playbooks SET
   title = COALESCE(p_title, title),
   summary = COALESCE(p_summary, summary),
   content = COALESCE(p_content, content)
   WHERE id = p_playbook_id
   RETURNING * INTO v_row;

 IF NOT FOUND THEN
   RAISE EXCEPTION 'Playbook not found.' USING ERRCODE = 'P0002';
 END IF;

 RETURN v_row;
END $function$;
REVOKE ALL ON FUNCTION public.mcp_update_playbook(text, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_update_playbook(text, uuid, text, text, text) TO anon;

NOTIFY pgrst, 'reload schema';
