// Admin planning and dashboard. Both create the sessions they display (SPEC §6: on demand).
import { dayFr, addDays, canAccess, sessionSchema } from "@aquapresence/shared";
import { and, eq, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { attendance, groups, onDay, seasons, sessions, slots, users } from "../db/schema.js";
import { planningGroups } from "./access.js";
import type { AuthUser } from "./auth.js";
import { laneReader } from "./lanes.js";
import { incompleteFiles } from "./memberFiles.js";
import { ensureSessionsForRange, notStarted, parisNow } from "./sessionFactory.js";
import { restorable } from "./sessionRemoval.js";
import { awaiting } from "./trials.js";

const HAS_ATTENDANCE = sql`EXISTS (SELECT 1 FROM attendance WHERE attendance.session_id = ${sessions.id})`;
const live = and(isNull(sessions.deletedAt), ne(sessions.status, "cancelled"));

export function planning(
  db: Db,
  admin: AuthUser,
  range: { from: string; to: string },
  removed = false,
) {
  // Restoring is a change: it stays limited to the teams, even for who reads the whole club.
  const allowed = !removed && canAccess(admin, "club") ? undefined : planningGroups(db, admin);
  const lanesOf = laneReader(db);
  // shortcut: the past is not generated, only shown: a slot created today must not invent last month's sessions.
  ensureSessionsForRange(
    db,
    range.from < parisNow().date ? parisNow().date : range.from,
    range.to,
    admin.id,
  );
  return db
    .select({
      session: sessions,
      groupPriority: groups.priority,
      groupName: groups.name,
      groupColor: groups.color,
      coachName: users.displayName,
      attendanceCount: sql<number>`(SELECT count(*) FROM attendance WHERE attendance.session_id = ${sessions.id})`,
      swimmerCount: sql<number>`(SELECT count(*) FROM swimmers LEFT JOIN enrollments e ON e.swimmer_id=swimmers.id WHERE swimmers.group_id = ${sessions.groupId} AND swimmers.archived = 0 AND (e.swimmer_id IS NULL OR (e.season_id=${sessions.seasonId} AND ${sessions.date} BETWEEN e.start_date AND e.end_date AND ${onDay(sessions.date, sql`e.days`)})))`,
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .leftJoin(users, eq(users.id, sessions.coachId))
    .where(
      and(
        allowed ? inArray(sessions.groupId, allowed) : undefined,
        gte(sessions.date, range.from),
        lte(sessions.date, range.to),
        removed ? restorable(db) : isNull(sessions.deletedAt),
      ),
    )
    .orderBy(sessions.date, sessions.startTime, groups.priority, groups.name)
    .all()
    .map(({ session, ...extra }) => ({
      ...sessionSchema.parse(session),
      facilityClosed: session.facilityClosed,
      laneUse: lanesOf(session),
      ...extra,
    }));
}

/**
 * Active season. Presence rate = (present + retard) / all marks, cancelled sessions excluded
 * (null when no mark). "Past" = ended before now. A coach's sessions = not cancelled, date ≤ today.
 */
export function overview(db: Db, admin: AuthUser) {
  const { date: today, time: now } = parisNow();
  const season = db.select().from(seasons).where(eq(seasons.status, "active")).get();
  if (!season) {
    return {
      season: null,
      freeSessions: [],
      missingRollCalls: { count: 0, items: [] },
      presence: { rate: null, byGroup: [] },
      coaches: [],
    };
  }
  const horizon = addDays(today, 6);
  ensureSessionsForRange(db, today, horizon, admin.id);
  const inSeason = and(eq(sessions.seasonId, season.id), live);

  const freeSessions = db
    .select({
      id: sessions.id,
      groupId: sessions.groupId,
      groupName: groups.name,
      groupColor: groups.color,
      date: sessions.date,
      startTime: sessions.startTime,
      endTime: sessions.endTime,
      locked: sessions.coachLocked,
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(
      and(
        inSeason,
        isNull(sessions.coachId),
        gte(sessions.date, today),
        lte(sessions.date, horizon),
      ),
    )
    .orderBy(sessions.date, sessions.startTime)
    .all();

  const isPast = or(
    lt(sessions.date, today),
    and(eq(sessions.date, today), lte(sessions.endTime, now)),
  );
  const missing = and(
    inSeason,
    isPast,
    or(ne(sessions.status, "done"), sql`NOT ${HAS_ATTENDANCE}`),
  );
  const missingItems = db
    .select({
      id: sessions.id,
      groupId: sessions.groupId,
      state: sql<string>`CASE WHEN ${sessions.status}='done' THEN 'Terminée sans pointage' WHEN ${HAS_ATTENDANCE} THEN 'Incomplète' ELSE 'Sans appel' END`,
      groupName: groups.name,
      coachName: users.displayName,
      date: sessions.date,
      startTime: sessions.startTime,
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .leftJoin(users, eq(users.id, sessions.coachId))
    .where(missing)
    .orderBy(sql`${sessions.date} DESC`, sessions.startTime)
    .limit(20)
    .all();
  const missingCount = db
    .select({ n: sql<number>`count(*)` })
    .from(sessions)
    .where(missing)
    .get()!.n;

  const marks = db
    .select({
      groupId: sessions.groupId,
      groupName: groups.name,
      total: sql<number>`count(*)`,
      present: sql<number>`sum(${attendance.status} IN ('present', 'retard'))`,
    })
    .from(attendance)
    .innerJoin(sessions, eq(sessions.id, attendance.sessionId))
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(and(inSeason, eq(sessions.status, "done")))
    .groupBy(sessions.groupId)
    .orderBy(groups.priority, groups.name)
    .all();
  const rate = (present: number, total: number) =>
    total ? Math.round((present / total) * 1000) / 1000 : null;
  const total = marks.reduce((n, g) => n + g.total, 0);
  const present = marks.reduce((n, g) => n + g.present, 0);

  const coaches = db
    .select({
      coachId: users.id,
      displayName: users.displayName,
      sessions: sql<number>`count(${sessions.id})`,
      rollCallsDone: sql<number>`coalesce(sum(CASE WHEN ${sessions.status}='done' AND ${HAS_ATTENDANCE} THEN 1 ELSE 0 END), 0)`,
    })
    .from(users)
    .leftJoin(sessions, and(eq(sessions.coachId, users.id), inSeason, lte(sessions.date, today)))
    .where(eq(users.active, true))
    .groupBy(users.id)
    .orderBy(users.displayName)
    .all();

  return {
    // The office alone completes files and corrects assignments.
    ...(admin.role === "admin" && {
      incompleteFiles: incompleteFiles(db, season),
      incompatible: assignmentIssues(db),
    }),
    trials: awaiting(db, admin).length,
    season,
    freeSessions,
    missingRollCalls: { count: missingCount, items: missingItems },
    presence: {
      rate: rate(present, total),
      byGroup: marks.map((g) => ({
        groupId: g.groupId,
        groupName: g.groupName,
        marks: g.total,
        rate: rate(g.present, g.total),
      })),
    },
    coaches,
  };
}

function assignmentIssues(db: Db) {
  const people = new Map(
    db
      .select({ id: users.id, role: users.role, active: users.active, name: users.displayName })
      .from(users)
      .all()
      .map((u) => [u.id, u]),
  );
  const occupied = db
    .select({
      id: sessions.id,
      groupId: groups.id,
      groupName: groups.name,
      team: groups.coachIds,
      coachId: sessions.coachId,
      date: sessions.date,
      time: sessions.startTime,
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(notStarted())
    .orderBy(sessions.date, sessions.startTime)
    .all();
  const repeating = db
    .select({
      id: slots.id,
      groupId: groups.id,
      groupName: groups.name,
      team: groups.coachIds,
      coachId: slots.defaultCoachId,
      day: slots.weekday,
      time: slots.startTime,
    })
    .from(slots)
    .innerJoin(groups, eq(groups.id, slots.groupId))
    .where(and(eq(slots.active, true), eq(groups.archived, false)))
    .all();
  return [...repeating, ...occupied].flatMap((x) => {
    if (!x.coachId) return [];
    const c = people.get(x.coachId);
    if (c?.active && (c.role === "admin" || x.team.includes(x.coachId))) return [];
    return [
      {
        id: x.id,
        groupId: x.groupId,
        groupName: x.groupName,
        coachName: c?.name ?? "Inconnu",
        when:
          ("date" in x
            ? dayFr(x.date)
            : "Créneau · " + ["", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."][x.day]) +
          " " +
          x.time,
      },
    ];
  });
}
