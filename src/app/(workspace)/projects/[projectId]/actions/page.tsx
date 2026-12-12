import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
import { StatusControl } from "@/features/projects/status-control";
import { ActionList,type ActionRow } from "@/features/actions/action-list";
export default async function ActionsPage({params}:{params:Promise<{projectId:string}>}) {
 const {projectId}=await params;const {supabase}=await requireUser();
 if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(projectId))notFound();
 const {data:project,error}=await supabase.from("projects").select("id,title,project,status,updated_at").eq("id",projectId).maybeSingle();
 if(error)throw new Error("Unable to load this project.");if(!project)notFound();
 const actions:ActionRow[]=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await supabase.from("pending_actions").select("id,title,description,status,due_date,created_at,updated_at")
   .eq("project_id",projectId).order("created_at").order("id").range(offset,offset+499);
  if(error)throw new Error("Unable to load actions.");actions.push(...data);if(data.length<500)break;
 }
 return <><Link className="back-link" href={"/projects?status="+project.status}>← All projects</Link>
 <div className="page-heading"><div><span className={"status-badge "+project.status}>{project.status}</span><h1>{project.title}</h1>{project.project&&<p className="muted">{project.project}</p>}</div></div>
 <StatusControl key={project.updated_at} id={project.id} status={project.status} version={project.updated_at}/>
 <nav className="status-filters" aria-label="Project navigation"><Link href={"/projects/"+projectId}>Summary</Link><Link href={"/projects/"+projectId+"/messages"}>Messages</Link><Link href={"/projects/"+projectId+"/actions"} aria-current="page">Actions</Link></nav>
 <div className="page-heading"><div><h2>Actions</h2><p className="muted">Created automatically from messages. Only status can be changed here.</p></div></div>
 <ActionList projectId={projectId} actions={actions}/></>;
}
