-- See 20260918100000_add_confidence_project_summary_log.sql for the full
-- rationale. Same column and default; one migration per table.
ALTER TABLE public.whatsapp_log ADD COLUMN confidence text NOT NULL DEFAULT 'EXTRACTED';
ALTER TABLE public.whatsapp_log ADD CONSTRAINT whatsapp_log_confidence_check
  CHECK (confidence = ANY (ARRAY['EXTRACTED','INFERRED','AMBIGUOUS']));
COMMENT ON COLUMN public.whatsapp_log.confidence IS 'EXTRACTED = stated literally; INFERRED/AMBIGUOUS = an agent''s interpretation. Set at creation, not edited afterward.';
GRANT INSERT(confidence) ON public.whatsapp_log TO authenticated;

NOTIFY pgrst, 'reload schema';
