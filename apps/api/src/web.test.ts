import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { memDb } from "./test-utils.js";

const dir = mkdtempSync(join(tmpdir(), "web-"));
mkdirSync(join(dir, "assets"));
writeFileSync(join(dir, "index.html"), "<html>shell</html>");
writeFileSync(join(dir, "assets", "app-1.js"), "x=1");
writeFileSync(join(dir, "..", "secret.txt"), "secret");
const app = buildApp(memDb(), dir);

describe("front serving", () => {
  it("serves files, falls back to index.html, never leaves the folder, keeps /api JSON", async () => {
    const js = await app.inject("/assets/app-1.js");
    expect(js.body).toBe("x=1");
    expect(js.headers["cache-control"]).toContain("immutable");
    expect(js.headers["content-type"]).toContain("javascript");

    expect((await app.inject("/groupes/abc")).body).toBe("<html>shell</html>");
    expect((await app.inject("/..%2fsecret.txt")).body).toBe("<html>shell</html>");
    expect((await app.inject("/%2e%2e/secret.txt")).body).toBe("<html>shell</html>");

    const api = await app.inject("/api/inconnu");
    expect(api.statusCode).toBe(404);
    expect(api.json().error.code).toBe("NOT_FOUND");
    expect((await app.inject("/api/health")).json().status).toBe("ok");
  });
});
