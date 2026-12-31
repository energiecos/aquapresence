// Sync engine (SPEC §8): push the outbox in order, then pull the server state. One singleton.
// No Background Sync (absent on iOS): triggers are start, `online`, tab visible, a 30 s timer, the manual button.
import {
  addDays,
  bootstrapSchema,
  pushResultSchema,
  toParisDate,
  type Bootstrap,
  type PushResult,
  type Swimmer,
} from "@aquapresence/shared";
import { liveQuery } from "dexie";
import { useSyncExternalStore } from "react";
import { ApiError, api } from "../lib/api";
import { db, getMeta, setMeta, SYNC_FIELDS, type OutboxRow } from "./dexie";
import { keepTrainingFiles } from "./files";

const BATCH_SIZE = 50;
const TICK_MS = 30_000;
const SOON_MS = 300; // a local write leaves after this pause: a burst of taps goes in one push
const MAX_BACKOFF_MS = 60_000;
const PAST_DAYS = 30; // same window as the server's bootstrap

// --- observable state (the indicator reads it; counts come from the outbox itself) ---
type SyncPhase = "idle" | "syncing" | "offline" | "error" | "auth";
type SyncState = { phase: SyncPhase; error?: string };
let state: SyncState = { phase: "idle" };
const listeners = new Set<() => void>();
const setState = (s: SyncState) => {
  state = s;
  listeners.forEach((l) => l());
};
const getSyncState = () => state;
export const useSyncState = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), getSyncState);

const isAuthError = (e: unknown) =>
  e instanceof ApiError && e.is("UNAUTHENTICATED", "PASSWORD_CHANGE_REQUIRED");
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Erreur inconnue.");

// --- push ---
/** Applied → gone. Rejected → `conflict`, kept (never dropped); an assignment rejection also shows the real coach. */
async function settle(userId: string | undefined, res: PushResult) {
  await db.transaction("rw", db.outbox, db.sessions, db.meta, async () => {
    if ((await getMeta("userId")) !== userId) return;
    await db.outbox.bulkDelete(res.applied);
    for (const rej of res.rejected) {
      const row = await db.outbox.get(rej.id);
      if (!row) continue;
      const verdict = {
        state: "conflict" as const,
        code: rej.code,
        lastError: rej.message,
        serverState: rej.serverState,
      };
      await db.outbox.update(row.id, verdict);
      const ss = rej.serverState;
      if (!row.sessionId || !ss) continue;
      await db.sessions.update(row.sessionId, { coachId: ss.coachId, coachLocked: ss.locked }); // undo the optimistic assignment
      // The server only cascades inside one batch: do the same for what is still queued. Not when the
      // rejection leaves the session mine (a refused release of a locked session): the rest would pass.
      if (row.type.match(/^session\.(create|claim|takeover)$/) || ss.coachId !== userId) {
        await db.outbox
          .where("sessionId")
          .equals(row.sessionId)
          .filter((r) => r.state === "pending")
          .modify(verdict);
      }
    }
    // No serverState = nothing to patch locally: the next pull will be a full one.
    if (res.rejected.some((r) => !r.serverState)) await setMeta({ key: "needFull", value: true });
  });
}

async function pushAll(userId: string, signal: AbortSignal) {
  for (;;) {
    const batch = (await db.outbox.where("state").equals("pending").sortBy("id")).slice(
      0,
      BATCH_SIZE,
    );
    signal.throwIfAborted();
    if (!batch.length || userId !== (await getMeta("userId"))) return;
    let res: PushResult;
    try {
      res = await api("/api/sync/push", {
        body: {
          mutations: batch.map(({ id, type, payload, clientUpdatedAt }) => ({
            id,
            type,
            payload,
            clientUpdatedAt,
          })),
        },
        schema: pushResultSchema,
        signal,
        syncOwner: userId,
      });
    } catch (e) {
      // Same ids are sent again next time: the server is idempotent (processed_mutations).
      if (!signal.aborted && !isAuthError(e)) {
        await db.outbox.bulkUpdate(
          batch.map((r) => ({
            key: r.id,
            changes: { attempts: r.attempts + 1, lastError: messageOf(e) },
          })),
        );
      }
      throw e;
    }
    signal.throwIfAborted();
    await settle(userId, res);
    signal.throwIfAborted();
    startedAt = Date.now();
    if (!res.applied.length && !res.rejected.length) throw new Error("Réponse de synchro vide.");
  }
}

