import React from "react";

export default function Toast({ toast }) {
  const danger = toast.kind === "danger";
  return (
    <div className={`lx-toast ${danger ? "danger" : ""}`} role={danger ? "alert" : "status"} aria-live={danger ? "assertive" : "polite"}>
      <span className="toast-mark">{danger ? "!" : "✓"}</span>{toast.msg}
    </div>
  );
}
