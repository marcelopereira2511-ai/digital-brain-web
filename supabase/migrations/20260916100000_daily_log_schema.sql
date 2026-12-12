-- Daily Log, step 1 (schema only; triggers come in step 2).
-- title becomes a required, user-entered field on whatsapp_log and front_summary_log,
-- shown as the row's label in the future Daily Log timeline. Both tables were empty at
-- the time of this migration, so no backfill/default value was needed for NOT NULL.
ALTER TABLE public.whatsapp_log ADD COLUMN title text NOT NULL;
ALTER TABLE public.whatsapp_log ADD CONSTRAINT whatsapp_log_title_check CHECK (title ~ '[^[:space:]]');
COMMENT ON COLUMN public.whatsapp_log.title IS 'User-entered short label for this message, shown in the Daily Log timeline.';
GRANT INSERT(title), UPDATE(title) ON public.whatsapp_log TO authenticated;

ALTER TABLE public.front_summary_log ADD COLUMN title text NOT NULL;
ALTER TABLE public.front_summary_log ADD CONSTRAINT front_summary_log_title_check CHECK (title ~ '[^[:space:]]');
COMMENT ON COLUMN public.front_summary_log.title IS 'User-entered short label for this summary entry, shown in the Daily Log timeline.';
GRANT INSERT(title), UPDATE(title) ON public.front_summary_log TO authenticated;

-- pending_actions gains a parallel 'paused' state: pending -> in_progress <-> paused -> done,
-- with done -> pending reopening exactly as before. The existing partial unique index
-- (pending_actions_one_open_automatic_idx, WHERE status IN ('pending','in_progress')) already
-- excludes 'paused' from counting as an open automatic action, so it needs no change: a paused
-- action and a new pending one can already coexist on the same front.
ALTER TABLE public.pending_actions DROP CONSTRAINT pending_actions_status_check;
ALTER TABLE public.pending_actions ADD CONSTRAINT pending_actions_status_check
  CHECK (status = ANY (ARRAY['pending','in_progress','paused','done']));

-- log_entries: permanent, append-only timeline table (not a view/UNION, for long-term history
-- and full filtering). Fed only by SECURITY DEFINER triggers on the source tables (step 2),
-- same as pending_actions is only ever written by its own trigger. source_id has no FK since it
-- points at whichever source table matches event_type (polymorphic reference). The composite FK
-- to fronts(id, user_id) ON DELETE CASCADE mirrors the other 3 tables and covers cascade deletion
-- when a front is deleted forever, with no extra trigger needed.
CREATE TABLE public.log_entries (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  source_id uuid not null,
  front_id uuid not null,
  title text not null,
  icon text not null,
  happened_at timestamptz not null,
  created_at timestamptz not null default now(),
  recorded_by text default 'web',
  user_id uuid not null,
  constraint log_entries_event_type_check check (event_type = ANY (ARRAY[
    'front_created','front_status_changed','message_added','summary_added',
    'action_created','action_in_progress','action_paused','action_done','action_reopened'
  ])),
  constraint log_entries_title_check check (title ~ '[^[:space:]]'),
  constraint log_entries_front_owner_fk foreign key (front_id, user_id)
    references public.fronts(id, user_id) on delete cascade,
  constraint log_entries_user_id_fkey foreign key (user_id)
    references auth.users(id) on delete restrict
);
COMMENT ON TABLE public.log_entries IS 'Permanent append-only timeline of system events, fed only by triggers on source tables. Never written directly by clients.';
COMMENT ON COLUMN public.log_entries.icon IS 'Icon key fixed at creation time, never recalculated retroactively. Mapped to a visual glyph in frontend code.';

-- (user_id, happened_at desc, id desc) serves the day-grouped, paginated timeline;
-- (front_id) serves the per-Frente filter. event_type filters scan within those, no
-- dedicated index for now.
CREATE INDEX log_entries_user_happened_idx ON public.log_entries(user_id, happened_at desc, id desc);
CREATE INDEX log_entries_front_idx ON public.log_entries(front_id);

ALTER TABLE public.log_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY log_entries_select_owner ON public.log_entries FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));
CREATE POLICY require_aal2 ON public.log_entries AS RESTRICTIVE TO authenticated
  USING ((select auth.jwt()->>'aal') = 'aal2');

-- New tables inherit this project's default ACL, which grants ALL on public tables to
-- anon/authenticated/service_role (see pg_default_acl). Every other owner-scoped table was
-- built with an explicit REVOKE to override that before granting back only what clients need;
-- log_entries follows the same pattern: SELECT only for authenticated, nothing for anon.
REVOKE ALL ON public.log_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.log_entries TO authenticated;

NOTIFY pgrst, 'reload schema';
