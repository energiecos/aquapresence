import { IDLE_TIMEOUT_MS, uuidv7, type User } from "@aquapresence/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  beginLogout,
  fetchMe,
  finishLogout,
  PROFILE_KEY,
  readProfile,
  storeProfile,
} from "./session";

const user: User = {
  id: uuidv7(),
  username: "boss",
  displayName: "Admin",
  active: true,
  role: "admin",
  mustChangePassword: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};
const check = () => fetchMe({ signal: new AbortController().signal });
const offline = () => vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Offline")));

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
  offline();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("profil de secours hors ligne", () => {
  it("une indisponibilité du stockage n’empêche pas la déconnexion du serveur", async () => {
    vi.stubGlobal("localStorage", undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    beginLogout();
    await finishLogout();
    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/logout",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("autorise un profil actif récemment vérifié, jamais un profil désactivé ou expiré", async () => {
    vi.useFakeTimers();
    storeProfile(user, true);
    expect(await check()).toEqual(user);
    vi.setSystemTime(Date.now() + IDLE_TIMEOUT_MS);
    expect(await check()).toBeNull();
    storeProfile({ ...user, active: false }, true);
    expect(await check()).toBeNull();
  });

  it("bloque une restauration par cookie après déconnexion hors ligne et réessaie dès le retour du réseau", async () => {
    storeProfile(user, true);
    beginLogout();
    await expect(finishLogout()).rejects.toMatchObject({ code: "NETWORK" });
    expect(await check()).toBeNull();
    expect(readProfile()).toBeNull();
    storeProfile(user, true); // a profile request that was still in flight
    expect(readProfile()).toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    expect(await check()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/logout",
      expect.objectContaining({ method: "POST" }),
    );
    expect(localStorage.getItem(PROFILE_KEY)).toBeNull();
  });

  it("ne reprend jamais un ancien profil administrateur après rétrogradation ou révocation", async () => {
    storeProfile(user, true);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ user: { ...user, role: "coach" } })),
    );
    await check();
    offline();
    expect((await check())?.role).toBe("coach");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(Response.json({ error: { code: "UNAUTHENTICATED" } }, { status: 401 })),
    );
    expect(await check()).toBeNull();
    offline();
    expect(await check()).toBeNull();
  });
});
