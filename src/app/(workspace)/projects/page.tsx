import Link from "next/link";
import { requireUser } from "@/lib/auth/require-user";
import { ProjectsView } from "@/features/projects/projects-view";
import type { GraphProject } from "@/features/projects/graph-view";
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const { status: rawStatus, page: rawPage } = await searchParams;
  const status = ["active", "paused", "closed", "archived"].includes(rawStatus ?? "") ? rawStatus! : "active";
  const page = Math.min(100000, Math.max(1, Number.parseInt(rawPage ?? "1", 10) || 1));
  const { supabase } = await requireUser();
  const { data: projects, error, count } = await supabase.from("projects")
    .select("id,title,project,status,created_at", { count: "exact" }).eq("status", status)
    .order("updated_at", { ascending: false }).order("id")
    .range((page - 1) * 30, page * 30 - 1);
  if (error) throw new Error("Unable to load projects.");

  // Graph View shows every project in the selected status at once, not just this page's
  // 30 -- a scatter of a handful of nodes at a time would defeat the point of the view.
  const graphProjects: GraphProject[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error: graphError } = await supabase.from("projects").select("id,title,status").eq("status", status).range(offset, offset + 999);
    if (graphError) throw new Error("Unable to load projects.");
    graphProjects.push(...data);
    if (data.length < 1000) break;
  }

  return <>
    <div className="page-heading"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>Projects</h1><p className="muted">A place for every thread of work.</p></div><Link className="primary" href="/projects/new">+ New project</Link></div>
    <nav className="status-filters" aria-label="Filter projects by status">{["active", "paused", "closed", "archived"].map(s => <Link key={s} href={"/projects?status=" + s} aria-current={s === status ? "page" : undefined}>{s[0].toUpperCase() + s.slice(1)}</Link>)}</nav>
    <p className="result-count">{count ?? 0} {status} {(count ?? 0) === 1 ? "project" : "projects"}</p>
    <ProjectsView status={status} page={page} count={count ?? 0} projects={projects ?? []} graphProjects={graphProjects} />
  </>;
}
