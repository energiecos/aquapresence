// Roll call of one session. Read: current team. Write: the session's coach or the admin (assertSessionWritable).
// Every write also bumps sessions.updated_at: the sync delta resends a touched session with its whole roll call.
import {
  MAX_ATTENDANCE_ENTRIES,
  type Mutation,
  type PutAttendanceInput,
} from "@aquapresence/shared";
import { and, count, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import type { Db, DbLike } from "../db/index.js";
import { attendance, enrollments, onDay, sessions, swimmers } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  assertSessionWritable,
  loadSessionForWrite,
  requireTeam,
  requireVisible,
} from "./access.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";

export function getAttendance(db: Db, user: AuthUser, sessionId: string) {
  requireVisible(db, user, loadSessionForWrite(db, sessionId).groupId); // 404 if unknown or deleted
  return db.select().from(attendance).where(eq(attendance.sessionId, sessionId)).all();
}

export function activeOn(date: string, seasonId: string) {
  return or(
    isNull(enrollments.swimmerId),
    and(
      eq(enrollments.seasonId, seasonId),
      sql`${date} between ${enrollments.startDate} and ${enrollments.endDate}`,
      onDay(date),
    ),
  );
}
/** A new mark requires an active group member. Existing marks survive transfers and archival. */
function checkWrite(db: Db, user: AuthUser, sessionId: string, ids: string[]) {
  const session = loadSessionForWrite(db, sessionId);
  requireTeam(db, user, session.groupId);
  assertSessionWritable(user, session);
  if (new Set(ids).size !== ids.length) {
    throw new AppError("VALIDATION_ERROR", "Un nageur apparaît deux fois dans l'appel.");
  }
  if (!ids.length) return;
  const eligible = db
    .select({ n: count() })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .leftJoin(
      attendance,
      and(eq(attendance.swimmerId, swimmers.id), eq(attendance.sessionId, sessionId)),
    )
    .where(
      and(
        inArray(swimmers.id, ids),
        isNull(swimmers.deletedAt),
        or(
          and(
            eq(swimmers.groupId, session.groupId),
            eq(swimmers.archived, false),
            activeOn(session.date, session.seasonId),
          ),
          isNotNull(attendance.swimmerId),
        ),
      ),
    )
    .get()!.n;
  if (eligible !== ids.length) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Un nageur est introuvable, archivé ou non inscrit dans ce groupe à cette date.",
    );
  }
}

const touchSession = (tx: DbLike, sessionId: string) =>
  tx
    .update(sessions)
    .set({ updatedAt: new Date().toISOString() })
    .where(eq(sessions.id, sessionId))
    .run();

/** Both PUT and sync use comparable UTC timestamps and cap clocks ahead of the server. */
function clientTime(iso: string, now: string) {
  const client = new Date(iso).toISOString();
  return client < now ? client : now;
}

/** Reject explicit completion of a partial sheet, including a failed earlier sync batch. */
export function assertCallComplete(db: DbLike, id: string, groupId: string) {
  const session = loadSessionForWrite(db, id);
  const missing = db
    .select({ id: swimmers.id })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .leftJoin(attendance, and(eq(attendance.sessionId, id), eq(attendance.swimmerId, swimmers.id)))
    .where(
      and(
        eq(swimmers.groupId, groupId),
        activeOn(session.date, session.seasonId),
        eq(swimmers.archived, false),
        isNull(swimmers.deletedAt),
        isNull(attendance.swimmerId),
      ),
    )
    .get();
  if (
    missing ||
    !db
      .select({ id: attendance.swimmerId })
      .from(attendance)
      .where(eq(attendance.sessionId, id))
      .get()
  )
    throw new AppError(
      "VALIDATION_ERROR",
      "Appel incomplet. Vérifie les pointages avant de terminer.",
    );
}

// Aggregate only. Never copy a swimmer name or a free-text note to the audit log.
function tally(tx: DbLike, id: string) {
  return Object.fromEntries(
    tx
      .select({ status: attendance.status, n: count() })
      .from(attendance)
      .where(eq(attendance.sessionId, id))
      .groupBy(attendance.status)
      .all()
      .map((row) => [row.status, row.n]),
  );
}

