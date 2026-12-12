"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [factorId, setFactorId] = useState("");
  const [code, setCode] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!email || !password) { setError("Enter your email and password."); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError("Enter a valid email address."); return; }
    setError(""); setBusy(true);
    try {
      const supabase = createClient();
      const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
      if (authError) {
        setError(authError.status === 429 ? "Too many attempts. Please wait and try again." :
          authError.code === "invalid_credentials" ? "The email or password is incorrect." :
          "Unable to sign in. Please try again.");
        return;
      }
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal && aal.nextLevel === "aal2" && aal.nextLevel !== aal.currentLevel) {
        const { data: factorsData, error: factorsError } = await supabase.auth.mfa.listFactors();
        const factor = factorsError ? undefined : factorsData.totp[0];
        if (!factor) { setError("Multi-factor authentication is required but no factor was found. Contact the account owner."); return; }
        setFactorId(factor.id);
        return;
      }
      router.replace("/projects");
      router.refresh();
    } catch { setError("Unable to connect. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code)) { setError("Enter the 6-digit code from your authenticator app."); return; }
    setError(""); setBusy(true);
    try {
      const supabase = createClient();
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
      if (challengeError) { setError("Unable to verify right now. Please try again."); return; }
      const { error: verifyError } = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.id, code });
      if (verifyError) { setError("That code didn't match. Please try again."); return; }
      router.replace("/projects");
      router.refresh();
    } catch { setError("Unable to connect. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  if (factorId) return <form key="mfa-step" onSubmit={submitCode} noValidate aria-busy={busy}>
    <label htmlFor="mfa-code">Authenticator code</label>
    <input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} required disabled={busy} aria-describedby={error ? "login-error" : undefined}/>
    <div className="error-slot" aria-live="polite">{error && <p id="login-error" role="alert">{error}</p>}</div>
    <button className="primary" type="submit" disabled={busy}>{busy ? "Verifying…" : "Verify"}<span aria-hidden="true">↗</span></button>
  </form>;
  return <form key="password-step" onSubmit={submit} noValidate aria-busy={busy}>
    <label htmlFor="email">Email address</label>
    <input id="email" name="email" type="email" autoComplete="username" placeholder="you@example.com" required disabled={busy} aria-describedby={error ? "login-error" : undefined}/>
    <label htmlFor="password">Password</label>
    <div className="password-field"><input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" required disabled={busy} aria-describedby={error ? "login-error" : undefined}/>
    <button type="button" className="reveal" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide" : "Show"}</button></div>
    <div className="error-slot" aria-live="polite">{error && <p id="login-error" role="alert">{error}</p>}</div>
    <button className="primary" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}<span aria-hidden="true">↗</span></button>
  </form>;
}
