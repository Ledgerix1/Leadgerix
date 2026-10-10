import React, { useState } from "react";
import { BookOpen } from "lucide-react";
import { GlobalStyle } from "../layouts/Dashboard";

export default function LoginModal({
  theme: t,
  onLogin,
  configurationError,
  notice,
  isConfigured,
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
    <div
      style={{
        "--bg": t.bg,
        "--panel": t.panel,
        "--border": t.border,
        "--text": t.text,
        "--muted": t.muted,
        "--accent": t.accent,
        "--danger": t.danger,
        "--good": t.good,
        minHeight: 560,
        borderRadius: 10,
        overflow: "hidden",
        border: "1px solid var(--border)",
        background: "var(--bg)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "'Inter', system-ui, sans-serif",
      }}
    >
      <GlobalStyle />
      <form
        onSubmit={submit}
        style={{
          width: 360,
          background: "var(--panel)",
          border: "1px solid var(--border)",
          borderRadius: 10,
          padding: "32px 30px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 9,
            marginBottom: 6,
          }}
        >
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 7,
              background: "var(--accent)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <BookOpen size={16} color={t.panel} strokeWidth={2.25} />
          </div>
          <div style={{ fontSize: 19, fontWeight: 700 }}>Ledgerix</div>
        </div>
        <div style={{ color: "var(--muted)", fontSize: 13, marginBottom: 24 }}>
          Spare parts audit ledger
        </div>
        {(configurationError || notice) && (
          <div style={{ color: "var(--danger)", fontSize: 12.5, marginBottom: 12 }}>
            {configurationError || notice}
          </div>
        )}
        <label className="lx-label">Login ID</label>
        <input
          className="lx-input"
          value={loginId}
          onChange={(e) => setLoginId(e.target.value)}
          placeholder="Enter login ID"
          autoFocus
        />
        <label className="lx-label" style={{ marginTop: 12 }}>
          Password
        </label>
        <input
          className="lx-input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          onKeyDown={(e) => e.key === "Enter" && submit(e)}
        />
        {error && (
          <div
            style={{ color: "var(--danger)", fontSize: 12.5, marginTop: 10 }}
          >
            {error}
          </div>
        )}
        <button
          type="submit"
          className="lx-btn-primary"
          disabled={!isConfigured}
          style={{ width: "100%", marginTop: 18, justifyContent: "center" }}
        >
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
