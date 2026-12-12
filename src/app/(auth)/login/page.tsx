import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { LoginForm } from "@/features/auth/login-form";
export default async function LoginPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (!error && data?.claims) redirect("/projects");
  return <main className="login-shell">
    <section className="intro" aria-label="Digital Brain">
      <Link className="brand" href="/"> <span className="brand-icon" aria-hidden="true">✳</span> Digital Brain</Link>
      <div className="intro-copy"><p className="eyebrow">A LITTLE SPACE. A CLEARER MIND.</p>
      <h1>Make room<br/>for what matters.</h1>
      <p>Keep your conversations, thoughts, and next steps together.</p></div>
      <p className="intro-footer">Your private workspace.</p>
    </section>
    <section className="form-panel"><div className="form-wrap">
      <p className="eyebrow">WELCOME BACK</p><h2>Sign in</h2>
      <p className="muted">Pick up where you left off.</p><LoginForm/>
      <p className="account-note">Access is limited to your existing account.</p>
    </div></section>
  </main>;
}
