-- Enforces MFA (AAL2) on the 4 owner-scoped tables. Restrictive policies AND with the
-- existing permissive owner policies, so an AAL1-only session is fully blocked while
-- an AAL2 session sees exactly what the owner policies already allowed.
-- No WITH CHECK is given, so Postgres reuses USING for INSERT/UPDATE as well; no FOR
-- clause, so the policy applies to all commands (SELECT/INSERT/UPDATE/DELETE).
-- Verified safe first via supabase/tests/aal2-rls-simulation.sql (BEGIN...ROLLBACK).
CREATE POLICY "require_aal2" ON public.fronts AS RESTRICTIVE TO authenticated USING ((select auth.jwt()->>'aal') = 'aal2');
CREATE POLICY "require_aal2" ON public.whatsapp_log AS RESTRICTIVE TO authenticated USING ((select auth.jwt()->>'aal') = 'aal2');
CREATE POLICY "require_aal2" ON public.front_summary_log AS RESTRICTIVE TO authenticated USING ((select auth.jwt()->>'aal') = 'aal2');
CREATE POLICY "require_aal2" ON public.pending_actions AS RESTRICTIVE TO authenticated USING ((select auth.jwt()->>'aal') = 'aal2');
NOTIFY pgrst, 'reload schema';
