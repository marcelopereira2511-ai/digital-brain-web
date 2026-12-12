"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/require-user";
export type HistoryResult = { error?: string; success?: string };
export async function addEntry(projectId: string, title: string, content: string): Promise<HistoryResult> {
 const { supabase } = await requireUser();
 if(!title.trim()) return {error:"Enter a title."};
 try {
  const { error } = await supabase.from("project_summary_log").insert({project_id:projectId,title,content});
  if(error) return {error:"Unable to add this entry. Please try again."};
 } catch { return {error:"Unable to connect. Your draft is still here."}; }
 revalidatePath("/projects/"+projectId); revalidatePath("/projects");
 return {success:"Entry added."};
}
export async function changeEntry(projectId: string, id: string, version: string, title: string, content: string): Promise<HistoryResult> {
 const { supabase, userId } = await requireUser();
 if(!title.trim()) return {error:"Enter a title."};
 try {
  const {data,error}=await supabase.from("project_summary_log").update({title,content,last_modified_by:"web"})
   .eq("id",id).eq("project_id",projectId).eq("user_id",userId).eq("updated_at",version).select("id").maybeSingle();
  if(error) return {error:"Unable to save this entry. Please try again."};
  if(!data) return {error:"This entry changed or was deleted. Copy your draft and reload before trying again."};
 } catch {return {error:"Unable to connect. Your draft is still here."};}
 revalidatePath("/projects/"+projectId); revalidatePath("/projects");
 return {success:"Entry saved."};
}
export async function removeEntry(projectId: string, id: string, original: string): Promise<HistoryResult> {
 const {supabase,userId}=await requireUser();
 try {
  const {data,error}=await supabase.from("project_summary_log").delete()
   .eq("id",id).eq("project_id",projectId).eq("user_id",userId).eq("content",original).select("id").maybeSingle();
  if(error) return {error:"Unable to delete this entry. Please try again."};
  if(!data) return {error:"This entry changed or was deleted. Reload and review it before deleting."};
 } catch {return {error:"Unable to connect. Please try again."};}
 revalidatePath("/projects/"+projectId); revalidatePath("/projects");
 return {success:"Entry deleted."};
}
