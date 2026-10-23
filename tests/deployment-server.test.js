import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { handleWebRequest } from "../server.js";

const distDirectory = await mkdtemp(path.join(os.tmpdir(), "ledgerix-web-server-"));
await mkdir(path.join(distDirectory, "assets"));
await writeFile(path.join(distDirectory, "index.html"), "<!doctype html><title>Leadgerix app</title>");
await writeFile(path.join(distDirectory, "assets", "app.js"), "window.ledgerix = true;");

async function request(url, { method = "GET", headers = {} } = {}) {
  const response = {
    headers: {},
    status: 0,
    body: undefined,
    writeHead(status, responseHeaders) {
      this.status = status;
      Object.assign(this.headers, responseHeaders);
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
    },
  };
  await handleWebRequest({ method, url, headers }, response, distDirectory);
  return response;
}

try {
  for (const loginUrl of ["/login", "/login/", "/login?next=%2Fprofile"]) {
    const loginRoute = await request(loginUrl, {
      headers: { accept: "text/html,application/xhtml+xml" },
    });
    assert.equal(loginRoute.status, 200, `${loginUrl} should serve the SPA entry page`);
    assert.match(String(loginRoute.body), /Leadgerix app/);
  }

  const directRoute = await request("/organisation/profile/?tab=details", {
    headers: { accept: "text/html,application/xhtml+xml" },
  });
  assert.equal(directRoute.status, 200);
  assert.match(String(directRoute.body), /Leadgerix app/);
  assert.equal(directRoute.headers["Cache-Control"], "no-cache");

  const asset = await request("/assets/app.js");
  assert.equal(asset.status, 200);
  assert.equal(asset.headers["Content-Type"], "text/javascript; charset=utf-8");
  assert.match(String(asset.body), /ledgerix = true/);

  const missingAsset = await request("/assets/missing.js");
  assert.equal(missingAsset.status, 404);
  assert.equal(missingAsset.headers["Content-Type"], "text/plain; charset=utf-8");
  assert.doesNotMatch(String(missingAsset.body), /Leadgerix app/);
  assert.equal((await request("/assets/missing-chunk")).status, 404);

  const apiResponse = await request("/api/missing", {
    headers: { accept: "text/html" },
  });
  assert.equal(apiResponse.status, 404);
  assert.equal(apiResponse.headers["Content-Type"], "application/json; charset=utf-8");

  const nonNavigation = await request("/unknown-route", {
    headers: { accept: "*/*" },
  });
  assert.equal(nonNavigation.status, 404);
  assert.equal(nonNavigation.headers["Content-Type"], "application/json; charset=utf-8");

  const notFoundPage = await request("/unknown-route", {
    headers: { accept: "text/html" },
  });
  assert.equal(notFoundPage.status, 404);
  assert.match(String(notFoundPage.body), /Leadgerix app/);

  const loginnPage = await request("/loginn", {
    headers: { accept: "text/html,application/xhtml+xml" },
  });
  assert.equal(loginnPage.status, 404);
  assert.match(String(loginnPage.body), /Leadgerix app/);

  const nonNavigationUnknown = await request("/loginn", {
    headers: { accept: "*/*" },
  });
  assert.equal(nonNavigationUnknown.status, 404);
  assert.equal(nonNavigationUnknown.headers["Content-Type"], "application/json; charset=utf-8");

  const headRoute = await request("/dashboard", {
    method: "HEAD",
    headers: { accept: "text/html" },
  });
  assert.equal(headRoute.status, 200);
  assert.equal(headRoute.body, undefined);

  const traversal = await request("/%2e%2e/%2e%2e/etc/passwd", {
    headers: { accept: "text/html" },
  });
  assert.equal(traversal.status, 404);
} finally {
  await rm(distDirectory, { recursive: true, force: true });
}

console.log("Deployment server routing checks passed.");
