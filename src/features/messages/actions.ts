"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/require-user";
import { parseSentAt } from "./date-time";
export type MessageInput={title:string;sender:string;message:string;wallTime:string;offset:string};
export type MessageResult={error?:string;success?:string};
function validate(input:MessageInput) {
 if(typeof input.title!=="string" || !input.title.trim()) return {error:"Enter a title."};
 if(typeof input.sender!=="string" || !input.sender.trim()) return {error:"Enter a sender."};
 if(typeof input.message!=="string" || !input.message.trim()) return {error:"Enter a message."};
 const sentAt=parseSentAt(input.wallTime,input.offset);
 if(!sentAt) return {error:"Enter a valid sent date, time, and UTC offset."};
 return {sentAt};
}
function refreshProject(projectId:string) {
 revalidatePath("/projects");
 revalidatePath("/projects/"+projectId,"layout");
}
export async function createMessage(projectId:string,id:string,input:MessageInput):Promise<MessageResult> {
 const {supabase,userId}=await requireUser();
 const valid=validate(input); if(valid.error)return {error:valid.error};
 if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return {error:"Unable to prepare the message. Reload and try again."};
 try {
  const payload={id,project_id:projectId,title:input.title,sender:input.sender,message:input.message,sent_at:valid.sentAt!};
  const {error}=await supabase.from("whatsapp_log").insert(payload);
  if(error) {
   // A retry after a lost response reuses the same id instead of inserting twice.
   if(error.code==="23505") {
    const {data:existing}=await supabase.from("whatsapp_log").select("id").eq("id",id).eq("project_id",projectId).eq("user_id",userId).eq("title",input.title).eq("sender",input.sender).eq("message",input.message).eq("sent_at",valid.sentAt!).maybeSingle();
    if(!existing) return {error:"This submission may already have been saved with different content. Reload and check before retrying."};
   } else return {error:error.code==="23514"?"This project may be archived or the message is invalid. Review the project before retrying.":"Unable to save this message. Please try again."};
  }
 } catch {return {error:"Unable to connect. Your draft is still here. Retry to check the same submission."};}
 refreshProject(projectId);
 return {success:"Message saved."};
}
export async function editMessage(projectId:string,id:string,version:string,input:MessageInput,preserveSentAt=false):Promise<MessageResult> {
 const {supabase,userId}=await requireUser();
 const valid=validate(input); if(valid.error)return {error:valid.error};
 try {
  const {data,error}=await supabase.from("whatsapp_log").update({title:input.title,sender:input.sender,message:input.message,last_modified_by:"web",...(preserveSentAt?{}:{sent_at:valid.sentAt!})})
   .eq("id",id).eq("project_id",projectId).eq("user_id",userId).eq("updated_at",version).select("id").maybeSingle();
  if(error) return {error:"Unable to update this message. Please try again."};
  if(!data) return {error:"This message changed or is unavailable. Copy your draft, then reload before saving."};
 } catch {return {error:"Unable to connect. Your draft is still here."};}
 refreshProject(projectId);
 return {success:"Message updated."};
}
export async function deleteMessage(projectId:string,id:string,version:string):Promise<MessageResult> {
 const {supabase,userId}=await requireUser();
 try {
  const {data,error}=await supabase.from("whatsapp_log").delete().eq("id",id).eq("project_id",projectId).eq("user_id",userId).eq("updated_at",version).select("id").maybeSingle();
  if(error)return {error:"Unable to delete this message."};
  if(!data)return {error:"This message changed or was deleted. Reload and review it before deleting."};
 }catch{return {error:"Unable to connect. Please try again."};}
 refreshProject(projectId);return {success:"Message deleted permanently."};
}
