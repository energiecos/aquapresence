// Admin-side assignment of a session's coach. Rules come from shared/assignment.ts, never re-implemented here.
import {
  dayFr,
  canAssign,
  sessionSchema,
  type AssignInput,
  type AssignSessionsInput,
} from "@aquapresence/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { Db, DbLike } from "../db/index.js";
import { attendance, groups, sessions, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { assertSessionWritable, loadSessionForWrite, requireTeam } from "./access.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { assertCoachSchedule } from "./coachPolicy.js";

export function assertActiveUser(db: DbLike, id: string): void {
  const u = db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, id), eq(users.active, true)))
    .get();
  if (!u) throw new AppError("VALIDATION_ERROR", "Entraîneur introuvable ou inactif.");
}

export function assertEligibleCoach(db: DbLike, id: string, groupId: string) {
  const member = db
    .select({ role: users.role, active: users.active })
    .from(users)
    .where(eq(users.id, id))
    .get();
  if (!member?.active) throw new AppError("VALIDATION_ERROR", "Entraîneur introuvable ou inactif.");
  if (member.role === "admin") return;
  const team = db.select({ ids: groups.coachIds }).from(groups).where(eq(groups.id, groupId)).get();
  if (!team?.ids.includes(id))
    throw new AppError(
      "VALIDATION_ERROR",
      "Ajoute d’abord cet entraîneur comme titulaire ou remplaçant du groupe.",
    );
}

/** Writes coach/lock and its audit entry. Returns false (and writes nothing) when already in that state. */
export function applyAssignment(
  db: DbLike,
  s: { id: string; coachId: string | null; coachLocked: boolean },
  to: { coachId: string | null; locked: boolean },
  adminId: string,
  reason?: string,
): boolean {
  const coachChanged = s.coachId !== to.coachId;
  if (!coachChanged && s.coachLocked === to.locked) return false;
  if (coachChanged && to.coachId)
    assertCoachSchedule(db, { ...loadSessionForWrite(db, s.id), coachId: to.coachId });
  const now = new Date().toISOString();
  db.update(sessions)
    .set({
      coachId: to.coachId,
      coachLocked: to.locked,
      ...(coachChanged ? { coachAssignedAt: now, coachAssignedBy: adminId } : {}),
      updatedAt: now,
    })
    .where(eq(sessions.id, s.id))
    .run();
  const action = coachChanged ? "session.assign" : to.locked ? "session.lock" : "session.unlock";
  audit(db, adminId, action, "session", s.id, {
    from: s.coachId,
    to: to.coachId,
    locked: to.locked,
    reason,
  });
  return true;
}

export type CoachAction = "claim" | "takeover" | "release" | "cancel";

/**
 * claim / takeover / release / cancel: the shared rule decides, then ONE guarded UPDATE applies it.
 * The guard repeats the state the rule was evaluated on (coach, lock, status): if another writer
 * got there first, 0 rows change and we answer with the code the fresh state gives (SESSION_TAKEN…).
 * `seen` is injectable so tests can replay a stale read.
 */
export function runSessionAction(
  db: Db,
  user: AuthUser,
  action: CoachAction,
  sessionId: string,
  seen = loadSessionForWrite(db, sessionId),
) {
  requireTeam(db, user, seen.groupId);
  assertSessionWritable(user, seen, action);
  const now = new Date().toISOString();
  const coachId = action === "claim" || action === "takeover" ? user.id : null;
  const set =
    action === "cancel"
      ? { status: "cancelled" as const, updatedAt: now }
      : { coachId, coachAssignedAt: now, coachAssignedBy: user.id, updatedAt: now };
  const changed = db.transaction((tx) => {
    if (
      action === "cancel" &&
      user.role !== "admin" &&
      tx
        .select({ id: attendance.sessionId })
        .from(attendance)
        .where(eq(attendance.sessionId, sessionId))
        .get()
    )
      throw new AppError(
        "SESSION_LOCKED",
        "Un appel est déjà enregistré. Demande à un administrateur d’annuler la séance.",
      );
    if (coachId) assertCoachSchedule(tx, { ...seen, coachId });
    const n = tx
      .update(sessions)
      .set(set)
      .where(
        and(
          eq(sessions.id, seen.id),
          seen.coachId === null ? isNull(sessions.coachId) : eq(sessions.coachId, seen.coachId),
          eq(sessions.coachLocked, seen.coachLocked),
          eq(sessions.status, seen.status),
        ),
      )
      .run().changes;
    if (n === 1) {
      audit(
        tx,
        user.id,
        `session.${action}`,
        "session",
        seen.id,
        action === "cancel" ? { coachId: seen.coachId } : { from: seen.coachId, to: coachId },
      );
    }
    return n;
  });
  if (changed === 0) {
    assertSessionWritable(user, loadSessionForWrite(db, sessionId), action);
    throw new AppError("CONFLICT"); // state moved but the rule still passes: let the client retry
  }
  return sessionSchema.parse(loadSessionForWrite(db, sessionId));
}

/** Impose, change, free (coachId null) and lock/unlock. A free + locked session is reserved to the admin. */
export function assignSession(db: Db, admin: AuthUser, sessionId: string, input: AssignInput) {
  const session = loadSessionForWrite(db, sessionId);
  const check = canAssign({ user: admin, session });
  if (!check.ok) throw new AppError(check.code);
  if (
    input.expected &&
    (session.coachId !== input.expected.coachId || session.coachLocked !== input.expected.locked)
  )
    throw new AppError(
      "CONFLICT",
      "Le responsable ou le verrouillage a changé. Actualise la séance.",
    );
  if (input.coachId) assertEligibleCoach(db, input.coachId, session.groupId);
  db.transaction((tx) =>
    applyAssignment(tx, session, { coachId: input.coachId, locked: input.locked }, admin.id),
  );
  return sessionSchema.parse(loadSessionForWrite(db, sessionId));
}

/** The same coach and lock on several sessions: all of them or none, and the refusal names the session. */
export function assignSessions(
  db: Db,
  admin: AuthUser,
  { ids, coachId, locked }: AssignSessionsInput,
) {
  return db.transaction(
    (tx) => {
      let count = 0;
      for (const id of ids) {
        const session = loadSessionForWrite(tx, id);
        try {
          const check = canAssign({ user: admin, session });
          if (!check.ok) throw new AppError(check.code);
          if (coachId) assertEligibleCoach(tx, coachId, session.groupId);
          if (applyAssignment(tx, session, { coachId, locked }, admin.id, "bulk")) count++;
        } catch (e) {
          if (!(e instanceof AppError)) throw e;
          const day = dayFr(session.date);
          throw new AppError(
            e.code,
            `Séance du ${day} à ${session.startTime} : ${e.message} Aucune séance n’a été modifiée.`,
          );
        }
      }
      return { count };
    },
    { behavior: "immediate" },
  );
}
