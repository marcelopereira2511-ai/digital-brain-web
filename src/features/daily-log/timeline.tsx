"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { loadMoreLogEntries } from "./actions";
import { LOG_ICONS } from "./icons";
import type { DailyLogFilters, LogEntryRow } from "./queries";
import { formatLisbon, lisbonDayKey } from "@/lib/format/lisbon-time";

function dayKey(iso: string) {
  return lisbonDayKey(iso);
}
function dayLabel(iso: string) {
  return formatLisbon(iso, { day: "numeric", month: "long", year: "numeric" });
}
function timeLabel(iso: string) {
  return formatLisbon(iso, { hour: "2-digit", minute: "2-digit", hour12: false });
}
function eventHref(entry: LogEntryRow): string {
  const base = "/projects/" + entry.project_id;
  if (entry.event_type === "message_added") return base + "/messages";
  if (entry.event_type.startsWith("action_")) return base + "/actions";
  return base;
}
function groupByDay(entries: LogEntryRow[]) {
  const groups: { key: string; label: string; entries: LogEntryRow[] }[] = [];
  for (const entry of entries) {
    const key = dayKey(entry.happened_at);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.entries.push(entry);
    else groups.push({ key, label: dayLabel(entry.happened_at), entries: [entry] });
  }
  return groups;
}

export function DailyLogTimeline({ initialEntries, initialCount, filters, projectTitles }: {
  initialEntries: LogEntryRow[]; initialCount: number; filters: DailyLogFilters; projectTitles: Record<string, string>;
}) {
  const [entries, setEntries] = useState(initialEntries);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const sentinelRef = useRef<HTMLDivElement>(null);
  const hasMore = entries.length < initialCount;

  function loadMore() {
    if (pending || !hasMore) return;
    startTransition(async () => {
      try {
        const result = await loadMoreLogEntries(entries.length, filters);
        if (result.error) { setError(result.error); return; }
        setError("");
        setEntries(prev => [...prev, ...result.entries]);
      } catch { setError("Unable to connect. Try loading more again."); }
    });
  }

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore) return;
    const observer = new IntersectionObserver(observed => { if (observed[0]?.isIntersecting) loadMore(); }, { rootMargin: "400px" });
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries.length, hasMore]);

  if (!entries.length) return <div className="empty-state"><h2>No log entries yet.</h2><p className="muted">Activity across your projects will appear here as it happens.</p></div>;

  return <>
    {groupByDay(entries).map(group => <section key={group.key} className="log-day" aria-label={group.label}>
      <h2 className="log-day-heading">{group.label}</h2>
      <ol className="log-entries">
        {group.entries.map(entry => {
          const icon = LOG_ICONS[entry.icon] ?? { glyph: "•", label: entry.event_type.replace(/_/g, " ") };
          return <li key={entry.id}>
            <Link href={eventHref(entry)} className="log-entry-link">
              <span className="log-entry-icon" role="img" aria-label={icon.label}>{icon.glyph}</span>
              <span className="log-entry-body">
                <span className="log-entry-title">{entry.title}</span>
                <span className="muted log-entry-meta">{projectTitles[entry.project_id] ?? "Unknown project"} · <time dateTime={entry.happened_at}>{timeLabel(entry.happened_at)}</time></span>
              </span>
            </Link>
          </li>;
        })}
      </ol>
    </section>)}
    {error && <div role="alert" className="form-error"><p>{error}</p><button className="secondary" onClick={loadMore}>Try again</button></div>}
    {hasMore && <div ref={sentinelRef} className="log-load-more"><button className="secondary" disabled={pending} onClick={loadMore}>{pending ? "Loading…" : "Load more"}</button></div>}
  </>;
}
