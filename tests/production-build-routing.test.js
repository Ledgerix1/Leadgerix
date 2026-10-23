import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { handleWebRequest } from "../server.js";

const distDirectory = path.resolve("dist");
const indexPath = path.join(distDirectory, "index.html");
await stat(indexPath);
const indexHtml = await readFile(indexPath, "utf8");

async function request(url, { method = "GET", accept = "text/html,application/xhtml+xml" } = {}) {
  const response = {
    headers: {},
    status: 0,
    body: undefined,
    writeHead(status, headers) {
      this.status = status;
      Object.assign(this.headers, headers);
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
    },
  };
  await handleWebRequest({ method, url, headers: { accept } }, response, distDirectory);
  return response;
}

for (const url of ["/", "/login", "/login/", "/login?next=%2Fprofile", "/reset-password", "/dashboard", "/profile"]) {
  const response = await request(url);
  assert.equal(response.status, 200, `${url} should serve the built SPA`);
  assert.equal(response.headers["Content-Type"], "text/html; charset=utf-8");
  assert.match(String(response.body), /<div id="root"><\/div>/);
}

const jsPath = indexHtml.match(/src="([^"]+\.js)"/)?.[1];
assert.ok(jsPath, "the production HTML should reference its JavaScript bundle");
const jsAsset = await request(jsPath, { accept: "*/*" });
assert.equal(jsAsset.status, 200);
assert.equal(jsAsset.headers["Content-Type"], "text/javascript; charset=utf-8");

const missingAsset = await request("/assets/missing.js", { accept: "text/html" });
assert.equal(missingAsset.status, 404);
assert.doesNotMatch(String(missingAsset.body), /<div id="root"><\/div>/);

const missingApi = await request("/api/missing", { accept: "text/html" });
assert.equal(missingApi.status, 404);
assert.equal(missingApi.headers["Content-Type"], "application/json; charset=utf-8");

const unknownPage = await request("/not-a-real-page");
assert.equal(unknownPage.status, 404);
assert.match(String(unknownPage.body), /<div id="root"><\/div>/);

const loginnPage = await request("/loginn");
assert.equal(loginnPage.status, 404);
assert.match(String(loginnPage.body), /<div id="root"><\/div>/);

for (const url of ["/login", "/login/", "/profile"]) {
  const directNavigation = await request(url);
  assert.equal(directNavigation.status, 200, `${url} should load the app when opened directly or refreshed`);
  assert.match(String(directNavigation.body), /<div id="root"><\/div>/);
}

console.log("Production build route and asset checks passed.");