/** Full replacement in one transaction: swimmers absent from `entries` lose their mark. */
export function replaceAttendance(
  db: Db,
  user: AuthUser,
  sessionId: string,
  input: PutAttendanceInput,
) {
  const ids = input.entries.map((e) => e.swimmerId);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    checkWrite(db, user, sessionId, ids);
    const before = tally(tx, sessionId);
    // Full replacements must keep the anonymised marks that are absent from the editable roster.
    tx.delete(attendance)
      .where(
        and(
          eq(attendance.sessionId, sessionId),
          inArray(
            attendance.swimmerId,
            tx.select({ id: swimmers.id }).from(swimmers).where(isNull(swimmers.deletedAt)),
          ),
        ),
      )
      .run();
    touchSession(tx, sessionId);
    // Keep large replacements below SQLite's parameter limit, still in one transaction.
    for (let i = 0; i < ids.length; i += MAX_ATTENDANCE_ENTRIES) {
      const entries = input.entries.slice(i, i + MAX_ATTENDANCE_ENTRIES);
      tx.insert(attendance)
        .values(
          entries.map((e) => ({
            sessionId,
            swimmerId: e.swimmerId,
            status: e.status,
            comment: e.comment ?? null,
            updatedAt: clientTime(e.updatedAt, now),
            updatedBy: user.id,
          })),
        )
        .run();
    }
    const session = loadSessionForWrite(db, sessionId);
    if (session.status === "done") assertCallComplete(tx, sessionId, session.groupId);
    audit(tx, user.id, "attendance.replace", "session", sessionId, {
      before,
      after: tally(tx, sessionId),
    });
  });
  return getAttendance(db, user, sessionId);
}

/**
 * Sync `attendance.upsert`: last write wins per (session, swimmer) on the client timestamp.
 * The last distinct mutation wins a millisecond tie. Replay is filtered by processedMutations.
 */
export function upsertAttendance(
  db: Db,
  user: AuthUser,
  { sessionId, entries }: Extract<Mutation, { type: "attendance.upsert" }>["payload"],
  clientUpdatedAt: string,
) {
  checkWrite(
    db,
    user,
    sessionId,
    entries.map((e) => e.swimmerId),
  );
  const now = new Date().toISOString();
  const at = clientTime(clientUpdatedAt, now);
  db.transaction((tx) => {
    const before = tally(tx, sessionId);
    const changed = tx
      .insert(attendance)
      .values(
        entries.map((e) => ({
          sessionId,
          swimmerId: e.swimmerId,
          status: e.status,
          comment: e.comment ?? null,
          updatedAt: at,
          updatedBy: user.id,
        })),
      )
      .onConflictDoUpdate({
        target: [attendance.sessionId, attendance.swimmerId],
        set: {
          status: sql`excluded.status`,
          comment: sql`excluded.comment`,
          updatedAt: sql`excluded.updated_at`,
          updatedBy: sql`excluded.updated_by`,
        },
        // A pre-upgrade PUT could leave a future timestamp that would block every subsequent edit.
        setWhere: sql`excluded.updated_at >= ${attendance.updatedAt} OR ${attendance.updatedAt} > ${now}`,
      })
      .run();
    if (changed.changes) {
      touchSession(tx, sessionId);
      audit(tx, user.id, "attendance.upsert", "session", sessionId, {
        before,
        after: tally(tx, sessionId),
        changed: changed.changes,
      });
    }
  });
}

/** Undo of a first mark: back to "not called yet". A newer mark by someone else stays (last write wins). */
export function clearAttendance(
  db: Db,
  user: AuthUser,
  { sessionId, swimmerIds }: Extract<Mutation, { type: "attendance.clear" }>["payload"],
  clientUpdatedAt: string,
) {
  const session = loadSessionForWrite(db, sessionId);
  requireTeam(db, user, session.groupId);
  assertSessionWritable(user, session);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    const before = tally(tx, sessionId);
    const { changes } = tx
      .delete(attendance)
      .where(
        and(
          eq(attendance.sessionId, sessionId),
          inArray(attendance.swimmerId, swimmerIds),
          lte(attendance.updatedAt, clientTime(clientUpdatedAt, now)),
          // Anonymised marks of a deleted profile are history, not an entry to correct.
          inArray(
            attendance.swimmerId,
            tx.select({ id: swimmers.id }).from(swimmers).where(isNull(swimmers.deletedAt)),
          ),
        ),
      )
      .run();
    if (!changes) return;
    touchSession(tx, sessionId);
    if (session.status === "done") assertCallComplete(tx, sessionId, session.groupId);
    audit(tx, user.id, "attendance.clear", "session", sessionId, {
      before,
      after: tally(tx, sessionId),
      changed: changes,
    });
  });
}
