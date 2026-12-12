-- See 20260918100000_add_confidence_project_summary_log.sql for the full
-- rationale. Same column and default; one migration per table.
ALTER TABLE public.pending_actions ADD COLUMN confidence text NOT NULL DEFAULT 'EXTRACTED';
ALTER TABLE public.pending_actions ADD CONSTRAINT pending_actions_confidence_check
  CHECK (confidence = ANY (ARRAY['EXTRACTED','INFERRED','AMBIGUOUS']));
COMMENT ON COLUMN public.pending_actions.confidence IS 'EXTRACTED = stated literally; INFERRED/AMBIGUOUS = an agent''s interpretation. Set at creation, not edited afterward.';
GRANT INSERT(confidence) ON public.pending_actions TO authenticated;

NOTIFY pgrst, 'reload schema';
