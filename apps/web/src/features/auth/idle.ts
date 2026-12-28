import { IDLE_TIMEOUT_MS } from "@aquapresence/shared";
import { api } from "../../lib/api";

export const lockSlot = (id: string) => "aq.deviceLock." + id;
export const confirmedKey = (id: string) => "aq.confirmed." + id;
export function confirmUntil(id: string, at: number) {
  try {
    localStorage.setItem(confirmedKey(id), String(at));
  } catch {
    /* No offline unlock. */
  }
}
export function confirmedTime(id: string) {
  try {
    const ms = Number(localStorage.getItem(confirmedKey(id))) - Date.now();
    return ms > 0 && ms <= IDLE_TIMEOUT_MS ? ms : 0;
  } catch {
    return 0;
  }
}
const KEY = "aq_last_interaction";
let memory: { id: string; at: number } | null = null;

export function setInteraction(id: string, at = Date.now()) {
  memory = { id, at };
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // Private browsing or quota exhausted.
  }
}

function lastInteraction(id: string) {
  let at = memory?.id === id ? memory.at : 0;
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (stored?.id === id && Number.isFinite(stored.at)) at = Math.max(at, stored.at);
  } catch {
    // No persistent storage available.
  }
  return at;
}

export function remainingTime(id: string) {
  const age = Date.now() - lastInteraction(id);
  return age >= 0 ? Math.max(0, IDLE_TIMEOUT_MS - age) : 0;
}

/** Re-opening with only a cookie uses its remaining lifetime, never a new timeout. */
export function restoreClock(id: string, remainingMs: number, requestedAt: number) {
  confirmUntil(id, requestedAt + Math.min(IDLE_TIMEOUT_MS, remainingMs));
  const serverActivity = requestedAt - IDLE_TIMEOUT_MS + Math.min(IDLE_TIMEOUT_MS, remainingMs);
  if (!remainingTime(id) || lastInteraction(id) < serverActivity - 2_000)
    setInteraction(id, serverActivity);
}

/** Polling, focus and visibility events never count as a user gesture. */
export function watchInactivity(id: string, expire: () => void) {
  let timeout: ReturnType<typeof setTimeout>;
  let trailing: ReturnType<typeof setTimeout>;
  let lastSent = 0;
  let lastRecorded = 0;
  let stopped = false;
  const check = () => {
    if (stopped) return false;
    clearTimeout(timeout);
    let delay = remainingTime(id);
    try {
      if (localStorage.getItem(lockSlot(id))) delay = Math.min(delay, confirmedTime(id));
    } catch {
      /* Storage unavailable. */
    }
    if (delay <= 0) {
      stopped = true;
      clearTimeout(trailing);
      expire();
      return false;
    }
    timeout = setTimeout(check, delay);
    return true;
  };
  const send = () => {
    // Discard deferred browser timers coming back from suspension.
    if (
      stopped ||
      document.getElementById?.("device-lock") ||
      Date.now() - lastInteraction(id) > 3_000
    )
      return;
    lastSent = Date.now();
    const sent = lastSent;
    void api("/api/auth/activity", { method: "POST", syncOwner: id })
      .then(() => {
        if (!stopped) {
          confirmUntil(id, sent + IDLE_TIMEOUT_MS);
          check();
        }
      })
      .catch(() => {
        // 401 is handled globally. Offline users retain only the local idle timeout.
      });
  };
  const gesture = (event: Event) => {
    if (!event.isTrusted || document.getElementById?.("device-lock")) return;
    // Avoid synchronous writes for every frame of a scrolling gesture.
    const now = Date.now();
    if (now >= lastRecorded && now - lastRecorded < 250) return;
    if (!check()) return;
    lastRecorded = now;
    setInteraction(id);
    check();
    clearTimeout(trailing);
    if (Date.now() - lastSent >= 15_000) send();
    else trailing = setTimeout(send, 1_000);
  };
  const shared = (event: StorageEvent) => {
    if (event.key === KEY || event.key === confirmedKey(id)) check();
  };
  const events = ["pointerdown", "keydown", "wheel", "touchmove", "input"];
  for (const name of events)
    window.addEventListener(name, gesture, { capture: true, passive: true });
  window.addEventListener("storage", shared);
  window.addEventListener("pageshow", check);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  check();
  return () => {
    stopped = true;
    clearTimeout(timeout);
    clearTimeout(trailing);
    for (const name of events) window.removeEventListener(name, gesture, true);
    window.removeEventListener("storage", shared);
    window.removeEventListener("pageshow", check);
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}

const GESTURES = ["pointerdown", "keydown", "wheel", "touchmove", "input"];
/** Calls `fire` after `ms` without a user gesture in this tab; each gesture restarts the delay. */
export function afterNoGesture(ms: number, fire: () => void) {
  let timer = setTimeout(fire, ms);
  const gesture = (event: Event) => {
    if (!event.isTrusted) return; // a script cannot keep the screen open
    clearTimeout(timer);
    timer = setTimeout(fire, ms);
  };
  for (const name of GESTURES)
    window.addEventListener(name, gesture, { capture: true, passive: true });
  return () => {
    clearTimeout(timer);
    for (const name of GESTURES) window.removeEventListener(name, gesture, true);
  };
}
