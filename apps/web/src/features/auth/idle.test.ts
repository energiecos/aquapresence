import { IDLE_TIMEOUT_MS, uuidv7 } from "@aquapresence/shared";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  afterNoGesture,
  confirmUntil,
  lockSlot,
  setInteraction,
  restoreClock,
  watchInactivity,
  remainingTime,
} from "./idle";

const events = new Map<string, (event: unknown) => void>();
beforeEach(() => {
  vi.useFakeTimers();
  const store = new Map<string, string>();
  const target = {
    addEventListener: (key: string, fn: (event: unknown) => void) => events.set(key, fn),
    removeEventListener: (key: string) => events.delete(key),
  };
  vi.stubGlobal("document", target);
  vi.stubGlobal("window", target);
  vi.stubGlobal("localStorage", {
    setItem: (k: string, v: string) => store.set(k, v),
    getItem: (k: string) => store.get(k),
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  events.clear();
});

it("une reprise avec le seul cookie ne repousse pas l’échéance", () => {
  const id = uuidv7();
  const expire = vi.fn();
  restoreClock(id, 50_000, Date.now());
  const stop = watchInactivity(id, expire);
  vi.advanceTimersByTime(40_000);
  events.get("focus")!({});
  events.get("pointerdown")!({ isTrusted: false });
  vi.advanceTimersByTime(10_000);
  expect(expire).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
  stop();
  expect(events.size).toBe(0);
});

it("saisie locale et activité dans un autre onglet partagent le même délai", () => {
  const id = uuidv7();
  const expire = vi.fn();
  setInteraction(id);
  const stop = watchInactivity(id, expire);
  vi.advanceTimersByTime(IDLE_TIMEOUT_MS - 1);
  events.get("keydown")!({ isTrusted: true });
  expect(fetch).toHaveBeenCalledWith(
    "/api/auth/activity",
    expect.objectContaining({ method: "POST" }),
  );
  vi.advanceTimersByTime(IDLE_TIMEOUT_MS - 1);
  localStorage.setItem("aq_last_interaction", JSON.stringify({ id, at: Date.now() }));
  events.get("storage")!({ key: "aq_last_interaction" });
  vi.advanceTimersByTime(IDLE_TIMEOUT_MS - 1);
  expect(expire).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(1);
  expect(expire).toHaveBeenCalledOnce();
  stop();
});

it("le premier geste après une veille trop longue n’ouvre pas la session", () => {
  const id = uuidv7();
  const expire = vi.fn();
  setInteraction(id);
  const stop = watchInactivity(id, expire);
  vi.setSystemTime(Date.now() + IDLE_TIMEOUT_MS + 1);
  events.get("pointerdown")!({ isTrusted: true });
  events.get("pageshow")!({});
  expect(expire).toHaveBeenCalledOnce();
  expect(remainingTime(id)).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
  stop();
});

it("le verrou ignore les gestes et conserve l’échéance confirmée par le serveur", () => {
  const id = uuidv7();
  const expire = vi.fn();
  localStorage.setItem(lockSlot(id), "{}");
  setInteraction(id);
  confirmUntil(id, Date.now() + 10000);
  const stop = watchInactivity(id, expire);
  Object.assign(document, { getElementById: () => ({}) });
  vi.advanceTimersByTime(8000);
  events.get("pointerdown")!({ isTrusted: true });
  expect(fetch).not.toHaveBeenCalled();
  expect(remainingTime(id)).toBe(IDLE_TIMEOUT_MS - 8000);
  vi.advanceTimersByTime(2000);
  expect(expire).toHaveBeenCalledOnce();
  stop();
});

describe("afterNoGesture (verrou après inactivité)", () => {
  it("se déclenche sans geste réel et repart à chaque geste", () => {
    const fire = vi.fn();
    const stop = afterNoGesture(5_000, fire);
    vi.advanceTimersByTime(4_000);
    events.get("pointerdown")!({ isTrusted: true });
    events.get("keydown")!({ isTrusted: false });
    vi.advanceTimersByTime(4_000);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(fire).toHaveBeenCalledOnce();
    stop();
    expect(events.has("pointerdown")).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(fire).toHaveBeenCalledOnce();
  });
});
