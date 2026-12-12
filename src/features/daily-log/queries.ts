import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type LogEntryRow = Pick<Tables<"log_entries">,
  "id" | "event_type" | "source_id" | "project_id" | "title" | "icon" | "happened_at" | "recorded_by">;

export type DailyLogFilters = { projectId?: string; eventType?: string; from?: string; to?: string };

const PAGE_SIZE = 30;

function nextDayIso(date: string): string {
  const next = new Date(date + "T00:00:00.000Z");
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

export function fetchLogEntries(supabase: SupabaseClient, filters: DailyLogFilters, offset: number) {
  let query = supabase.from("log_entries")
    .select("id,event_type,source_id,project_id,title,icon,happened_at,recorded_by", { count: "exact" })
    .order("happened_at", { ascending: false }).order("id", { ascending: false })
    .range(offset, offset + PAGE_SIZE - 1);
  if (filters.projectId) query = query.eq("project_id", filters.projectId);
  if (filters.eventType) query = query.eq("event_type", filters.eventType);
  if (filters.from) query = query.gte("happened_at", filters.from + "T00:00:00.000Z");
  if (filters.to) query = query.lt("happened_at", nextDayIso(filters.to));
  return query;
}
