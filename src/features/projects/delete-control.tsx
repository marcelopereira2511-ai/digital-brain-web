"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { previewProjectDeletion, deleteProjectForever, type DeletePreview } from "./delete-actions";
export function DeleteProjectControl({id}:{id:string}) {
 const router=useRouter();const [preview,setPreview]=useState<DeletePreview|null>(null);const [confirmation,setConfirmation]=useState("");const [error,setError]=useState("");const [pending,startTransition]=useTransition();
 return <section className="project-delete-control">
 {!preview?<button className="secondary danger" disabled={pending} onClick={()=>startTransition(async()=>{try{const result=await previewProjectDeletion(id);setError(result.error??"");setPreview(result.preview??null);}catch{setError("Unable to load the confirmation.");}})}>{pending?"Loading contents…":"Delete forever"}</button>:
 <section className="delete-confirm" role="alert" aria-label="Confirm permanent project deletion"><h3>Delete {preview.title} forever?</h3><p>This is irreversible. The project and all of the following will be permanently deleted, with no recovery history:</p>
 <ul><li>Messages: {preview.counts.messages}</li><li>Summary history entries: {preview.counts.summaries}, plus the current summary</li><li>Actions: {preview.counts.actions} (pending or in progress: {preview.counts.open_actions})</li></ul>
 <label htmlFor={"delete-"+id}>Type DELETE to confirm</label><input id={"delete-"+id} value={confirmation} onChange={e=>setConfirmation(e.target.value)} autoComplete="off" disabled={pending}/>
 <div className="form-buttons"><button className="secondary" disabled={pending} onClick={()=>{setPreview(null);setConfirmation("");setError("");}}>Cancel</button><button className="primary danger" disabled={pending||confirmation!=="DELETE"} onClick={()=>startTransition(async()=>{try{const result=await deleteProjectForever(id,preview,confirmation);if(result.error){setError(result.error);return;}setPreview(null);router.refresh();}catch{setError("Unable to connect. Refresh to check the current state.");}})}>{pending?"Deleting…":"Delete permanently"}</button></div></section>}
 {error&&<p className="form-error" role="alert">{error}</p>}</section>;
}
