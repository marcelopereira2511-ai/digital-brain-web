import Link from "next/link";
import { requireUser } from "@/lib/auth/require-user";
import { formatLisbon } from "@/lib/format/lisbon-time";

export default async function PlaybooksPage() {
  const { supabase } = await requireUser();
  const { data: playbooks, error } = await supabase.from("playbooks")
    .select("id,title,summary,updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error("Unable to load playbooks.");

  return <>
    <div className="page-heading"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>Playbooks</h1><p className="muted">Reusable reference text, independent of any project.</p></div></div>
    {playbooks?.length ? <div className="project-grid">{playbooks.map(playbook => <article className="project-card" key={playbook.id}>
      <Link href={"/playbooks/" + playbook.id}>
        <h2>{playbook.title}</h2>
        <p className="muted">{playbook.summary}</p>
        <p className="muted">Updated <time dateTime={playbook.updated_at}>{formatLisbon(playbook.updated_at, { day: "numeric", month: "short", year: "numeric" })}</time></p>
        <span className="open-project">Open playbook ↗</span>
      </Link>
    </article>)}</div> :
      <div className="empty-state">
        <h2>No playbooks yet.</h2>
        <p className="muted">Playbooks are created through the MCP connection, not from this page.</p>
      </div>}
  </>;
}
