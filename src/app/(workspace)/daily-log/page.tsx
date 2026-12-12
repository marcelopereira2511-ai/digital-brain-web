import Link from "next/link";
import { requireUser } from "@/lib/auth/require-user";
import { DailyLogTimeline } from "@/features/daily-log/timeline";
import { EVENT_TYPE_OPTIONS, EVENT_TYPES } from "@/features/daily-log/icons";
import { fetchLogEntries, type DailyLogFilters } from "@/features/daily-log/queries";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export default async function DailyLogPage({ searchParams }: { searchParams: Promise<{ project?: string; type?: string; from?: string; to?: string }> }) {
  const { project: rawProject, type: rawType, from: rawFrom, to: rawTo } = await searchParams;
  const { supabase } = await requireUser();

  const projectId = rawProject && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(rawProject) ? rawProject : "";
  const eventType = rawType && (EVENT_TYPES as readonly string[]).includes(rawType) ? rawType : "";
  const from = rawFrom && DATE_PATTERN.test(rawFrom) ? rawFrom : "";
  const to = rawTo && DATE_PATTERN.test(rawTo) ? rawTo : "";
  const filters: DailyLogFilters = { projectId, eventType, from, to };

  const projects: { id: string; title: string }[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from("projects").select("id,title").order("title").order("id").range(offset, offset + 499);
    if (error) throw new Error("Unable to load projects.");
    projects.push(...data); if (data.length < 500) break;
  }
  const projectTitles = Object.fromEntries(projects.map(p => [p.id, p.title]));

  const { data: entries, error, count } = await fetchLogEntries(supabase, filters, 0);
  if (error) throw new Error("Unable to load the daily log.");

  const hasFilters = Boolean(projectId || eventType || from || to);

  return <>
    <div className="page-heading"><div><p className="eyebrow">ACTIVITY</p><h1>Daily Log</h1><p className="muted">Everything that happened, across every project.</p></div></div>
    <form className="log-filters" method="get">
      <div><label htmlFor="log-project">Project</label>
        <select id="log-project" name="project" defaultValue={projectId}>
          <option value="">All projects</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      </div>
      <div><label htmlFor="log-type">Event type</label>
        <select id="log-type" name="type" defaultValue={eventType}>
          <option value="">All types</option>
          {EVENT_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div><label htmlFor="log-from">From</label><input id="log-from" type="date" name="from" defaultValue={from} /></div>
      <div><label htmlFor="log-to">To</label><input id="log-to" type="date" name="to" defaultValue={to} /></div>
      <div className="log-filters-buttons form-buttons"><button className="secondary">Apply filters</button>{hasFilters && <Link className="secondary" href="/daily-log">Clear</Link>}</div>
    </form>
    <p className="result-count">{count ?? 0} {(count ?? 0) === 1 ? "entry" : "entries"}</p>
    <DailyLogTimeline initialEntries={entries ?? []} initialCount={count ?? 0} filters={filters} projectTitles={projectTitles} />
  </>;
}
