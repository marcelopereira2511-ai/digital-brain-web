import { StatusControl } from "@/features/projects/status-control";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
import { MessageList } from "@/features/messages/message-list";
import { MessageForm, type MessageRow } from "@/features/messages/message-form";
export default async function MessagesPage({params}:{params:Promise<{projectId:string}>}) {
 const {projectId}=await params;const {supabase}=await requireUser();
 if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(projectId))notFound();
 const {data:project,error}=await supabase.from("projects").select("id,title,status,project,updated_at").eq("id",projectId).maybeSingle();
 if(error)throw new Error("Unable to load this project.");if(!project)notFound();
 const messages:MessageRow[]=[];
 for(let offset=0;;offset+=500) {
  const {data,error}=await supabase.from("whatsapp_log").select("id,title,sender,message,sent_at,created_at,updated_at")
   .eq("project_id",projectId).order("sent_at",{ascending:true}).order("created_at",{ascending:true}).order("id",{ascending:true}).range(offset,offset+499);
  if(error)throw new Error("Unable to load messages.");messages.push(...data);if(data.length<500)break;
 }
 return <><Link className="back-link" href={"/projects?status="+project.status}>← All projects</Link>
 <div className="page-heading"><div><span className={"status-badge "+project.status}>{project.status}</span><h1>{project.title}</h1>{project.project&&<p className="muted">{project.project}</p>}</div></div>
 <StatusControl key={project.updated_at} id={project.id} status={project.status} version={project.updated_at}/><nav className="status-filters" aria-label="Project navigation"><Link href={"/projects/"+projectId}>Summary</Link><Link href={"/projects/"+projectId+"/messages"} aria-current="page">Messages</Link><Link href={"/projects/"+projectId+"/actions"}>Actions</Link></nav>
 <div className="page-heading messages-heading"><div><h2>Messages</h2><p className="muted">Oldest first · sending times shown in Lisbon time.</p></div>{project.status!=="archived"&&<a className="secondary" href="#new-message">+ New message</a>}</div>
 <MessageList projectId={project.id} messages={messages}/>
 {project.status==="archived"?<p className="reactivation-note">This project is archived. Its complete message history remains available. Restore the project before adding messages.</p>:<section id="new-message" className="history-entry"><h2>New message</h2><p className="muted">This message belongs to this project.</p>
 {project.status!=="active"&&<p className="reactivation-note">Saving a new message will reactivate this project automatically.</p>}
 <MessageForm projectId={project.id}/></section>}</>;
}
