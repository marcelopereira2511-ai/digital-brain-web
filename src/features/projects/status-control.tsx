"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeProjectStatus } from "./actions";
export function StatusControl({id,status,version}:{id:string;status:string;version:string}) {
 const router=useRouter();const [next,setNext]=useState(status==="archived"?"active":status);const [error,setError]=useState("");const [archive,setArchive]=useState(false);const [pending,startTransition]=useTransition();
 function save(target:string){startTransition(async()=>{try{const result=await changeProjectStatus(id,version,target);if(result.error){setError(result.error);return;}setError("");setArchive(false);router.refresh();}catch{setError("Unable to connect. Please try again.");}});}
 return <section className="project-status-control" aria-label="Change project status"><div className="form-buttons"><label htmlFor="project-status">{status==="archived"?"Restore as":"Project status"}</label><select id="project-status" value={next} disabled={pending} onChange={e=>setNext(e.target.value)}>{["active","paused","closed"].map(s=><option key={s} value={s}>{s[0].toUpperCase()+s.slice(1)}</option>)}</select><button className="secondary" disabled={pending||next===status} onClick={()=>save(next)}>{pending?"Saving…":status==="archived"?"Restore project":"Save status"}</button>{status!=="archived"&&<button className="secondary" disabled={pending} onClick={()=>setArchive(true)}>Archive</button>}</div>
 {archive&&<section className="delete-confirm" role="alert"><p>Archive this project? Its messages, summary history and actions will be kept. You can find it in Archived and restore it later.</p><div className="form-buttons"><button className="secondary" disabled={pending} onClick={()=>setArchive(false)}>Cancel</button><button className="primary" disabled={pending} onClick={()=>save("archived")}>Archive project</button></div></section>}
 {error&&<p role="alert" className="form-error">{error}</p>}</section>;
}
