import React, { useState } from "react";
import { BookOpen } from "lucide-react";
import { GlobalStyle } from "../layouts/Dashboard";

export default function LoginModal({
  onLogin,
  configurationError,
  notice,
  isConfigured,
  localMode = false,
  demoCredentials,
}) {
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e?.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await onLogin(loginId.trim().toLowerCase(), password);
    } catch (loginError) {
      setError(loginError.message || "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-page">
      <GlobalStyle />
      <div className="login-backdrop" />
      <form onSubmit={submit} className="login-modal">
        <div className="login-brand">
          <span className="login-brand-mark"><BookOpen size={18} strokeWidth={2.2} /></span>
          <span>Ledgerix</span>
        </div>
        <p className="login-subtitle">Spare parts audit ledger</p>
        {(configurationError || notice) && (
          <div className="login-notice" role="alert">
            {configurationError || notice}
          </div>
        )}
        <label className="lx-label">Login ID</label>
        <input
          className="lx-input"
          value={loginId}
          onChange={(e) => setLoginId(e.target.value)}
          placeholder="Your login ID"
          autoComplete="username"
          autoFocus
          required
        />
        <label className="lx-label">Password</label>
        <input
          className="lx-input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter your password"
          autoComplete="current-password"
          required
        />
        {error && (
          <div className="login-error" role="alert">
            {error}
          </div>
        )}
        {localMode && demoCredentials && <div className="local-demo-note">
          Local database demo · <strong>{demoCredentials.loginId}</strong> / <strong>{demoCredentials.password}</strong>
        </div>}
        <button
          type="submit"
          className="lx-btn-primary"
          disabled={!isConfigured || submitting}
        >
          {submitting ? "Signing in…" : "Sign in"}
        </button>
        <div className="login-caption">A clear view of every part, count, and location.</div>
      </form>
    </div>
  );
}
