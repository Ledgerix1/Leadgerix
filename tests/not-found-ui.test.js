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
  const { default: PublicSite } = await vite.ssrLoadModule("/src/public/PublicSite.jsx");
  const markup = renderToStaticMarkup(React.createElement(PublicSite, {
    path: "/loginn",
    session: null,
    sessionLoading: true,
    sessionError: "",
    onRetrySession: () => {},
    onNavigate: () => {},
    themeName: "LIGHT",
    toast: { msg: "Not Found", kind: "danger" },
  }));

  assert.match(markup, /Page not found/);
  assert.match(markup, /The page may have moved/);
  assert.match(markup, /Checking your saved session/);
  assert.match(markup, /href="\/"[^>]*>Go to Home/);
  assert.match(markup, /href="\/dashboard"[^>]*>Dashboard/);
  assert.match(markup, /href="\/login"[^>]*>Login/);
  assert.match(markup, /class="public-not-found-back"[^>]*>.*Back/);
  assert.match(markup, /class="lx-toast danger" role="alert"[^>]*>.*Not Found/);

  const adminMarkup = renderToStaticMarkup(React.createElement(PublicSite, {
    path: "/loginn",
    session: { role: "ADMIN", isLeadgerixAdmin: true },
    sessionLoading: false,
    onNavigate: () => {},
    toast: null,
  }));
  assert.match(adminMarkup, /href="\/admin\/organisations"[^>]*>Dashboard/);
} finally {
  await vite.close();
}

console.log("Custom not-found page and notification rendering checks passed.");
