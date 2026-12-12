"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/require-user";
import { createMessage, type MessageInput, type MessageResult } from "./actions";
export type QuickProject={id:string;title:string;project:string|null;status:string};
export async function createAndSelectProject(id:string,title:string,project:string):Promise<{error?:string;project?:QuickProject}> {
 const {supabase,userId}=await requireUser();
 if(typeof title!=="string"||!title.trim())return {error:"Enter a project title."};
 if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return {error:"Unable to prepare this project. Reload and try again."};
 const projectValue=typeof project==="string"&&project.trim()?project:null;
 try {
  const {data,error}=await supabase.from("projects").insert({id,title,project:projectValue}).select("id,title,project,status").single();
  if(error){
   if(error.code==="23505"){
    const {data:existing}=await supabase.from("projects").select("id,title,project,status").eq("id",id).eq("user_id",userId).maybeSingle();
    if(existing&&existing.title===title&&existing.project===projectValue){revalidatePath("/add-message");revalidatePath("/projects");return {project:existing};}
   }
   return {error:"Unable to create this project. Please try again."};
  }
  revalidatePath("/add-message");revalidatePath("/projects");return {project:data};
 }catch{return {error:"Unable to connect. Your draft is still here."};}
}
export async function saveQuickMessage(projectId:string,id:string,input:MessageInput):Promise<MessageResult&{project?:QuickProject}> {
 // Uses exactly the same INSERT as the form inside a project, including the existing trigger.
 const result=await createMessage(projectId,id,input);
 if(result.error)return result;
 revalidatePath("/add-message");
 const {supabase}=await requireUser();
 try {
  const {data}=await supabase.from("projects").select("id,title,project,status").eq("id",projectId).maybeSingle();
  return {...result,project:data??undefined};
 }catch{return result;} // The message was saved; do not falsely report an INSERT failure.
}
