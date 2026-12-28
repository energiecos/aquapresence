import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { FastifyInstance } from "fastify";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const fileAt = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

/**
 * Serves the built front (Vite `dist`) with the SPA fallback to index.html. Registered after the API
 * routes; anything under /api that matched nothing stays a JSON 404.
 * shortcut: no compression or ETag (the reverse proxy can gzip), no @fastify/static; upgrade if traffic grows.
 */
export function registerWeb(app: FastifyInstance, webDir: string): void {
  const root = resolve(webDir);
  app.get("/*", (req, reply) => {
    let path: string;
    try {
      path = decodeURIComponent(req.url.split("?")[0]!);
    } catch {
      return reply.status(400).send({ error: "Adresse invalide." });
    }
    if (path.includes("\0")) return reply.status(400).send({ error: "Adresse invalide." });
    if (path.startsWith("/api/") || path === "/api") return reply.callNotFound();
    // join + prefix check: "/../" cannot leave the folder
    let file = join(root, normalize(path));
    if (!file.startsWith(root + sep) || !fileAt(file)) file = join(root, "index.html");
    const hashed = file.includes(`${sep}assets${sep}`); // Vite fingerprints these
    return reply
      .header("cache-control", hashed ? "public, max-age=31536000, immutable" : "no-cache")
      .type(TYPES[extname(file)] ?? "application/octet-stream")
      .send(createReadStream(file));
  });
}
