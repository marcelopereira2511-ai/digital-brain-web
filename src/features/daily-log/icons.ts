// Icon keys mirror the icon column values written by the digital_brain_private.log_* triggers
// (supabase/migrations/20260916120000_daily_log_triggers.sql). Any icon key not listed here
// falls back to a plain bullet in the UI rather than failing to render.
export const EVENT_TYPES = [
  "project_created", "project_status_changed", "message_added", "summary_added",
  "action_created", "action_in_progress", "action_paused", "action_done", "action_reopened",
] as const;

export const EVENT_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "project_created", label: "Project created" },
  { value: "project_status_changed", label: "Project status changed" },
  { value: "message_added", label: "Message added" },
  { value: "summary_added", label: "Summary added" },
  { value: "action_created", label: "Action created" },
  { value: "action_in_progress", label: "Action started" },
  { value: "action_paused", label: "Action paused" },
  { value: "action_done", label: "Action completed" },
  { value: "action_reopened", label: "Action reopened" },
];

export const LOG_ICONS: Record<string, { glyph: string; label: string }> = {
  "project-created": { glyph: "✳", label: "Project created" },
  "status-active": { glyph: "🟢", label: "Became active" },
  "status-paused": { glyph: "🟡", label: "Paused" },
  "status-closed": { glyph: "⚪", label: "Closed" },
  "status-archived": { glyph: "🗄", label: "Archived" },
  "message-added": { glyph: "💬", label: "Message added" },
  "summary-added": { glyph: "📝", label: "Summary added" },
  "action-created": { glyph: "☑", label: "Action created" },
  "action-in-progress": { glyph: "▶", label: "Action started" },
  "action-paused": { glyph: "⏸", label: "Action paused" },
  "action-done": { glyph: "✅", label: "Action completed" },
  "action-reopened": { glyph: "↩", label: "Action reopened" },
};
