import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { resolveApplicationPath } from "./src/routing.js";

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function send(req, res, status, body, contentType) {
  res.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

function isHtmlNavigation(req) {
  return String(req.headers.accept || "").split(",").some((value) => value.trim().startsWith("text/html"));
}

function resolveFilePath(root, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return { error: "bad-url" };
  }
  if (decodedPath.includes("\0")) return { error: "bad-url" };

  const filePath = path.resolve(root, `.${decodedPath}`);
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) return { error: "not-found" };
  return { decodedPath, filePath };
}

export async function handleWebRequest(req, res, distDirectory) {
  const root = path.resolve(distDirectory);

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return send(req, res, 405, "Method not allowed.", "text/plain; charset=utf-8");
  }

  let url;
  try {
    const rawPath = String(req.url || "/").split(/[?#]/, 1)[0];
    const decodedRawPath = decodeURIComponent(rawPath);
    if (decodedRawPath.split("/").some((segment) => segment === "." || segment === "..")) {
      return send(req, res, 404, "Not found.", "text/plain; charset=utf-8");
    }
    url = new URL(req.url || "/", "http://localhost");
  } catch {
    return send(req, res, 400, "Bad request.", "text/plain; charset=utf-8");
  }

  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return send(req, res, 404, JSON.stringify({ error: "API route not found." }), "application/json; charset=utf-8");
  }

  const resolved = resolveFilePath(root, url.pathname);
  if (resolved.error === "bad-url") return send(req, res, 400, "Bad request.", "text/plain; charset=utf-8");
  if (resolved.error) return send(req, res, 404, "Not found.", "text/plain; charset=utf-8");

  const filePath = resolved.filePath;
  let fileInfo;
  try {
    fileInfo = await stat(filePath);
    if (!fileInfo.isFile()) fileInfo = null;
  } catch {
    fileInfo = null;
  }

  if (fileInfo) {
    const extension = path.extname(filePath).toLowerCase();
    const cacheControl = filePath === path.join(root, "index.html")
      ? "no-cache"
      : url.pathname.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "public, max-age=3600";
    const body = req.method === "HEAD" ? null : await readFile(filePath);
    res.writeHead(200, {
      "Cache-Control": cacheControl,
      "Content-Length": fileInfo.size,
      "Content-Type": contentTypes[extension] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    return res.end(body);
  }

  if (path.extname(resolved.decodedPath) || url.pathname.startsWith("/assets/") || url.pathname.startsWith("/brand/")) {
    return send(req, res, 404, "Asset not found.", "text/plain; charset=utf-8");
  }

  if (!isHtmlNavigation(req)) {
    return send(req, res, 404, JSON.stringify({ error: "Route not found." }), "application/json; charset=utf-8");
  }

  try {
    const indexHtml = await readFile(path.join(root, "index.html"));
    const status = resolveApplicationPath(url.pathname).type === "not-found" ? 404 : 200;
    res.writeHead(status, {
      "Cache-Control": "no-cache",
      "Content-Length": indexHtml.length,
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    });
    return res.end(req.method === "HEAD" ? undefined : indexHtml);
  } catch {
    return send(req, res, 500, "Application entry page is unavailable.", "text/plain; charset=utf-8");
  }
}

export function createWebServer({ distDirectory = path.resolve("dist") } = {}) {
  return createServer((req, res) => handleWebRequest(req, res, distDirectory));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT) || 3000;
  createWebServer().listen(port, "0.0.0.0", () => {
    console.log(`Leadgerix frontend server listening on port ${port}.`);
  });
}
