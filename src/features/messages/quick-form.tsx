"use client";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { localDateFields, parseSentAt } from "./date-time";
import { createAndSelectProject, saveQuickMessage, type QuickProject } from "./quick-actions";
export function QuickMessageForm({projects}:{projects:QuickProject[]}) {
 const router=useRouter();
 const textRef=useRef<HTMLTextAreaElement>(null);
 const [projectId,setProjectId]=useState("");
 const [createdProject,setCreatedProject]=useState<QuickProject|null>(null);
 const [creating,setCreating]=useState(false);
 const [title,setTitle]=useState("");
 const [milestone,setMilestone]=useState("");
 const [projectSubmission,setProjectSubmission]=useState("");
 const [projectError,setProjectError]=useState("");
 const [msgTitle,setMsgTitle]=useState("");
 const [sender,setSender]=useState("");
 const [message,setMessage]=useState("");
 const [fields,setFields]=useState({wallTime:"",offset:"+00:00"});
 const [submissionId,setSubmissionId]=useState("");
 const [error,setError]=useState("");
 const [saved,setSaved]=useState<{id:string;title:string;status?:string}|null>(null);
 const [pending,startTransition]=useTransition();
 const options=createdProject&&!projects.some(f=>f.id===createdProject.id)?[...projects,createdProject]:projects;
 const selected=options.find(f=>f.id===projectId);
 return <div className="quick-entry">
 <section className="form-card quick-project-selector">
 <label htmlFor="quick-project">Project</label>
 <select id="quick-project" value={creating?"__new__":projectId} disabled={pending} onChange={e=>{
  if(e.target.value==="__new__"){setCreating(true);setProjectError("");}else{setProjectId(e.target.value);setCreating(false);}
 }}>
 <option value="">Select a project</option>
 {options.map(f=><option key={f.id} value={f.id}>{f.title} ({f.status}){f.project?" · "+f.project:""}</option>)}
 <option value="__new__">+ Create a new project</option>
 </select>
 {!projects.length&&!createdProject&&<p className="muted">No available projects. Create one here to get started.</p>}
 {creating&&<form className="inline-project-form" noValidate onSubmit={e=>{
   e.preventDefault();if(pending)return;
   if(!title.trim()){setProjectError("Enter a project title.");return;}
   const id=projectSubmission||crypto.randomUUID();setProjectSubmission(id);setProjectError("");
   startTransition(async()=>{try{
    const result=await createAndSelectProject(id,title,milestone);
    if(result.error||!result.project){setProjectError(result.error??"Unable to create this project.");return;}
    setCreatedProject(result.project);setProjectId(result.project.id);setCreating(false);setTitle("");setMilestone("");setProjectSubmission("");
    router.refresh();
   }catch{setProjectError("Unable to connect. Your draft is still here.");}});
 }}>
 <fieldset disabled={pending}><label htmlFor="quick-title">Project title</label><input id="quick-title" value={title} onChange={e=>setTitle(e.target.value)} required/>
 <label htmlFor="quick-milestone">Milestone note (optional)</label><input id="quick-milestone" value={milestone} onChange={e=>setMilestone(e.target.value)}/>
 <p role="alert" className="form-error">{projectError}</p><div className="form-buttons"><button type="button" className="secondary" onClick={()=>setCreating(false)}>Cancel</button><button className="primary">{pending?"Creating…":"Create and select project"}</button></div></fieldset>
 </form>}
 </section>
 <form className="history-entry message-form" noValidate onSubmit={e=>{
  e.preventDefault();if(pending)return;
  if(creating||!projectId){setError("Select a project or finish creating one.");return;}
  if(!msgTitle.trim()){setError("Enter a title.");return;}
  if(!sender.trim()){setError("Enter a sender.");return;}
  if(!message.trim()){setError("Enter a message.");return;}
  if(!parseSentAt(fields.wallTime,fields.offset)){setError("Enter a valid sent date, time, and UTC offset.");return;}
  const id=submissionId||crypto.randomUUID();setSubmissionId(id);setError("");
  const destination=selected?.title??"the selected project";
  startTransition(async()=>{try{
   const result=await saveQuickMessage(projectId,id,{title:msgTitle,sender,message,...fields});
   if(result.error){setError(result.error);return;}
   setSaved({id:projectId,title:result.project?.title??destination,status:result.project?.status});
   setMsgTitle("");setMessage("");setSender("");setFields({wallTime:"",offset:"+00:00"});setProjectId("");setSubmissionId("");setCreatedProject(null);
   router.refresh();
   requestAnimationFrame(()=>textRef.current?.focus());
  }catch{setError("Unable to connect. Your draft is still here. Please try again.");}});
 }}>
 <fieldset disabled={pending}>
 <label htmlFor="quick-msg-title">Title</label><input id="quick-msg-title" value={msgTitle} onChange={e=>setMsgTitle(e.target.value)} autoComplete="off" required/>
 <label htmlFor="quick-message">Message</label><textarea ref={textRef} id="quick-message" value={message} onChange={e=>setMessage(e.target.value)} placeholder="Paste the original message…" required/>
 <label htmlFor="quick-sender">Sender</label><input id="quick-sender" value={sender} onChange={e=>setSender(e.target.value)} autoComplete="off" required/>
 <div className="message-date-fields"><div><label htmlFor="quick-sent">Sent at</label><input id="quick-sent" type="datetime-local" step="0.001" value={fields.wallTime} onChange={e=>setFields({...fields,wallTime:e.target.value})} required/></div>
 <div><label htmlFor="quick-offset">UTC offset</label><input id="quick-offset" value={fields.offset} onChange={e=>setFields({...fields,offset:e.target.value})} placeholder="+02:00" required/></div></div>
 <p className="muted">Enter the actual sending time and its UTC offset (for example +02:00).</p>
 <button className="secondary" type="button" onClick={()=>setFields(localDateFields(new Date().toISOString()))}>Use current local time</button>
 <div className="form-buttons"><p role="alert" className="form-error">{error}</p><button className="primary" disabled={creating}>{pending?"Saving…":"Save message"}</button></div>
 </fieldset></form>
 {saved&&<div role="status" className="quick-success">Message saved to <strong>{saved.title}</strong>. {saved.status?`Current status: ${saved.status}.`:"Status could not be refreshed."} <Link href={"/projects/"+saved.id+"/messages"}>View this project’s messages</Link></div>}
 </div>;
}
