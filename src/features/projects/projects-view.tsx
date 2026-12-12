"use client";
import { useState } from "react";
import Link from "next/link";
import { DeleteProjectControl } from "./delete-control";
import { ProjectsGraphView, type GraphProject } from "./graph-view";
import { formatLisbon } from "@/lib/format/lisbon-time";

export type ProjectCard = { id: string; title: string; project: string | null; status: string; created_at: string };

export function ProjectsView({ status, page, count, projects, graphProjects }: {
  status: string; page: number; count: number; projects: ProjectCard[]; graphProjects: GraphProject[];
}) {
  const [view, setView] = useState<"list" | "graph">("list");

  return <>
    <div className="view-toggle">
      <button type="button" className="secondary" aria-pressed={view === "graph"} onClick={() => setView(v => v === "list" ? "graph" : "list")}>
        {view === "list" ? "Graph View" : "List View"}
      </button>
    </div>
    {view === "graph" ? <ProjectsGraphView projects={graphProjects} /> : <>
      {projects.length ? <div className="project-grid">{projects.map(project => <article className="project-card" key={project.id}>
        <Link href={"/projects/" + project.id}>
          <span className={"status-badge " + project.status}>{project.status}</span>
          <h2>{project.title}</h2>
          <p className="muted">{project.project || "No project"}</p>
          <p className="muted">Created <time dateTime={project.created_at}>{formatLisbon(project.created_at, { day: "numeric", month: "short", year: "numeric" })}</time></p>
          <span className="open-project">Open project ↗</span>
        </Link>
        {status === "archived" && <DeleteProjectControl id={project.id} />}
      </article>)}</div> :
        <div className="empty-state">
          <h2>{page > 1 ? "No projects on this page." : "No " + status + " projects yet."}</h2>
          <p className="muted">{status === "active" ? "Create a project to start collecting context." : "Projects with this status will appear here."}</p>
          <Link href={page > 1 ? "/projects?status=" + status : "/projects/new"} className="secondary">{page > 1 ? "Back to first page" : "Create a project"}</Link>
        </div>}
      <nav className="pagination" aria-label="Pagination">
        {page > 1 && <Link className="secondary" href={`/projects?status=${status}&page=${page - 1}`}>Previous</Link>}
        {count > page * 30 && <Link className="secondary" href={`/projects?status=${status}&page=${page + 1}`}>Next</Link>}
      </nav>
    </>}
  </>;
}
