"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
type Factor = { id: string; friendly_name?: string; status: string; created_at: string };
type Enrolling = { factorId: string; qrCode: string; secret: string };
export function MfaPanel({ initialFactors }: { initialFactors: Factor[] }) {
  const supabase = createClient();
  const [factors, setFactors] = useState<Factor[]>(initialFactors);
  const [loadError, setLoadError] = useState("");
  const [enrolling, setEnrolling] = useState<Enrolling | null>(null);
  const [friendlyName, setFriendlyName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function refreshFactors() {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) { setLoadError("Unable to refresh your authenticator factors."); return; }
    setFactors(data.totp);
  }
  async function startEnroll() {
    setError(""); setBusy(true);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: friendlyName.trim() || undefined,
      });
      if (error) { setError("Unable to start enrollment. Please try again."); return; }
      setEnrolling({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }
  async function verifyEnroll() {
    if (!enrolling) return;
    if (!/^\d{6}$/.test(code)) { setError("Enter the 6-digit code from your authenticator app."); return; }
    setError(""); setBusy(true);
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: enrolling.factorId });
      if (challengeError) { setError("Unable to verify right now. Please try again."); return; }
      const { error: verifyError } = await supabase.auth.mfa.verify({ factorId: enrolling.factorId, challengeId: challenge.id, code });
      if (verifyError) { setError("That code didn't match. Check your authenticator app and try again."); return; }
      setEnrolling(null); setFriendlyName(""); setCode("");
      await refreshFactors();
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }
  function cancelEnroll() { setEnrolling(null); setCode(""); setError(""); }
  return <div className="form-card">
    <h2>Authenticator app (TOTP)</h2>
    <p className="muted">Each factor is a separate entry in your authenticator app (or password manager). Register at least two, so losing one device doesn&apos;t lock you out — Supabase has no recovery codes for this.</p>
    {loadError && <p className="form-error" role="alert">{loadError}</p>}
    <ul className="mfa-factor-list">
      {factors.length === 0 && <li className="muted">No authenticator factors registered yet.</li>}
      {factors.map(f => <li key={f.id} className="mfa-factor">
        <span>{f.friendly_name || "Unnamed factor"}</span>
        <span className={"status-badge " + (f.status === "verified" ? "done" : "pending")}>{f.status}</span>
      </li>)}
    </ul>
    {!enrolling && <div className="form-buttons">
      <label htmlFor="friendly-name" className="visually-hidden">Factor name</label>
      <input id="friendly-name" placeholder="Factor name (e.g. Phone, Backup)" value={friendlyName} onChange={e => setFriendlyName(e.target.value)} disabled={busy}/>
      <button type="button" className="primary" disabled={busy} onClick={startEnroll}>{busy ? "Starting…" : "Add authenticator factor"}</button>
    </div>}
    {enrolling && <div className="mfa-enroll">
      <p className="muted">Scan this QR code with your authenticator app, or enter the secret manually, then confirm with the 6-digit code it shows.</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- data: URI from Supabase, not an optimizable remote image */}
      <img className="mfa-qr" src={enrolling.qrCode} alt="Scan this QR code with your authenticator app"/>
      <p className="mfa-secret">{enrolling.secret}</p>
      <label htmlFor="mfa-code">6-digit code</label>
      <input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} disabled={busy}/>
      <div className="error-slot" aria-live="polite">{error && <p role="alert">{error}</p>}</div>
      <div className="form-buttons">
        <button type="button" className="secondary" disabled={busy} onClick={cancelEnroll}>Cancel</button>
        <button type="button" className="primary" disabled={busy} onClick={verifyEnroll}>{busy ? "Verifying…" : "Verify and enable"}</button>
      </div>
    </div>}
    {!enrolling && error && <div className="error-slot"><p role="alert">{error}</p></div>}
  </div>;
}
