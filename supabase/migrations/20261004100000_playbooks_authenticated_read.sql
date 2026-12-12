-- Add read-only web access to public.playbooks for the app's signed-in owner,
-- alongside the existing MCP RPC surface. Approved by Marcelo (option A):
-- verified auth.users has exactly one account and sign-up is disabled, so a
-- non-owner-scoped SELECT policy (no user_id column exists, and none is
-- needed -- there is only ever one owner) is safe. Same require_aal2
-- RESTRICTIVE pattern as every other owner-scoped table
-- (20260915100000_require_aal2.sql, 20260916100000_daily_log_schema.sql).
-- anon gets nothing; authenticated gets SELECT only -- no INSERT/UPDATE/DELETE,
-- those stay exclusive to the mcp_*_playbook RPCs (20261003100000_playbooks.sql).

GRANT SELECT ON public.playbooks TO authenticated;

CREATE POLICY playbooks_select_authenticated ON public.playbooks
  FOR SELECT TO authenticated USING (true);

CREATE POLICY require_aal2 ON public.playbooks AS RESTRICTIVE TO authenticated
  USING ((select auth.jwt()->>'aal') = 'aal2');

COMMENT ON TABLE public.playbooks IS 'Cross-project reference text (e.g. reusable workflows), independent of public.projects. No version history: an update overwrites directly. Read-write via the mcp_*_playbook RPCs (MCP, static token); read-only for the signed-in web owner (authenticated + aal2, no row filter -- there is exactly one owner).';

NOTIFY pgrst, 'reload schema';
