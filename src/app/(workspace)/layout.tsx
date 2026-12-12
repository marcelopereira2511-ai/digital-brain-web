import Link from "next/link";
import { requireUser } from "@/lib/auth/require-user";
import { SignOutButton } from "@/features/auth/sign-out-button";
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return <div className="workspace-shell"><header className="workspace-header"><Link href="/projects" className="brand"><span className="brand-icon" aria-hidden="true">✳</span> Digital Brain</Link><nav aria-label="Main navigation"><Link href="/projects">Projects</Link><Link href="/daily-log">Daily Log</Link><Link href="/playbooks">Playbooks</Link><Link href="/add-message">Add message</Link><Link href="/account">Account</Link><SignOutButton/></nav></header><main className="workspace-main">{children}</main></div>;
}
