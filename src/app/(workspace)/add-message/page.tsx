import { requireUser } from "@/lib/auth/require-user";
import { QuickMessageForm } from "@/features/messages/quick-form";
import type { QuickProject } from "@/features/messages/quick-actions";
export default async function AddMessagePage(){
 const {supabase}=await requireUser();const projects:QuickProject[]=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await supabase.from("projects").select("id,title,project,status").in("status",["active","paused","closed"]).order("title").order("id").range(offset,offset+499);
  if(error)throw new Error("Unable to load projects.");projects.push(...data);if(data.length<500)break;
 }
 return <><div className="page-heading"><div><p className="eyebrow">QUICK CAPTURE</p><h1>Add message</h1><p className="muted">Choose a project, paste a message, and keep going.</p></div></div><QuickMessageForm projects={projects}/></>;
}
