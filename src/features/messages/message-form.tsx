"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createMessage, editMessage } from "./actions";
import { localDateFields, parseSentAt } from "./date-time";
import type { Tables } from "@/types/database";
export type MessageRow=Pick<Tables<"whatsapp_log">,"id"|"title"|"sender"|"message"|"sent_at"|"created_at"|"updated_at">;
export function MessageForm({projectId,entry,onCancel,onSaved}:{projectId:string;entry?:MessageRow;onCancel?:()=>void;onSaved?:()=>void}) {
 const router=useRouter();
 const [title,setTitle]=useState(entry?.title??"");
 const [sender,setSender]=useState(entry?.sender??"");
 const [message,setMessage]=useState(entry?.message??"");
 const [fields,setFields]=useState(()=>entry?localDateFields(entry.sent_at):{wallTime:"",offset:"+00:00"});
 const [initialTime]=useState(fields);
 const [version]=useState(entry?.updated_at??"");
 const [submissionId,setSubmissionId]=useState("");
 const [error,setError]=useState("");
 const [success,setSuccess]=useState("");
 const [pending,startTransition]=useTransition();
 const prefix=entry?"edit-"+entry.id:"new";
 return <form className="message-form" noValidate onSubmit={e=>{
  e.preventDefault();if(pending)return;
  setSuccess("");
  if(!title.trim()){setError("Enter a title.");return;}
  if(!sender.trim()){setError("Enter a sender.");return;}
  if(!message.trim()){setError("Enter a message.");return;}
  if(!parseSentAt(fields.wallTime,fields.offset)){setError("Enter a valid sent date, time, and UTC offset.");return;}
  setError("");
  const id=submissionId||crypto.randomUUID();setSubmissionId(id);
  startTransition(async()=>{
   try {
    const input={title,sender,message,...fields};
    const result=entry?await editMessage(projectId,entry.id,version,input,fields.wallTime===initialTime.wallTime && fields.offset===initialTime.offset):await createMessage(projectId,id,input);
    if(result.error){setError(result.error);return;}
    setSuccess(result.success??"Saved.");
    if(!entry){setTitle("");setMessage("");setFields({wallTime:"",offset:fields.offset});setSubmissionId("");}
    router.refresh();onSaved?.();
   } catch {setError("Unable to connect. Your draft is still here. Please try again.");}
  });
 }}>
 <fieldset disabled={pending}>
 <label htmlFor={prefix+"-title"}>Title</label><input id={prefix+"-title"} value={title} onChange={e=>setTitle(e.target.value)} required autoComplete="off"/>
 <label htmlFor={prefix+"-sender"}>Sender</label><input id={prefix+"-sender"} value={sender} onChange={e=>setSender(e.target.value)} required autoComplete="off"/>
 <label htmlFor={prefix+"-text"}>Message</label><textarea id={prefix+"-text"} value={message} onChange={e=>setMessage(e.target.value)} required placeholder="Enter the original message…"/>
 <div className="message-date-fields"><div><label htmlFor={prefix+"-sent"}>Sent at</label><input id={prefix+"-sent"} type="datetime-local" step="0.001" value={fields.wallTime} required onChange={e=>setFields({...fields,wallTime:e.target.value})}/></div>
 <div><label htmlFor={prefix+"-offset"}>UTC offset</label><input id={prefix+"-offset"} value={fields.offset} onChange={e=>setFields({...fields,offset:e.target.value})} placeholder="+02:00" required/></div></div>
 <div className="form-buttons">{onCancel && <button type="button" className="secondary" disabled={pending} onClick={onCancel}>Cancel</button>}<p role="status">{success}</p><p role="alert" className="form-error">{error}</p><button className="primary" disabled={pending}>{pending?"Saving…":entry?"Save changes":"Save message"}</button></div>
 </fieldset></form>;
}
