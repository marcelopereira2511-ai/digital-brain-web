"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteMessage } from "./actions";
import { MessageForm, type MessageRow } from "./message-form";
import { formatLisbon } from "@/lib/format/lisbon-time";
function MessageCard({projectId,entry}:{projectId:string;entry:MessageRow}) {
 const [editing,setEditing]=useState(false);
 const [confirm,setConfirm]=useState(false);const [confirmedVersion,setConfirmedVersion]=useState(entry.updated_at);const [error,setError]=useState("");const [pending,startTransition]=useTransition();const router=useRouter();
 return <article className="message-card"><header><div><h3>{entry.title}</h3><strong>{entry.sender}</strong><time dateTime={entry.sent_at}>{formatLisbon(entry.sent_at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}</time></div>{!editing&&!confirm&&<div className="form-buttons"><button className="secondary" onClick={()=>setEditing(true)}>Edit message</button><button className="secondary" onClick={()=>{setConfirmedVersion(entry.updated_at);setConfirm(true);}}>Delete message</button></div>}</header>
 {editing?<MessageForm projectId={projectId} entry={entry} onCancel={()=>setEditing(false)} onSaved={()=>setEditing(false)}/>:<p className="message-content">{entry.message}</p>}
 {confirm&&<section className="delete-confirm" role="alert" aria-label="Confirm message deletion"><p>Permanently delete this message? It cannot be recovered. This does not delete the project, its summary, or its actions.</p><div className="form-buttons"><button className="secondary" disabled={pending} onClick={()=>{setConfirm(false);setError("");}}>Cancel</button><button className="primary danger" disabled={pending} onClick={()=>startTransition(async()=>{try{const result=await deleteMessage(projectId,entry.id,confirmedVersion);if(result.error){setError(result.error);return;}router.refresh();}catch{setError("Unable to connect. Please try again.");}})}>{pending?"Deleting…":"Delete permanently"}</button></div></section>}
 {error&&<p role="alert" className="form-error">{error}</p>}
 </article>;
}
export function MessageList({projectId,messages}:{projectId:string;messages:MessageRow[]}) {
 return messages.length?<section aria-label="Message history">{messages.map(entry=><MessageCard key={entry.id} projectId={projectId} entry={entry}/>)}</section>:<div className="empty-state"><h2>No messages yet.</h2><p className="muted">Register a message below to start this project’s history.</p></div>;
}
