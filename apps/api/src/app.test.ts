import { ROLES } from "@aquapresence/shared";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { proxyIssue } from "./services/posture.js";
import { addUser, adminWorld, memDb } from "./test-utils.js";

describe("api", () => {
  it("GET /api/health répond sans publier la version", async () => {
    const res = await buildApp(memDb()).inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("résout @aquapresence/shared", () => {
    expect(ROLES).toEqual(["admin", "coach"]);
  });

  it("route inconnue → { error: { code, message } }", async () => {
    const res = await buildApp(memDb()).inject({ method: "GET", url: "/api/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });
});

describe("reads outside the app (AUTH2-1)", () => {
  it("refuses an authenticated GET without the app header or as a navigation", async () => {
    const { adminWorld } = await import("./test-utils.js");
    const w = await adminWorld();
    try {
      const read = (headers: Record<string, string>) =>
        w.app.inject({
          method: "GET",
          url: "/api/auth/me",
          headers: { cookie: w.coachCookie, ...headers },
        });
      expect((await read({})).statusCode).toBe(403);
      expect(
        (await read({ "x-requested-with": "x", "sec-fetch-mode": "navigate" })).statusCode,
      ).toBe(403);
      expect((await read({ "x-requested-with": "x" })).statusCode).toBe(200);
      const health = await w.app.inject({
        method: "GET",
        url: "/api/health",
        headers: { cookie: w.coachCookie },
      });
      expect(health.statusCode).toBe(200);
    } finally {
      await w.app.close();
    }
  });
});

it("reports a proxy that is not the declared one", () => {
  expect(proxyIssue(false, "172.30.95.1")).toContain("sans TRUSTED_PROXY");
  expect(proxyIssue("172.30.95.1", "172.17.0.1")).toContain("autre adresse");
  expect(proxyIssue("172.30.95.1", "172.30.95.1")).toBeNull();
  expect(proxyIssue("172.30.95.1", "::ffff:172.30.95.1")).toBeNull();
});

it("shows administrators which protections of the installation are missing", async () => {
  const w = await adminWorld();
  const url = "/api/admin/supervision";
  const states = async (headers: Record<string, string> = {}) => {
    const res = await w.app.inject({
      url,
      headers: { cookie: w.adminCookie, "x-requested-with": "test", ...headers },
    });
    const list = res.json().security as { id: string; state: string; detail?: string }[];
    expect(list.every((i) => (i.state === "ok") === !i.detail)).toBe(true);
    return Object.fromEntries(list.map((i) => [i.id, i.state]));
  };
  try {
    vi.stubEnv("BACKUP_TARGETS", "{}");
    vi.stubEnv("APP_ORIGIN", "");
    vi.stubEnv("MFA_KEY_FILE", "");
    expect(await states()).toMatchObject({
      origin: "todo",
      proxy: "todo",
      "mfa-key": "todo",
      "mfa-accounts": "todo",
      admins: "todo",
      copies: "todo",
      "initial-secret": "ok",
    });
    vi.stubEnv("APP_ORIGIN", "https://club.test");
    vi.stubEnv("MFA_KEY_FILE", "/run/secrets/mfa_key");
    vi.stubEnv("ADMIN_INITIAL_PASSWORD", "x");
    await addUser(w.db, "admin2", { role: "admin" });
    const forwarded = { "x-forwarded-for": "203.0.113.9" };
    expect(await states(forwarded)).toMatchObject({
      origin: "ok",
      proxy: "alert",
      "mfa-key": "ok",
      admins: "ok",
      "initial-secret": "todo",
    });
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TRUSTED_PROXY", "127.0.0.1");
    expect((await states(forwarded)).proxy).toBe("ok");
    const denied = await w.app.inject({ url, headers: { cookie: w.coachCookie } });
    expect(denied.body).not.toContain("mfa-key");
  } finally {
    vi.unstubAllEnvs();
    await w.app.close();
    w.db.$client.close();
  }
});
