import { StatusControl } from "@/features/projects/status-control";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
import { SummaryHistory } from "@/features/projects/summary-history";
import { Markdown } from "@/components/markdown/markdown";
import type { Tables } from "@/types/database";
export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
 const {projectId}=await params; const {supabase}=await requireUser();
 if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(projectId)) notFound();
 const {data:project,error}=await supabase.from("projects").select("id,title,project,status,summary,updated_at").eq("id",projectId).maybeSingle();
 if(error) throw new Error("Unable to load this project.");
 if(!project) notFound();
 const entries: Pick<Tables<"project_summary_log">,"id"|"title"|"content"|"created_at"|"updated_at">[]=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await supabase.from("project_summary_log").select("id,title,content,created_at,updated_at").eq("project_id",projectId)
   .order("created_at").order("id").range(offset,offset+499);
  if(error) throw new Error("Unable to load summary history.");
  entries.push(...data); if(data.length<500)break;
 }
 return <><Link className="back-link" href={"/projects?status="+project.status}>← All projects</Link><div className="page-heading"><div><span className={"status-badge "+project.status}>{project.status}</span><h1>{project.title}</h1>{project.project&&<p className="muted">{project.project}</p>}</div></div>
 <StatusControl key={project.updated_at} id={project.id} status={project.status} version={project.updated_at}/><nav className="status-filters" aria-label="Project navigation"><Link href={"/projects/"+projectId} aria-current="page">Summary</Link><Link href={"/projects/"+projectId+"/messages"}>Messages</Link><Link href={"/projects/"+projectId+"/actions"}>Actions</Link></nav>
 <section className="history-entry"><h2>Current summary</h2>{project.summary?<Markdown>{project.summary}</Markdown>:<p className="muted">No current summary.</p>}</section>
 <SummaryHistory projectId={project.id} entries={entries}/></>;
}
