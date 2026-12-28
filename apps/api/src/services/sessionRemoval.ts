// Removing sessions from the planning, without any reason asked, and putting them back.
// The row is only marked: its slot never recreates it, and the roll call survives a restoration.
import type { RemoveSessionsInput } from "@aquapresence/shared";
import {
  and,
  count,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
} from "drizzle-orm";
import type { Db, DbLike } from "../db/index.js";
import {
  admissions,
  attendance,
  groups,
  planMembers,
  publications,
  seasons,
  sessions,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { planningGroups } from "./access.js";
import { assertEligibleCoach } from "./assignment.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { reconcileClosures } from "./calendar.js";
import { assertCoachSchedule } from "./coachPolicy.js";
import { parisNow } from "./sessionFactory.js";
import { assertVenueSize } from "./venues.js";

/** Removed one by one: a withdrawn annual planning is not offered back session by session. */
export const restorable = (db: DbLike) =>
  and(
    isNotNull(sessions.deletedAt),
    notExists(
      db
        .select({ id: planMembers.sessionId })
        .from(planMembers)
        .innerJoin(publications, eq(publications.id, planMembers.publicationId))
        .where(and(eq(planMembers.sessionId, sessions.id), isNotNull(publications.withdrawnAt))),
    ),
  );

/** All of them or none: the planning on screen may be stale. */
function load(tx: DbLike, user: AuthUser, ids: string[], removed: boolean) {
  const allowed = planningGroups(tx, user);
  const rows = tx
    .select({
      s: sessions,
      season: seasons.status,
      archived: groups.archived,
      called: exists(
        tx
          .select({ id: attendance.sessionId })
          .from(attendance)
          .where(eq(attendance.sessionId, sessions.id)),
      ).mapWith(Boolean),
    })
    .from(sessions)
    .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(
      and(
        inArray(sessions.id, ids),
        removed ? restorable(tx) : isNull(sessions.deletedAt),
        allowed ? inArray(sessions.groupId, allowed) : undefined,
      ),
    )
    .orderBy(sessions.date, sessions.startTime)
    .all();
  if (rows.length !== ids.length)
    throw new AppError("NOT_FOUND", "Le planning a changé. Actualise-le avant de recommencer.");
  if (rows.some((r) => r.season === "closed")) throw new AppError("SEASON_CLOSED");
  return rows;
}

export function removeSessions(db: Db, user: AuthUser, { ids, withCalls }: RemoveSessionsInput) {
  return db.transaction(
    (tx) => {
      const rows = load(tx, user, ids, false);
      const called = rows.filter((r) => r.called || r.s.status === "done").length;
      if (called && !withCalls)
        throw new AppError(
          "CONFLICT",
          "Un appel vient d’être enregistré sur une de ces séances. Actualise le planning avant de confirmer.",
        );
      const now = new Date().toISOString();
      tx.update(sessions)
        .set({ deletedAt: now, updatedAt: now })
        .where(inArray(sessions.id, ids))
        .run();
      for (const { s, called } of rows)
        audit(tx, user.id, "session.delete", "session", s.id, {
          groupId: s.groupId,
          date: s.date,
          startTime: s.startTime,
          endTime: s.endTime,
          coachId: s.coachId,
          status: s.status,
          called,
        });
      const trials = tx
        .select({ n: count() })
        .from(admissions)
        .where(
          and(
            inArray(admissions.trialSession, ids),
            eq(admissions.converted, false),
            isNull(admissions.outcome),
          ),
        )
        .get()!.n;
      return { count: rows.length, trials };
    },
    { behavior: "immediate" },
  );
}

export function restoreSessions(db: Db, user: AuthUser, ids: string[]) {
  return db.transaction(
    (tx) => {
      const now = new Date().toISOString();
      const paris = parisNow();
      let unassigned = 0;
      const rows = load(tx, user, ids, true);
      for (const { s, archived } of rows) {
        if (archived)
          throw new AppError("CONFLICT", "Désarchive le groupe avant de rétablir ses séances.");
        const replaced = tx
          .select({ id: sessions.id })
          .from(sessions)
          .where(
            and(
              eq(sessions.groupId, s.groupId),
              eq(sessions.date, s.date),
              isNull(sessions.deletedAt),
              ne(sessions.status, "cancelled"),
              gt(sessions.createdAt, s.deletedAt!),
              lt(sessions.startTime, s.endTime),
              gt(sessions.endTime, s.startTime),
            ),
          )
          .get();
        if (replaced)
          throw new AppError(
            "CONFLICT",
            "Une autre séance de ce groupe a été créée depuis sur cet horaire.",
          );
        const upcoming =
          s.status === "planned" &&
          (s.date > paris.date || (s.date === paris.date && s.startTime > paris.time));
        let coachId = s.coachId;
        if (upcoming) {
          assertVenueSize(tx, s, s.id);
          // Teams and schedules moved on meanwhile: put the session back without its coach, never in conflict.
          if (coachId)
            try {
              assertEligibleCoach(tx, coachId, s.groupId);
              assertCoachSchedule(tx, s);
            } catch (e) {
              if (!(e instanceof AppError)) throw e;
              coachId = null;
              unassigned++;
            }
        }
        tx.update(sessions)
          .set({ deletedAt: null, coachId, updatedAt: now })
          .where(eq(sessions.id, s.id))
          .run();
        audit(tx, user.id, "session.restore", "session", s.id, {
          groupId: s.groupId,
          date: s.date,
          startTime: s.startTime,
          from: s.coachId,
          to: coachId,
        });
      }
      reconcileClosures(tx, user.id); // a closure may have been added or withdrawn meanwhile
      return { count: rows.length, unassigned };
    },
    { behavior: "immediate" },
  );
}