// --- pull ---
const swimmerIdOf = (r: OutboxRow) => {
  const p = r.payload as { id?: string; swimmerId?: string };
  return r.type === "swimmer.create" ? p.id : p.swimmerId;
};

/**
 * Merges a bootstrap. What the user did and the server has not seen yet wins: sessions with a pending
 * mutation, any roll call still in the outbox (sent or in conflict), swimmers touched by the outbox.
 */
export async function applyBootstrap(b: Bootstrap, owner?: string, signal?: AbortSignal) {
  await db.transaction("rw", db.tables, async () => {
    signal?.throwIfAborted();
    if (owner && (await getMeta("userId")) !== owner) return;
    const queue = await db.outbox.toArray();
    const ids = (rows: OutboxRow[], pick: (r: OutboxRow) => string | undefined) =>
      new Set(rows.map(pick).filter((x): x is string => !!x));
    const keepSession = ids(
      queue.filter((r) => r.state === "pending" || r.type === "session.create"),
      (r) => r.sessionId,
    );
    const keepCall = ids(
      queue.filter((r) => r.type.startsWith("attendance.")),
      (r) => r.sessionId,
    );
    for (const id of keepSession) keepCall.add(id);
    const keepSwimmer = ids(queue, swimmerIdOf);

    // A group can now disappear with its entire schedule. Keep the outbox for conflict resolution.
    const groupIds = b.full ? b.groups.map((g) => g.id) : b.groupIds;
    if (groupIds) {
      const current = new Set(groupIds);
      const known = new Set(await db.groups.toCollection().primaryKeys());
      if (b.full) {
        // Drafts restored after a user switch may have no cached group row.
        for (const table of [db.sessions, db.swimmers]) {
          for (const row of await table.toArray()) known.add(row.groupId);
        }
      }
      const removed = [...known].filter((id) => !current.has(id));
      if (removed.length) {
        const sessions = await db.sessions.where("groupId").anyOf(removed).primaryKeys();
        await db.attendance.where("sessionId").anyOf(sessions).delete();
        await db.sessions.bulkDelete(sessions);
        await db.slots.where("groupId").anyOf(removed).delete();
        await db.swimmers.where("groupId").anyOf(removed).delete();
        await db.groups.bulkDelete(removed);
      }
    }
    if (b.full) {
      await Promise.all([db.groups, db.slots, db.coaches, db.seasons].map((t) => t.clear()));
      await db.swimmers.filter((s) => !keepSwimmer.has(s.id)).delete();
      await db.sessions.filter((s) => !keepSession.has(s.id)).delete();
      await db.attendance.filter((a) => !keepCall.has(a.sessionId)).delete();
    }
    await db.groups.bulkPut(b.groups);
    await db.slots.bulkPut(b.slots);
    if (!b.full && b.completeRoster) await db.coaches.clear();
    await db.coaches.bulkPut(b.coaches);
    await db.seasons.bulkPut(b.seasons);
    await db.swimmers.bulkPut(b.swimmers.filter((s) => !!s.deletedAt || !keepSwimmer.has(s.id)));

    const incoming = b.sessions.filter((s) => !keepSession.has(s.id));
    const gone = incoming.filter((s) => s.deletedAt).map((s) => s.id);
    // A removed session stays marked: offline, its slot must not create it again (every reader skips it).
    await db.sessions.bulkPut(incoming);
    // The server sends a session's whole roll call: replace it, unless the local one is not sent yet.
    const replace = new Set(incoming.map((s) => s.id).filter((id) => !keepCall.has(id)));
    await db.attendance
      .where("sessionId")
      .anyOf([...replace])
      .delete();
    await db.attendance.bulkPut(
      b.attendance.filter((a) => replace.has(a.sessionId) && !gone.includes(a.sessionId)),
    );

    // Sessions that left the J-30 window.
    const cutoff = addDays(toParisDate(new Date().toISOString()), -PAST_DAYS);
    const old = (await db.sessions.where("date").below(cutoff).primaryKeys()).filter(
      (id) => !keepCall.has(id),
    );
    await db.sessions.bulkDelete(old);
    await db.attendance.where("sessionId").anyOf(old).delete();

    await setMeta({ key: "absences", value: b.absences });
    await setMeta({ key: "venues", value: b.venues ?? [] });
    await setMeta({ key: "lanes", value: b.lanes });
    await setMeta({ key: "closures", value: b.closures ?? [] });
    await setMeta({ key: "since", value: b.serverTime });
    await setMeta({ key: "needFull", value: false });
    await setMeta({ key: "fields", value: SYNC_FIELDS });
  });
}

