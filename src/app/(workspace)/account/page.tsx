import { requireUser } from "@/lib/auth/require-user";
import { MfaPanel } from "@/features/auth/mfa-panel";
export default async function AccountPage() {
  const { supabase } = await requireUser();
  const { data } = await supabase.auth.mfa.listFactors();
  return <>
    <div className="page-heading"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>Account</h1><p className="muted">Manage sign-in security for this account.</p></div></div>
    <MfaPanel initialFactors={data?.totp ?? []}/>
  </>;
}
