"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/require-user";
export async function changeActionStatus(projectId:string,id:string,version:string,current:string,next:string):Promise<{error?:string;success?:string}> {
 const {supabase,userId}=await requireUser();
 const transitions:Record<string,string>={pending:"in_progress",in_progress:"done",done:"pending"};
 if(!Object.hasOwn(transitions,current)||transitions[current]!==next)return {error:"Choose a valid action status change."};
 try {
  const {data,error}=await supabase.from("pending_actions").update({status:next,last_modified_by:"web"})
   .eq("id",id).eq("project_id",projectId).eq("user_id",userId).eq("status",current).eq("updated_at",version).select("id").maybeSingle();
  if(error){
   if(error.code==="23505"){revalidatePath("/projects/"+projectId+"/actions");return {error:"Another action is already pending or in progress in this project. Complete it before reopening this action."};}
   return {error:"Unable to update this action. Please try again."};
  }
  if(!data)return {error:"This action changed or is no longer available. Refresh the list and review its current status."};
 }catch{return {error:"Unable to connect. Refresh to check the current status before trying again."};}
 revalidatePath("/projects/"+projectId+"/actions");revalidatePath("/projects");
 return {success:next==="done"?"Action completed.":current==="done"?"Action reopened.":"Action started."};
}
