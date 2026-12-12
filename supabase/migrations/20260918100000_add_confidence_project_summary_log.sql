-- confidence distinguishes literal, human-typed content (EXTRACTED) from an
-- agent's own interpretation (INFERRED/AMBIGUOUS) when entries are written
-- through the MCP server rather than typed directly in the web UI. Existing
-- rows predate this distinction and were all typed directly by the owner, so
-- they default to EXTRACTED. Set once at insert time, like recorded_by --
-- not intended to be edited afterward.
ALTER TABLE public.project_summary_log ADD COLUMN confidence text NOT NULL DEFAULT 'EXTRACTED';
ALTER TABLE public.project_summary_log ADD CONSTRAINT project_summary_log_confidence_check
  CHECK (confidence = ANY (ARRAY['EXTRACTED','INFERRED','AMBIGUOUS']));
COMMENT ON COLUMN public.project_summary_log.confidence IS 'EXTRACTED = stated literally; INFERRED/AMBIGUOUS = an agent''s interpretation. Set at creation, not edited afterward.';
GRANT INSERT(confidence) ON public.project_summary_log TO authenticated;

NOTIFY pgrst, 'reload schema';
