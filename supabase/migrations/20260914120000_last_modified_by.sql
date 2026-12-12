-- last_modified_by: informational label of who last edited a record via UPDATE.
-- Unlike recorded_by, there is no DEFAULT: the column stays NULL until the app
-- writes it explicitly on the first client-driven UPDATE.
ALTER TABLE public.fronts ADD COLUMN last_modified_by text;
COMMENT ON COLUMN public.fronts.last_modified_by IS 'Informational label of who last edited this record via UPDATE, not authenticated identity. NULL means never edited by a client action.';

ALTER TABLE public.whatsapp_log ADD COLUMN last_modified_by text;
COMMENT ON COLUMN public.whatsapp_log.last_modified_by IS 'Informational label of who last edited this record via UPDATE, not authenticated identity. NULL means never edited by a client action.';

ALTER TABLE public.front_summary_log ADD COLUMN last_modified_by text;
COMMENT ON COLUMN public.front_summary_log.last_modified_by IS 'Informational label of who last edited this record via UPDATE, not authenticated identity. NULL means never edited by a client action.';

ALTER TABLE public.pending_actions ADD COLUMN last_modified_by text;
COMMENT ON COLUMN public.pending_actions.last_modified_by IS 'Informational label of who last edited this record via UPDATE (status transitions only), not authenticated identity. NULL means never edited by a client action.';

-- Mirrors the recorded_by column-level grant pattern (GRANT INSERT(recorded_by) ...),
-- but for UPDATE, since this column only ever changes on client-driven edits.
GRANT UPDATE(last_modified_by) ON public.fronts, public.whatsapp_log, public.front_summary_log, public.pending_actions TO authenticated;

NOTIFY pgrst, 'reload schema';
