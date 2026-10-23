import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({
  appType: "custom",
  configFile: false,
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false },
});

try {
  const { default: Dashboard } = await vite.ssrLoadModule("/src/layouts/Dashboard.jsx");
  const markup = renderToStaticMarkup(React.createElement(Dashboard, {
    theme: { bg: "#fff", panel: "#fff", border: "#ddd", text: "#111", muted: "#666", accent: "#f68", primaryVivid: "#f68", primaryStrong: "#d45", primaryInk: "#111", danger: "#c00", good: "#080" },
    session: { id: "manager-id", name: "Primary Manager", loginId: "manager", role: "MANAGER", isPrimaryManager: true },
    setSession: () => {},
    view: "ORGANISATION_USERS",
    setView: () => {},
    parts: [],
    records: [],
    toast: null,
    notify: () => {},
    themeName: "LIGHT",
    setThemeName: () => {},
    renderOrganisationRoute: React.createElement("div", null, "User management dashboard"),
    renderMyProfile: null,
    organisationId: "",
    onNavigate: () => {},
  }));

  assert.doesNotMatch(markup, /Leadgerix management|Team members ·/i);
  assert.match(markup, /class="lx-nav-item active"[^>]*aria-current="page"/);
  assert.match(markup, /<span>User management<\/span>/);
  assert.match(markup, /User management dashboard/);
} finally {
  await vite.close();
}

console.log("Dashboard navigation removal and User Management visibility checks passed.");
