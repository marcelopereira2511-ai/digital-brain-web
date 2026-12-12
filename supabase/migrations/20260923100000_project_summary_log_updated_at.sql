-- project_summary_log was missing updated_at entirely, unlike projects,
-- whatsapp_log and pending_actions, which all bump it via
-- digital_brain_private.touch_updated_at() on every UPDATE. Add the same
-- column + trigger here so summary edits get an optimistic-concurrency
-- version like every other edit path, and so a future incremental read can
-- tell an edited entry from an untouched one.
ALTER TABLE public.project_summary_log ADD COLUMN updated_at timestamptz NOT NULL DEFAULT clock_timestamp();

CREATE TRIGGER project_summary_log_updated_at BEFORE UPDATE ON public.project_summary_log
  FOR EACH ROW EXECUTE FUNCTION digital_brain_private.touch_updated_at();

NOTIFY pgrst, 'reload schema';
