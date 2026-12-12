"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Markdown } from "@/components/markdown/markdown";
import { addEntry, changeEntry, removeEntry } from "./history-actions";
import { formatLisbon } from "@/lib/format/lisbon-time";
import type { Tables } from "@/types/database";
type Entry = Pick<Tables<"project_summary_log">,"id"|"title"|"content"|"created_at"|"updated_at">;
function HistoryEntry({projectId, entry}:{projectId:string; entry:Entry}) {
 const router=useRouter();
 const [editing,setEditing]=useState(false);
 const [confirmDelete,setConfirmDelete]=useState(false);
 const [titleDraft,setTitleDraft]=useState(entry.title);
 const [draft,setDraft]=useState(entry.content);
 const [original,setOriginal]=useState(entry.content);
 const [error,setError]=useState("");
 const [pending,startTransition]=useTransition();
 function save() { startTransition(async()=>{
  const result=await changeEntry(projectId,entry.id,entry.updated_at,titleDraft,draft);
  if(result.error) {setError(result.error);return;}
  setEditing(false);setError("");router.refresh();
 });}
 function remove() { startTransition(async()=>{
  const result=await removeEntry(projectId,entry.id,original);
  if(result.error) {setError(result.error);return;}
  setConfirmDelete(false);router.refresh();
 });}
 return <article className="history-entry">
  <header className="history-entry-header"><h3>{entry.title}</h3><time dateTime={entry.created_at}>{formatLisbon(entry.created_at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}</time>
   {!editing && !confirmDelete && <div><button className="secondary" onClick={()=>{setTitleDraft(entry.title);setOriginal(entry.content);setDraft(entry.content);setEditing(true);setError("");}}>Edit</button> <button className="secondary" onClick={()=>{setOriginal(entry.content);setConfirmDelete(true);setError("");}}>Delete</button></div>}
  </header>
  {editing ? <form onSubmit={e=>{e.preventDefault();save();}}>
   <label htmlFor={"entry-title-"+entry.id}>Title</label><input id={"entry-title-"+entry.id} value={titleDraft} onChange={e=>setTitleDraft(e.target.value)} disabled={pending} required/>
   <label htmlFor={"entry-"+entry.id}>Edit entry · Markdown</label>
   <div className="editor-grid"><textarea id={"entry-"+entry.id} value={draft} onChange={e=>setDraft(e.target.value)} disabled={pending}/><section className="preview" aria-label="Entry preview"><Markdown>{draft}</Markdown></section></div>
   <div className="form-buttons"><button type="button" className="secondary" disabled={pending} onClick={()=>{setEditing(false);setError("");}}>Cancel</button><button className="primary" disabled={pending}>{pending?"Saving…":"Save entry"}</button></div>
  </form> : entry.content ? <Markdown>{entry.content}</Markdown> : <p className="muted">Empty entry.</p>}
  {confirmDelete && <section className="delete-confirm" role="alert" aria-label="Confirm deletion"><p>Delete this entry? This cannot be undone.</p><div className="form-buttons"><button className="secondary" disabled={pending} onClick={()=>{setConfirmDelete(false);setError("");}}>Cancel</button><button className="primary danger" disabled={pending} onClick={remove}>{pending?"Deleting…":"Delete entry"}</button></div></section>}
  {error && <p role="alert" className="form-error">{error}</p>}
 </article>;
}
export function SummaryHistory({projectId,entries}:{projectId:string;entries:Entry[]}) {
 const router=useRouter();
 const [title,setTitle]=useState("");
 const [draft,setDraft]=useState("");
 const [feedback,setFeedback]=useState("");
 const [pending,startTransition]=useTransition();
 return <section><h2>Summary history</h2><p className="muted">Oldest first. Each entry keeps its original creation date.</p>
  {entries.length?entries.map(entry=><HistoryEntry key={entry.id} projectId={projectId} entry={entry}/>):<p className="empty-state">No summary entries yet.</p>}
  <form className="history-entry" onSubmit={e=>{e.preventDefault();startTransition(async()=>{
   const result=await addEntry(projectId,title,draft);setFeedback(result.error||result.success||"");
   if(!result.error){setTitle("");setDraft("");router.refresh();}
  });}}>
   <h2>New entry</h2><label htmlFor="new-summary-title">Title</label><input id="new-summary-title" value={title} onChange={e=>setTitle(e.target.value)} disabled={pending} required/>
   <div className="editor-grid"><div><label htmlFor="new-summary">Content · Markdown</label><textarea id="new-summary" value={draft} onChange={e=>setDraft(e.target.value)} disabled={pending} placeholder="Add context, decisions, or notes…"/></div><section className="preview" aria-label="New entry preview"><p className="eyebrow">PREVIEW</p><Markdown>{draft}</Markdown></section></div>
   <div className="form-buttons"><p role="status">{feedback}</p><button className="primary" disabled={pending}>{pending?"Adding…":"Add entry"}</button></div>
  </form>
 </section>;
}
