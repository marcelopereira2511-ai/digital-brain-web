"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/require-user";
export type DeletePreview={title:string;version:string;counts:{messages:number;summaries:number;actions:number;open_actions:number}};
export async function previewProjectDeletion(id:string):Promise<{error?:string;preview?:DeletePreview}> {
 const {supabase}=await requireUser();
 try {
  const {data:project,error}=await supabase.from("projects").select("title,status,updated_at").eq("id",id).maybeSingle();
  if(error||!project||project.status!=="archived")return {error:"This project is unavailable or is no longer archived."};
  const counts=await Promise.all([
   supabase.from("whatsapp_log").select("id",{count:"exact",head:true}).eq("project_id",id),
   supabase.from("project_summary_log").select("id",{count:"exact",head:true}).eq("project_id",id),
   supabase.from("pending_actions").select("id",{count:"exact",head:true}).eq("project_id",id),
   supabase.from("pending_actions").select("id",{count:"exact",head:true}).eq("project_id",id).in("status",["pending","in_progress"])
  ]);
  if(counts.some(c=>c.error||c.count===null))return {error:"Unable to count this project's contents. Nothing was deleted."};
  return {preview:{title:project.title,version:project.updated_at,counts:{messages:counts[0].count!,summaries:counts[1].count!,actions:counts[2].count!,open_actions:counts[3].count!}}};
 }catch{return {error:"Unable to connect. Nothing was deleted."};}
}
export async function deleteProjectForever(id:string,preview:DeletePreview,confirmation:string):Promise<{error?:string;success?:boolean}> {
 const {supabase}=await requireUser();
 if(confirmation!=="DELETE")return {error:"Type DELETE to confirm."};
 try{
  const {data,error}=await supabase.rpc("delete_archived_project",{p_project_id:id,p_version:preview.version,p_counts:preview.counts,p_confirmation:confirmation});
  if(error)return {error:error.code==="40001"?"This project changed. Cancel and open a new confirmation.":"Unable to delete this project. It must still be archived. Cancel and refresh before trying again."};
  if(!data)return {error:"This project is unavailable. Refresh to check its current state."};
 }catch{return {error:"Connection interrupted. Refresh to check whether deletion completed before trying again."};}
 revalidatePath("/projects","layout");revalidatePath("/add-message");return {success:true};
}
