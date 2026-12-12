import Link from "next/link";
import { CreateForm } from "@/features/projects/create-form";
import { requireUser } from "@/lib/auth/require-user";
export default async function NewProjectPage() {
  await requireUser();
  return <><Link className="back-link" href="/projects">← All projects</Link><div className="page-heading"><div><p className="eyebrow">START SOMETHING</p><h1>New project</h1></div></div><div className="form-card"><CreateForm/></div></>;
}
