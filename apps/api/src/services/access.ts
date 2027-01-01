// Write-access control: delegates every decision to shared/assignment.ts. Called by routes AND /sync/push.
import {
  appliesToTeam,
  canAccess,
  checkAction,
  type AssignmentAction,
  type AssignmentSession,
  type AssignmentUser,
  type Delegation,
} from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import type { DbLike } from "../db/index.js";
import { groups, seasons, sessions } from "../db/schema.js";
import { AppError } from "../errors.js";
import { parisNow } from "./sessionFactory.js";

type SessionForWrite = typeof sessions.$inferSelect & AssignmentSession;

/** The session row plus its season status; 404 if missing or soft-deleted. */
export function loadSessionForWrite(db: DbLike, sessionId: string): SessionForWrite {
  const row = db
    .select({ session: sessions, seasonStatus: seasons.status })
    .from(sessions)
    .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
    .where(eq(sessions.id, sessionId))
    .get();
  if (!row) throw new AppError("NOT_FOUND", "Séance introuvable.");
  if (row.session.deletedAt)
    throw new AppError("NOT_FOUND", "Cette séance a été supprimée du planning");
  return { ...row.session, seasonStatus: row.seasonStatus };
}

/** Throws the business error (SESSION_TAKEN, NOT_SESSION_COACH…) when `user` may not perform `action`. */
export function assertSessionWritable(
  user: AssignmentUser,
  session: AssignmentSession,
  action: AssignmentAction = "writeAttendance",
): void {
  const result = checkAction(action, { user, session, now: parisNow() });
  if (!result.ok && result.code === "SESSION_LOCKED" && action === "writeAttendance")
    throw new AppError(
      result.code,
      "Le délai de correction de sept jours est dépassé. Contacte un administrateur.",
    );
  if (!result.ok && result.code === "SESSION_LOCKED" && !session.coachLocked)
    throw new AppError(result.code, "Séance échue ou terminée. Contacte un administrateur.");
  if (!result.ok) throw new AppError(result.code);
}

// Only membership of the current team grants access. A past assignment is not enough.
// undefined means unrestricted; [] must remain an empty scope.
export function scopedGroups(db: DbLike, user: AssignmentUser, requested?: string[]) {
  if (user.role === "admin") return requested?.length ? requested : undefined;
  const allowed = db
    .select({ id: groups.id, team: groups.coachIds })
    .from(groups)
    .all()
    .filter((g) => g.team.includes(user.id))
    .map((g) => g.id);
  if (!requested?.length) return allowed;
  if (requested.some((id) => !allowed.includes(id)))
    throw new AppError("FORBIDDEN", "Groupe hors de ton équipe.");
  return requested;
}

/** What someone may read: the whole club with the « club » right (undefined = all), else their teams. */
export const visibleGroups = (
  db: DbLike,
  user: AssignmentUser & Delegation,
  requested?: string[],
) =>
  canAccess(user, "club")
    ? requested?.length
      ? requested
      : undefined
    : scopedGroups(db, user, requested);

/** Groups whose sessions a delegate removes from the planning; undefined = all (admin). */
export const planningGroups = (db: DbLike, user: AssignmentUser & Delegation) =>
  scopedGroups(db, user)?.filter((id) => appliesToTeam(user, id));

/** Reading one group: its team, or the « club » right. Writing always goes through requireTeam. */
export const requireVisible = (db: DbLike, user: AssignmentUser & Delegation, id: string) =>
  canAccess(user, "club") ? undefined : requireTeam(db, user, id);

export function requireTeam(db: DbLike, user: AssignmentUser, id: string) {
  if (user.role === "admin") return;
  const group = db.select({ team: groups.coachIds }).from(groups).where(eq(groups.id, id)).get();
  if (!group) throw new AppError("NOT_FOUND", "Groupe introuvable.");
  if (!group.team.includes(user.id)) throw new AppError("FORBIDDEN", "Groupe hors de ton équipe.");
}
