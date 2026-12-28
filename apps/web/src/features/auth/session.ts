import { IDLE_TIMEOUT_MS, userSchema, type User } from "@aquapresence/shared";
import { ApiError, api } from "../../lib/api";
import { confirmUntil, remainingTime, restoreClock, setInteraction } from "./idle";

export const PROFILE_KEY = "aq_user";
let fresh: string | null = null;
export function justAuthenticated(id: string, consume = false) {
  const result = fresh === id;
  if (consume) fresh = null;
  return result;
}
const PENDING = "logout-pending";
const MAX_AGE = 12 * 3_600_000; // Absolute cap for an unverified offline profile.
let logoutRequest: Promise<void> | null = null;
let pendingInMemory = false;

export function pendingLogout() {
  try {
    return pendingInMemory || localStorage.getItem(PROFILE_KEY) === PENDING;
  } catch {
    return pendingInMemory;
  }
}

// The profile is only for offline attendance. The token stays in its HttpOnly cookie.
export function readProfile(): User | null {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? "null");
    const age = Date.now() - raw.verifiedAt;
    if (!Number.isFinite(age) || age < 0 || age >= MAX_AGE) return null;
    const user = userSchema.parse(raw.user);
    return user.active && remainingTime(user.id) > 0 ? user : null;
  } catch {
    return null;
  }
}

export function storeProfile(user: User | null, start = false) {
  if (pendingLogout()) return;
  if (!user) fresh = null;
  if (user && start) {
    fresh = user.id;
    setInteraction(user.id);
    confirmUntil(user.id, Date.now() + IDLE_TIMEOUT_MS);
  }
  const profile = user
    ? JSON.stringify({ user: userSchema.parse(user), verifiedAt: Date.now() })
    : null;
  try {
    if (profile) localStorage.setItem(PROFILE_KEY, profile);
    else localStorage.removeItem(PROFILE_KEY);
  } catch {
    // Quota exceeded or persistent storage disabled. Avoid falling back to an old account.
    try {
      localStorage.removeItem(PROFILE_KEY);
    } catch {
      /* Storage is inaccessible. */
    }
  }
}

// Never restore an unrevoked cookie after an offline logout, even across a browser restart.
export function beginLogout() {
  try {
    localStorage.setItem(PROFILE_KEY, PENDING);
  } catch {
    pendingInMemory = true;
  }
}

export async function finishLogout() {
  if (!pendingLogout()) return;
  return (logoutRequest ??= api("/api/auth/logout", { method: "POST" })
    .then(() => {
      pendingInMemory = false;
      try {
        if (localStorage.getItem(PROFILE_KEY) === PENDING) localStorage.removeItem(PROFILE_KEY);
      } catch {
        /* The server has already revoked the cookie. */
      }
    })
    .finally(() => {
      logoutRequest = null;
    }));
}

export async function fetchMe({ signal }: { signal: AbortSignal }): Promise<User | null> {
  if (pendingLogout()) {
    await finishLogout().catch(() => undefined); // retry on reconnect or before the next login
    return null;
  }
  try {
    const requestedAt = Date.now();
    const res = await api<{ user: User; remainingMs?: number }>("/api/auth/me", { signal });
    if (signal.aborted || pendingLogout()) return null;
    const user = userSchema.parse(res.user);
    restoreClock(user.id, res.remainingMs ?? IDLE_TIMEOUT_MS, requestedAt);
    storeProfile(user);
    return user;
  } catch (e) {
    if (e instanceof ApiError && e.is("NETWORK")) {
      const cached = readProfile();
      if (!cached) storeProfile(null);
      return cached;
    }
    if (e instanceof ApiError && e.is("UNAUTHENTICATED")) {
      storeProfile(null);
      return null;
    }
    throw e;
  }
}