async function pull(userId: string, signal: AbortSignal, full: boolean) {
  const outdated = (await getMeta("needFull")) || (await getMeta("fields")) !== SYNC_FIELDS;
  const since = full || outdated ? undefined : await getMeta("since");
  const url = `/api/sync/bootstrap${since ? `?since=${encodeURIComponent(since)}` : ""}`;
  const data = await api(url, { schema: bootstrapSchema, signal, syncOwner: userId });
  signal.throwIfAborted();
  await applyBootstrap(data, userId, signal);
}

/** Only commit a deletion online, after sending local additions and edits. */
export async function deleteSwimmer(userId: string, selected: Swimmer) {
  await syncNow(true);
  if (state.phase !== "idle")
    throw new Error("Synchronise l’application en ligne avant de supprimer la fiche.");
  if ((await getMeta("userId")) !== userId) throw new Error("Compte modifié. Recharge la page.");
  const current = await db.swimmers.get(selected.id);
  if (!current || current.deletedAt) return;
  if (
    current.firstName !== selected.firstName ||
    current.lastName !== selected.lastName ||
    current.groupId !== selected.groupId ||
    current.archived !== selected.archived
  )
    throw new Error("La fiche a changé. Ferme cette fenêtre et vérifie le nageur.");
  const pending = await db.outbox
    .filter(
      (r) =>
        swimmerIdOf(r) === selected.id ||
        (r.type === "attendance.upsert" &&
          (r.payload as { entries: { swimmerId: string }[] }).entries.some(
            (e) => e.swimmerId === selected.id,
          )),
    )
    .first();
  if (pending)
    throw new Error(
      "Une modification de ce nageur reste à synchroniser. Vérifie les conflits avant de réessayer.",
    );
  await api("/api/swimmers/" + selected.id, {
    method: "DELETE",
    syncOwner: userId,
    body: { updatedAt: current.updatedAt },
  });
  await syncNow(true);
}

// --- engine ---
let inFlight: Promise<void> | null = null; // anti-concurrency lock
let startedAt = 0;
let refreshQueued = false;
let failures = 0;
let retryAt = 0; // exponential backoff: only the timer respects it, a manual or `online` sync goes now

let controller = new AbortController();
function stopRequests() {
  controller.abort();
  controller = new AbortController();
  inFlight = null;
  refreshQueued = false;
  failures = retryAt = 0;
}
async function run(signal: AbortSignal, full: boolean) {
  startedAt = Date.now();
  setState({ phase: "syncing" });
  try {
    if (!db.isOpen()) await db.open();
    const owner = await getMeta("userId");
    signal.throwIfAborted();
    if (!owner) return setState({ phase: "auth" });
    await pushAll(owner, signal);
    signal.throwIfAborted();
    await pull(owner, signal, full);
    signal.throwIfAborted(); // only once the queue is empty: a pull never overwrites what is not sent
    failures = 0;
    retryAt = 0;
    setState({ phase: "idle" });
    void keepTrainingFiles(owner, signal);
  } catch (e) {
    if (signal.aborted) return;
    // 401: queue kept, no retry loop; the login screen shows and the engine restarts after login.
    if (isAuthError(e)) return setState({ phase: "auth" });
    retryAt = Date.now() + Math.min(5_000 * 2 ** failures++, MAX_BACKOFF_MS);
    setState(
      e instanceof ApiError && e.is("NETWORK")
        ? { phase: "offline" }
        : { phase: "error", error: messageOf(e) },
    );
  }
}

