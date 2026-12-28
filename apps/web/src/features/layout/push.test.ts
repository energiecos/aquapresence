import { afterEach, beforeEach, expect, it, vi } from "vitest";

const removeDevice = vi.fn();
vi.mock("../auth/device", () => ({ removeDevice, decode: vi.fn() }));
const { leavePush, localPush } = await import("./push");

const unsubscribe = vi.fn().mockResolvedValue(true);
beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: async () => ({
        active: {},
        pushManager: { getSubscription: async () => ({ unsubscribe }) },
      }),
    },
  });
  localStorage.setItem("aq.background", JSON.stringify({ owner: "me", id: "alert-1" }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("une déconnexion volontaire retire les alertes de l’appareil, même hors ligne", async () => {
  removeDevice.mockRejectedValueOnce(new TypeError("Offline"));
  await leavePush("me");
  expect(removeDevice).toHaveBeenCalledWith("me", "alerts", "alert-1", expect.any(AbortSignal));
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(localPush("me")).toBeNull();
});

it("ne touche pas aux alertes d’un autre compte", async () => {
  await leavePush("other");
  expect(removeDevice).not.toHaveBeenCalled();
  expect(unsubscribe).not.toHaveBeenCalled();
  expect(localPush("me")).toBe("alert-1");
});

it("ne bloque jamais la déconnexion : réseau muet et stockage indisponible", async () => {
  removeDevice.mockReturnValueOnce(new Promise(() => {}));
  vi.spyOn(AbortSignal, "timeout").mockImplementationOnce(() => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 10);
    return stop.signal;
  });
  localStorage.removeItem = () => {
    throw new Error("Stockage indisponible");
  };
  await expect(leavePush("me")).resolves.toBeUndefined();
});
