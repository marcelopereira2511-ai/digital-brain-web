"use client";
import { useState,useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Tables } from "@/types/database";
import { changeActionStatus } from "./actions";
export type ActionRow=Pick<Tables<"pending_actions">,"id"|"title"|"description"|"status"|"due_date"|"created_at"|"updated_at">;
function ActionCard({projectId,action}:{projectId:string;action:ActionRow}) {
 const router=useRouter();const [error,setError]=useState("");const [feedback,setFeedback]=useState("");const [pending,startTransition]=useTransition();
 const next=action.status==="pending"?"in_progress":action.status==="in_progress"?"done":"pending";
 const label=action.status==="pending"?"Start action":action.status==="in_progress"?"Mark done":"Reopen action";
 return <article className="history-entry action-card"><header className="history-entry-header"><h3>{action.title}</h3><span className={"status-badge "+action.status}>{action.status.replace("_"," ")}</span></header>
 {action.description?<p className="message-content">{action.description}</p>:<p className="muted">No description.</p>}
 <p className="muted">{action.due_date?<>Due: <time dateTime={action.due_date}>{action.due_date}</time></>:"No due date."}</p>
 <button className="secondary" disabled={pending} onClick={()=>{setError("");setFeedback("");startTransition(async()=>{try{const result=await changeActionStatus(projectId,action.id,action.updated_at,action.status,next);if(result.error){setError(result.error);router.refresh();return;}setFeedback(result.success??"");router.refresh();}catch{setError("Unable to connect. Refresh to check the current status.");}});}}>{pending?"Saving…":label}</button>
 {error&&<div role="alert" className="form-error"><p>{error}</p><button className="secondary" onClick={()=>router.refresh()}>Refresh actions</button></div>}
 {feedback&&<p role="status">{feedback}</p>}</article>;
}
export function ActionList({projectId,actions}:{projectId:string;actions:ActionRow[]}) {
 if(!actions.length)return <section className="empty-state"><h2>No actions yet.</h2><p className="muted">Actions are created automatically when you register a message in this project.</p></section>;
 const open=actions.filter(a=>a.status!=="done");const done=actions.filter(a=>a.status==="done");
 return <><section aria-label="Open actions"><h2>Open ({open.length})</h2>{open.length?open.map(a=><ActionCard key={a.id} projectId={projectId} action={a}/>):<p className="muted">No open actions.</p>}</section><section aria-label="Completed actions"><h2>Done ({done.length})</h2>{done.length?done.map(a=><ActionCard key={a.id} projectId={projectId} action={a}/>):<p className="muted">No completed actions yet.</p>}</section></>;
}