/** Syncs now (a sync already running is joined, not doubled). */
export function syncNow(afterCurrent = false): Promise<void> {
  if (inFlight && Date.now() - startedAt > 45_000) stopRequests();
  if (inFlight && afterCurrent) refreshQueued = true;
  return startRequest(false);
}

/** Re-read the full window while preserving outstanding edits and conflicts. */
export function restartSync() {
  stopRequests();
  return startRequest(true);
}

function startRequest(full: boolean): Promise<void> {
  if (inFlight) return inFlight;
  const signal = controller.signal;
  inFlight = run(signal, full).finally(() => {
    if (signal.aborted) return;
    inFlight = null;
    const again = refreshQueued;
    refreshQueued = false;
    if (again && state.phase === "idle") return syncNow();
  });
  return inFlight;
}

export const draftDays = 7;
async function pruneDrafts() {
  const now = Date.now();
  // Existing drafts get a full grace period from the upgrade.
  await db.drafts.filter((d) => !d.parkedAt).modify({ parkedAt: now });
  await db.drafts.filter((d) => !!d.parkedAt && now - d.parkedAt >= draftDays * 86400000).delete();
}

// Also run while signed out. A suspended PWA cannot rely on its timers being fired.
// Only parked drafts are in scope. Never drop an active account's pending edits.
export function watchDraftExpiry(onError: () => void) {
  let running = false,
    disposed = false;
  const check = () => {
    if (disposed || running || document.visibilityState === "hidden") return;
    running = true;
    void db
      .transaction("rw", db.drafts, pruneDrafts)
      .catch(() => {
        if (!disposed) onError();
      })
      .finally(() => {
        running = false;
      });
  };
  check();
  const timer = setInterval(check, 15 * 60_000);
  window.addEventListener("pageshow", check);
  document.addEventListener("visibilitychange", check);
  document.addEventListener("resume", check);
  return () => {
    disposed = true;
    clearInterval(timer);
    window.removeEventListener("pageshow", check);
    document.removeEventListener("visibilitychange", check);
    document.removeEventListener("resume", check);
  };
}

// Park only records affected by unsent edits, keyed by their owner. All other data is disposable.
async function detach(owner: string | undefined) {
  await pruneDrafts();
  const outbox = await db.outbox.toArray();
  if (owner && outbox.length) {
    const sessions = new Set(outbox.map((r) => r.sessionId));
    const swimmers = new Set(outbox.map(swimmerIdOf));
    await db.drafts.put({
      parkedAt: Date.now(),
      userId: owner,
      outbox,
      sessions: await db.sessions.filter((s) => sessions.has(s.id)).toArray(),
      swimmers: await db.swimmers.filter((s) => swimmers.has(s.id)).toArray(),
      attendance: await db.attendance.filter((a) => sessions.has(a.sessionId)).toArray(),
    });
  }
  await Promise.all(db.tables.filter((t) => t.name !== "drafts").map((t) => t.clear()));
}

export function clearSyncedData() {
  stopRequests();
  return db.transaction("rw", db.tables, async () => detach(await getMeta("userId")));
}

/** Lost device: erases these accounts, parked and unsent entries included. Others are untouched. */
export async function eraseAccounts(ids: string[]) {
  if (ids.includes((await getMeta("userId")) ?? "")) stopRequests();
  await db.transaction("rw", db.tables, async () => {
    await db.drafts.bulkDelete(ids);
    if (ids.includes((await getMeta("userId")) ?? ""))
      await Promise.all(db.tables.filter((t) => t.name !== "drafts").map((t) => t.clear()));
  });
}

