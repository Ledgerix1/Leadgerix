import React, { useState } from "react";
import { ArrowRight, Eye, EyeOff, LoaderCircle, Moon, Sun } from "lucide-react";
import { GlobalStyle } from "../layouts/Dashboard";
import BrandLogo from "./BrandLogo.jsx";

export default function LoginModal({
  onLogin,
  configurationError,
  notice,
  onRetryRestore,
  isConfigured,
  localMode = false,
  demoCredentials,
  theme,
  themeName = "LIGHT",
  setThemeName,
}) {
  const [loginId, setLoginId] = useState("");
  const [organisationCode, setOrganisationCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e?.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await onLogin(loginId.trim().toLowerCase(), password, organisationCode.trim().toLowerCase() || "ledgerix");
    } catch (loginError) {
      setError(loginError.message || "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`login-page${themeName === "DARK" ? " dark" : ""}`}
      style={{
        "--page-bg": theme.bg,
        "--surface": theme.panel,
        "--line": theme.border,
        "--ink": theme.text,
        "--muted-ink": theme.muted,
        "--primary": theme.accent,
        "--primary-vivid": theme.primaryVivid,
        "--primary-strong": theme.primaryStrong,
        "--primary-ink": theme.primaryInk,
        "--soft-accent": themeName === "DARK" ? "#3a2830" : "#fff0f4",
        "--bg": theme.bg,
        "--panel": theme.panel,
        "--border": theme.border,
        "--text": theme.text,
        "--muted": theme.muted,
      }}
    >
      <GlobalStyle />
      <div className="login-backdrop" aria-hidden="true" />
      <div className="login-ambient-orb" aria-hidden="true" />
      <button
        type="button"
        className="login-theme-toggle"
        aria-label={`Switch to ${themeName === "LIGHT" ? "dark" : "light"} mode`}
        aria-pressed={themeName === "DARK"}
        title={`Switch to ${themeName === "LIGHT" ? "dark" : "light"} mode`}
        onClick={() => setThemeName?.(themeName === "LIGHT" ? "DARK" : "LIGHT")}
      >
        {themeName === "LIGHT" ? <Moon size={15} aria-hidden="true" /> : <Sun size={15} aria-hidden="true" />}
        <span>{themeName === "LIGHT" ? "Dark mode" : "Light mode"}</span>
      </button>
      <section className="login-stage" aria-label="Leadgerix inventory audit platform">
        <div className="login-brand login-brand-full">
          <BrandLogo variant="full" className="login-full-logo" alt="Leadgerix — Spare Parts Audit Ledger" width={210} height={210} />
        </div>
        <p className="login-kicker">Automotive inventory control</p>
        <h1>Every part,<br /><span>accounted for.</span></h1>
        <p className="login-copy">A clear, reliable workspace for stock counts, locations, and part value.</p>
        <div className="login-proof" aria-label="Workspace capabilities">
          <span>Count management</span>
          <span>Location visibility</span>
          <span>Shared data control</span>
        </div>
      </section>
      <form onSubmit={submit} className="login-modal">
        <h2 className="login-form-title">Welcome back</h2>
        <p className="login-subtitle">Sign in to continue to your inventory workspace.</p>
        {(configurationError || notice) && (
          <div className="login-notice" role="alert">
            {configurationError || notice}
          </div>
        )}
        {!configurationError && notice && onRetryRestore && <button type="button" className="login-session-retry" onClick={onRetryRestore}>Retry session restore</button>}
        <label className="lx-label" htmlFor="login-id">{localMode ? "Login ID" : "Login ID or Leadgerix owner email"}</label>
        <input
          id="login-id"
          className="lx-input"
          value={loginId}
          onChange={(e) => setLoginId(e.target.value)}
          placeholder={localMode ? "Your login ID" : "Your login ID or owner email"}
          autoComplete="username"
          autoFocus
          required
        />
        {!localMode && <>
          <label className="lx-label" htmlFor="organisation-code">Organisation code</label>
          <input
            id="organisation-code"
            className="lx-input"
            value={organisationCode}
            onChange={(e) => setOrganisationCode(e.target.value)}
            placeholder="Your organisation code"
            autoComplete="organization"
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={48}
            required
          />
        </>}
        <label className="lx-label" htmlFor="login-password">Password</label>
        <div className="password-field">
          <input
            id="login-password"
            className="lx-input"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            autoComplete="current-password"
            required
          />
          <button
            type="button"
            className="password-visibility"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          </button>
        </div>
        {error && (
          <div className="login-error" role="alert">
            {error}
          </div>
        )}
        {localMode && demoCredentials && <div className="local-demo-note">
          <span>Local database demo credentials</span>
          {demoCredentials.map((credentials) => <span key={credentials.loginId}>
            {credentials.label} · <strong>{credentials.loginId}</strong> / <strong>{credentials.password}</strong>
          </span>)}
        </div>}
        <button
          type="submit"
          className="lx-btn-primary"
          disabled={!isConfigured || submitting}
        >
          {submitting ? "Signing in…" : "Sign in"}
          {submitting ? <LoaderCircle className="login-spinner" size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
        </button>
        <div className="login-caption">Secure access to your parts, counts, and locations.</div>
      </form>
    </div>
  );
}
