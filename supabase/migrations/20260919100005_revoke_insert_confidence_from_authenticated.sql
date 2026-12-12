-- The three add_confidence migrations (20260918100000..100002) granted
-- INSERT(confidence) to `authenticated`. Nothing needs it:
--   * the web app never sets confidence (its inserts list explicit columns
--     without it, so the column takes its DEFAULT 'EXTRACTED', which needs no
--     privilege on the column);
--   * the mcp_* RPCs are SECURITY DEFINER and run as the table owner.
-- All it did was let a signed-in session label its own rows INFERRED or
-- AMBIGUOUS through the REST API. The label is meant to be set by the MCP path
-- only, so remove the privilege. SELECT on the column is untouched.
REVOKE INSERT (confidence) ON public.project_summary_log FROM authenticated;
REVOKE INSERT (confidence) ON public.whatsapp_log FROM authenticated;
REVOKE INSERT (confidence) ON public.pending_actions FROM authenticated;

NOTIFY pgrst, 'reload schema';
