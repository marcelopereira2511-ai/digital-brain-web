import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
export default async function SessionPage() {
  await requireUser();
  redirect("/projects");
}
