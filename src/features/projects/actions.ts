"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
export type FormState = { error?: string; success?: string };
export async function createProject(_state: FormState, form: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const title = String(form.get("title") ?? "");
  const project = String(form.get("project") ?? "");
  if (!title.trim()) return { error: "Enter a project title." };
  let id: string;
  try {
    const { data, error } = await supabase.from("projects")
      .insert({ title, project: project.trim() ? project : null })
      .select("id").single();
    if (error || !data) return { error: "Unable to create the project. Please try again." };
    id = data.id;
  } catch { return { error: "Unable to connect. Please try again." }; }
  revalidatePath("/projects");
  redirect("/projects/" + id);
}
export async function changeProjectStatus(id:string,version:string,status:string):Promise<FormState> {
 const {supabase,userId}=await requireUser();
 if(!["active","paused","closed","archived"].includes(status))return {error:"Select a valid status."};
 const {data,error}=await supabase.from("projects").update({status,last_modified_by:"web"}).eq("id",id).eq("user_id",userId).eq("updated_at",version).select("id").maybeSingle();
 if(error)return {error:"Unable to change this project's status."};
 if(!data)return {error:"This project changed. Reload and review its current state."};
 revalidatePath("/projects");revalidatePath("/projects/"+id,"layout");revalidatePath("/add-message");
 return {success:"Status updated."};
}