export async function adoptUser(userId: string, role = "coach") {
  await db.transaction("rw", db.tables, async () => {
    await pruneDrafts();
    const owner = await getMeta("userId");
    if (
      owner !== userId ||
      role !== (await getMeta("role")) ||
      (role === "coach" && !(await getMeta("scopedGroups")))
    ) {
      await detach(owner);
      const drafts = await db.drafts.get(userId);
      if (drafts) {
        if (role !== "admin") {
          for (const s of drafts.swimmers) {
            if (s.birthDate) s.birthDatePrivate = true;
            s.birthDate = null;
          }
          for (const r of drafts.outbox) {
            if (!r.type.startsWith("swimmer.")) continue;
            const payload = r.payload as { birthDate?: string | null; emergency?: object | null };
            if (payload.birthDate || payload.emergency !== undefined) {
              r.state = "conflict";
              r.lastError =
                "Droits modifiés. Demande à un administrateur de vérifier la date de naissance et le contact d’urgence.";
              r.code = "FORBIDDEN";
            }
            delete payload.birthDate;
            delete payload.emergency;
          }
        }
        await db.outbox.bulkPut(drafts.outbox);
        await db.sessions.bulkPut(drafts.sessions);
        await db.swimmers.bulkPut(drafts.swimmers);
        await db.attendance.bulkPut(drafts.attendance);
        await db.drafts.delete(userId);
      }
    }
    await setMeta({ key: "userId", value: userId });
    await setMeta({ key: "role", value: role });
    await setMeta({ key: "scopedGroups", value: true });
  });
}

async function requestPersistence() {
  if ((await getMeta("persistAsked")) || !navigator.storage?.persist) return;
  await setMeta({ key: "persistAsked", value: true });
  await navigator.storage.persist().catch(() => false);
}

/** Wires the triggers; returns the cleanup. Call once the user is known. */
export function startSync(
  userId: string,
  role = "coach",
  onReady?: () => void,
  onError?: (message: string) => void,
): () => void {
  let stopped = false;
  let ready = false;
  const go = (afterCurrent = false) => {
    if (ready && !stopped) void syncNow(afterCurrent);
  };
  const wake = () => {
    if (document.visibilityState !== "visible" || !ready || stopped) return;
    if (inFlight && Date.now() - startedAt > 5_000) stopRequests();
    go();
  };
  const onOffline = () => {
    stopRequests();
    setState({ phase: "offline" });
  };
  const tick = (write = false) => {
    if (state.phase === "auth" || Date.now() < retryAt) return;
    if (write || retryAt || Date.now() - startedAt >= TICK_MS) go(write);
  };

  // Flush local edits promptly. Retrying an interrupted push reuses its mutation IDs.
  let soon: ReturnType<typeof setTimeout> | undefined;
  let writes: { unsubscribe(): void } | undefined;
  void adoptUser(userId, role)
    .then(() => {
      if (stopped) return; // and never before adoptUser: another account's queue may be wiped first
      ready = true;
      onReady?.();
      void requestPersistence().catch(() => undefined);
      go();
      writes = liveQuery(() => db.outbox.where("state").equals("pending").count()).subscribe(
        (n) => {
          clearTimeout(soon);
          if (n) soon = setTimeout(() => tick(true), SOON_MS);
        },
      );
    })
    .catch(() => {
      if (!stopped)
        onError?.(
          "Impossible d’ouvrir le stockage local. Vérifie l’espace libre et les autorisations du navigateur puis réessaie.",
        );
    });
  window.addEventListener("online", wake);
  window.addEventListener("pageshow", wake);
  window.addEventListener("focus", wake);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", wake);
  document.addEventListener("resume", wake);
  const timer = setInterval(() => {
    if (document.visibilityState === "visible") tick();
  }, 5_000);
  return () => {
    stopped = true;
    stopRequests();
    window.removeEventListener("online", wake);
    window.removeEventListener("pageshow", wake);
    window.removeEventListener("focus", wake);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", wake);
    document.removeEventListener("resume", wake);
    clearInterval(timer);
    clearTimeout(soon);
    writes?.unsubscribe();
  };
}
