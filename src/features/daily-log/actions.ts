"use server";
import { requireUser } from "@/lib/auth/require-user";
import { fetchLogEntries, type DailyLogFilters, type LogEntryRow } from "./queries";

export async function loadMoreLogEntries(offset: number, filters: DailyLogFilters): Promise<{ entries: LogEntryRow[]; error?: string }> {
  const { supabase } = await requireUser();
  const { data, error } = await fetchLogEntries(supabase, filters, offset);
  if (error) return { entries: [], error: "Unable to load more entries." };
  return { entries: data ?? [] };
}
