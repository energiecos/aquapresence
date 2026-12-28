import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, setAuthHandlers } from "./api";

const reply = (status: number, body?: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status })),
  );

afterEach(() => vi.unstubAllGlobals());

describe("api", () => {
  it("releases a stalled response body even if the mobile transport ignores abort", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", async () => ({
        ok: true,
        status: 200,
        json: () => new Promise(() => {}),
      }));
      const result = expect(api("/api/auth/me")).rejects.toMatchObject({ code: "NETWORK" });
      await vi.advanceTimersByTimeAsync(10_000);
      await result;
    } finally {
      vi.useRealTimers();
    }
  });
  it("aborts stalled sync requests and releases the caller", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (_url, init) =>
            new Promise((_, reject) => {
              init.signal.addEventListener("abort", () => reject(init.signal.reason));
            }),
        ),
      );
      const result = expect(api("/api/sync/bootstrap", { syncOwner: "sam" })).rejects.toMatchObject(
        { code: "NETWORK" },
      );
      await vi.advanceTimersByTimeAsync(25_000);
      await result;
    } finally {
      vi.useRealTimers();
    }
  });
  const onUnauthenticated = vi.fn();
  const onPasswordChangeRequired = vi.fn();
  setAuthHandlers({ onUnauthenticated, onPasswordChangeRequired });
  afterEach(() => vi.clearAllMocks());

  it("sends credentials and the CSRF header, JSON body included", async () => {
    reply(200, { ok: true });
    await api("/api/x", { body: { a: 1 } });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe("/api/x");
    expect(init).toMatchObject({ method: "POST", credentials: "include", body: '{"a":1}' });
    expect((init!.headers as Record<string, string>)["X-Requested-With"]).toBeTruthy();
  });

  it("types business errors with the shared code and the server message", async () => {
    reply(409, { error: { code: "SESSION_TAKEN", message: "Déjà prise." } });
    const err = (await api("/api/x").catch((e) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: "SESSION_TAKEN", status: 409, message: "Déjà prise." });
    expect(err.is("SESSION_LOCKED", "SESSION_TAKEN")).toBe(true);
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });

  it("UNAUTHENTICATED → login handler; INVALID_CREDENTIALS (also 401) does not", async () => {
    reply(401, { error: { code: "UNAUTHENTICATED", message: "Connexion requise." } });
    await expect(api("/api/x")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
    reply(401, { error: { code: "INVALID_CREDENTIALS", message: "Non." } });
    await expect(api("/api/auth/login", { body: {} })).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it("PASSWORD_CHANGE_REQUIRED → change-password handler", async () => {
    reply(403, { error: { code: "PASSWORD_CHANGE_REQUIRED", message: "Change-le." } });
    await expect(api("/api/today")).rejects.toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" });
    expect(onPasswordChangeRequired).toHaveBeenCalledTimes(1);
  });

  it("unknown code or unreadable body → INTERNAL_ERROR; offline → NETWORK; 204 → undefined", async () => {
    reply(502);
    await expect(api("/api/x")).rejects.toMatchObject({ code: "INTERNAL_ERROR", status: 502 });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(api("/api/x")).rejects.toMatchObject({ code: "NETWORK" });
    reply(204);
    await expect(api("/api/x", { method: "POST" })).resolves.toBeUndefined();
  });
});
