import React, { useEffect, useState } from "react";
import { ArrowRight, LoaderCircle } from "lucide-react";
import BrandLogo from "./BrandLogo.jsx";
import { GlobalStyle } from "../layouts/Dashboard";
import { supabase } from "../services/supabase";
import { subscribeToAuthState } from "../services/authState.js";

function clearAuthTokensFromAddress() {
  window.history.replaceState(window.history.state, "", window.location.pathname);
}

export default function PasswordRecovery() {
  const [status, setStatus] = useState("loading");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setError("Password setup is not configured for this site.");
      setStatus("invalid");
      return undefined;
    }

    let active = true;
    let recoverySessionFound = false;
    const markReady = () => {
      recoverySessionFound = true;
      clearAuthTokensFromAddress();
      if (active) setStatus("ready");
    };
    const unsubscribeAuthState = subscribeToAuthState((event, session) => {
      if (session || event === "PASSWORD_RECOVERY") markReady();
    });

    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) {
        setError("We could not verify this password setup link. Ask your Leadgerix administrator to send a new one.");
        setStatus("invalid");
        return;
      }
      if (data.session || recoverySessionFound) markReady();
      else {
        setError("This password setup link is invalid or has expired. Ask your Leadgerix administrator to send a new one.");
        setStatus("invalid");
      }
    }).catch(() => {
      if (!active) return;
      setError("We could not verify this password setup link. Ask your Leadgerix administrator to send a new one.");
      setStatus("invalid");
    });

    return () => {
      active = false;
      unsubscribeAuthState();
    };
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (password.length < 12) {
      setError("Choose a password with at least 12 characters.");
      return;
    }
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword("");
      setConfirmation("");
      setStatus("complete");
      await supabase.auth.signOut();
    } catch (updateError) {
      setError(updateError.message || "Unable to update the password. Request a new setup link and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="password-recovery-page">
      <GlobalStyle />
      <section className="password-recovery-card" aria-labelledby="password-recovery-title">
        <BrandLogo variant="full" className="password-recovery-logo" alt="Leadgerix — Spare Parts Audit Ledger" width={160} height={160} />
        {status === "loading" ? <>
          <h1 id="password-recovery-title">Verifying your link</h1>
          <p>Please wait while we securely check your password setup link.</p>
          <LoaderCircle className="password-recovery-spinner" size={22} aria-label="Verifying" />
        </> : status === "ready" ? <>
          <h1 id="password-recovery-title">Set your password</h1>
          <p>Choose a new password for your Leadgerix account. Use at least 12 characters.</p>
          <form onSubmit={submit} className="password-recovery-form">
            <label className="lx-label" htmlFor="new-password">New password</label>
            <input id="new-password" className="lx-input" type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(event) => setPassword(event.target.value)} />
            <label className="lx-label" htmlFor="confirm-password">Confirm password</label>
            <input id="confirm-password" className="lx-input" type="password" autoComplete="new-password" minLength={12} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
            {error && <p className="password-recovery-error" role="alert">{error}</p>}
            <button className="lx-btn-primary" disabled={saving}>
              {saving ? "Saving password…" : "Save password"}
              {saving ? <LoaderCircle className="password-recovery-spinner" size={15} /> : <ArrowRight size={15} />}
            </button>
          </form>
        </> : status === "complete" ? <>
          <h1 id="password-recovery-title">Password updated</h1>
          <p>Your password is set. Sign in with your organisation code and new password.</p>
          <a className="lx-btn-primary password-recovery-link" href="/login">Continue to sign in <ArrowRight size={15} /></a>
        </> : <>
          <h1 id="password-recovery-title">Password setup link unavailable</h1>
          <p className="password-recovery-error" role="alert">{error}</p>
          <a className="lx-btn-primary password-recovery-link" href="/login">Return to sign in <ArrowRight size={15} /></a>
        </>}
      </section>
    </main>
  );
}
