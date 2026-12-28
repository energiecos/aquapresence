import { gte, lt, or, isNull } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { syncContacts } from "../db/schema.js";
import { backupInProgress } from "./backupLock.js";

const cutoff = () => new Date(Date.now() - 30 * 86400000).toISOString();

// Keep one aggregate per account. Never interrupt a successful sync or invalidate
// the portable backup's concurrent-change check for a diagnostic write.
export function observe(db: Db, userId: string, kind: "pull" | "push" | "error", rejected = 0) {
  if (backupInProgress(db)) return;
  const now = new Date().toISOString();
  const fields = {
    contact: now,
    ...(kind === "pull" && { pull: now }),
    ...(kind === "push" && { pushed: now, rejected }),
    ...((kind === "error" || rejected > 0) && { lastError: now }),
  };
  try {
    db.insert(syncContacts)
      .values({ userId, ...fields })
      .onConflictDoUpdate({
        target: syncContacts.userId,
        set: fields,
        ...(kind === "pull" && { setWhere: ltOrMissingPull() }),
      })
      .run();
  } catch {
    console.warn("Indicateur de synchronisation indisponible.");
  }
}

// Coalesce repeated background refreshes, keeping the very first pull.
function ltOrMissingPull() {
  return or(
    isNull(syncContacts.pull),
    lt(syncContacts.pull, new Date(Date.now() - 60000).toISOString()),
  );
}

export function observations(db: Db) {
  const since = cutoff();
  return new Map(
    db
      .select()
      .from(syncContacts)
      .where(gte(syncContacts.contact, since))
      .all()
      .map(
        (r) =>
          [
            r.userId,
            {
              contact: r.contact,
              pull: r.pull && r.pull >= since ? r.pull : undefined,
              lastError: r.lastError && r.lastError >= since ? r.lastError : undefined,
              rejected: r.pushed && r.pushed >= since ? (r.rejected ?? undefined) : undefined,
            },
          ] as const,
      ),
  );
}

export function purgeSyncContacts(db: Db) {
  const since = cutoff();
  db.transaction((tx) => {
    tx.delete(syncContacts).where(lt(syncContacts.contact, since)).run();
    tx.update(syncContacts).set({ pull: null }).where(lt(syncContacts.pull, since)).run();
    tx.update(syncContacts).set({ lastError: null }).where(lt(syncContacts.lastError, since)).run();
    tx.update(syncContacts)
      .set({ pushed: null, rejected: null })
      .where(lt(syncContacts.pushed, since))
      .run();
  });
}
