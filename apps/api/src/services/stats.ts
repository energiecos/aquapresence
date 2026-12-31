// Only non-cancelled sessions with a roll call contribute to attendance rates.
import type { CoachStat, Granularity, StatBucket, SwimmerStat } from "@aquapresence/shared";
import { and, eq, gte, inArray, isNotNull, isNull, lte, ne, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { attendance, groups, sessions, swimmers, users, enrollments } from "../db/schema.js";
import { parisNow } from "./sessionFactory.js";

export interface StatFilter {
  from: string;
  to: string;
  seasonId?: string;
  groupIds?: string[];
  coachIds?: string[];
}

/** Live, non-cancelled sessions of the period, optionally of some groups / some responsible coaches. */
export const liveIn = (f: StatFilter, withGroups = true): SQL | undefined =>
  and(
    isNull(sessions.deletedAt),
    f.seasonId ? eq(sessions.seasonId, f.seasonId) : undefined,
    ne(sessions.status, "cancelled"),
    gte(sessions.date, f.from),
    lte(sessions.date, f.to),
    withGroups && f.groupIds ? inArray(sessions.groupId, f.groupIds) : undefined,
    f.coachIds?.length ? inArray(sessions.coachId, f.coachIds) : undefined,
  );

const CALLED = sql`(${sessions.status}='done') AND EXISTS (SELECT 1 FROM attendance WHERE attendance.session_id = ${sessions.id})`;

/** Number of marks of one status among the joined rows (0 when none). */
const countOf = (status: string) =>
  sql<number>`coalesce(sum(CASE WHEN ${attendance.status} = ${status} AND ${sessions.id} IS NOT NULL THEN 1 ELSE 0 END), 0)`;

export const rate = (present: number, retard: number, total: number) =>
  total ? Math.round(((present + retard) / total) * 1000) / 1000 : null;

const d = sessions.date;
// ISO week = the week of its Thursday (same as dates.ts isoWeekKey): Thursday of d = date(d, '-3 days', 'weekday 4').
const thursday = sql`date(${d}, '-3 days', 'weekday 4')`;
const BUCKETS: Record<Granularity, SQL> = {
  session: sql`${sessions.id}`,
  week: sql`strftime('%Y', ${thursday}) || '-W' || printf('%02d', (CAST(strftime('%j', ${thursday}) AS INTEGER) - 1) / 7 + 1)`,
  month: sql`substr(${d}, 1, 7)`,
  // sports season: 1 Sept → 31 Aug
  season: sql`CASE WHEN CAST(substr(${d}, 6, 2) AS INTEGER) >= 9
    THEN substr(${d}, 1, 4) || '-' || (CAST(substr(${d}, 1, 4) AS INTEGER) + 1)
    ELSE (CAST(substr(${d}, 1, 4) AS INTEGER) - 1) || '-' || substr(${d}, 1, 4) END`,
  year: sql`substr(${d}, 1, 4)`,
};

/** Presence rate per bucket; only sessions with a roll call appear. */
export function stats(
  db: Db,
  f: StatFilter,
  granularity: Granularity,
  swimmerId?: string,
): StatBucket[] {
  const key = BUCKETS[granularity];
  // For a personal report, keep all roll calls in the swimmer's current group
  // as the denominator (as in swimmerStats). Never follow marks into another group.
  const personal = swimmerId
    ? and(
        CALLED,
        sql`EXISTS (SELECT 1 FROM swimmers sw LEFT JOIN enrollments en ON en.swimmer_id=sw.id WHERE sw.id = ${swimmerId}
        AND sw.group_id = ${sessions.groupId} AND sw.archived = 0 AND (en.swimmer_id IS NULL OR (${sessions.seasonId}=en.season_id AND ${sessions.date} BETWEEN en.start_date AND en.end_date AND en.days IS NULL) OR ${attendance.swimmerId} IS NOT NULL))`,
      )
    : isNotNull(attendance.sessionId);
  return db
    .select({
      key: sql<string>`${key}`,
      from: sql<string>`min(${d})`,
      to: sql<string>`max(${d})`,
      sessions: sql<number>`count(DISTINCT ${sessions.id})`,
      marks: sql<number>`count(*)`,
      present: countOf("present"),
      absent: countOf("absent"),
      excuse: countOf("excuse"),
      retard: countOf("retard"),
    })
    .from(sessions)
    .leftJoin(
      attendance,
      and(
        eq(sessions.id, attendance.sessionId),
        swimmerId ? eq(attendance.swimmerId, swimmerId) : undefined,
      ),
    )
    .where(and(liveIn(f), eq(sessions.status, "done"), personal))
    .groupBy(key)
    .orderBy(sql`min(${d})`, sql`${key}`)
    .all()
    .map((b) => ({ ...b, rate: rate(b.present, b.retard, b.marks) }));
}

/** Per group (for the export summary): sessions, roll calls done, marks, counts. */
export function groupStats(db: Db, f: StatFilter) {
  return db
    .select({
      groupId: groups.id,
      groupName: groups.name,
      sessions: sql<number>`count(DISTINCT ${sessions.id})`,
      rollCalls: sql<number>`count(DISTINCT ${attendance.sessionId})`,
      marks: sql<number>`count(${attendance.swimmerId})`,
      present: countOf("present"),
      absent: countOf("absent"),
      excuse: countOf("excuse"),
      retard: countOf("retard"),
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .leftJoin(attendance, and(eq(sessions.status, "done"), eq(attendance.sessionId, sessions.id)))
    .where(liveIn(f))
    .groupBy(groups.id)
    .orderBy(groups.name)
    .all()
    .map((g) => ({ ...g, rate: rate(g.present, g.retard, g.marks) }));
}

/**
 * Active (non-archived) swimmers; their marks only count in sessions of their current group.
 * Someone registered for some weekdays counts where they were marked: those days may have changed since.
 */
export function swimmerStats(db: Db, f: StatFilter): SwimmerStat[] {
  const coachClause = f.coachIds?.length
    ? sql` AND s2.coach_id IN (${sql.join(
        f.coachIds.map((c) => sql`${c}`),
        sql`, `,
      )})`
    : sql``;
  const denominator = sql<number>`(SELECT count(*) FROM sessions s2 WHERE s2.group_id = ${swimmers.groupId}
    AND s2.deleted_at IS NULL AND s2.status = 'done' AND s2.date BETWEEN ${f.from} AND ${f.to}${coachClause}
    AND (${enrollments.swimmerId} IS NULL OR EXISTS (SELECT 1 FROM attendance am WHERE am.session_id=s2.id AND am.swimmer_id=${swimmers.id}) OR (s2.season_id=${enrollments.seasonId} AND s2.date BETWEEN ${enrollments.startDate} AND ${enrollments.endDate} AND ${enrollments.days} IS NULL))
    AND EXISTS (SELECT 1 FROM attendance a2 WHERE a2.session_id = s2.id))`;
  return db
    .select({
      swimmerId: swimmers.id,
      firstName: swimmers.firstName,
      lastName: swimmers.lastName,
      groupId: swimmers.groupId,
      groupName: groups.name,
      sessions: denominator,
      present: countOf("present"),
      absent: countOf("absent"),
      excuse: countOf("excuse"),
      retard: countOf("retard"),
    })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .innerJoin(groups, eq(groups.id, swimmers.groupId))
    .leftJoin(attendance, eq(attendance.swimmerId, swimmers.id))
    .leftJoin(
      sessions,
      and(
        eq(sessions.id, attendance.sessionId),
        eq(sessions.groupId, swimmers.groupId),
        eq(sessions.status, "done"),
        liveIn(f, false),
      ),
    )
    .where(
      and(
        eq(swimmers.archived, false),
        f.groupIds ? inArray(swimmers.groupId, f.groupIds) : undefined,
      ),
    )
    .groupBy(swimmers.id)
    .having(
      sql`(${enrollments.swimmerId} IS NULL OR (${enrollments.startDate} <= ${f.to} AND ${enrollments.endDate} >= ${f.from}) OR count(${sessions.id})>0)`,
    )
    .orderBy(groups.name, swimmers.lastName, swimmers.firstName)
    .all()
    .map((s) => ({ ...s, rate: rate(s.present, s.retard, s.sessions) }));
}

/** Per responsible coach (the session's current one: a takeover moves the session and its roll call). */
export function coachStats(db: Db, f: StatFilter): CoachStat[] {
  const { date: today, time } = parisNow();
  const ended = sql`(${sessions.date} < ${today} OR (${sessions.date} = ${today} AND ${sessions.endTime} <= ${time}))`;
  const rows = db
    .select({
      coachId: users.id,
      displayName: users.displayName,
      sessions: sql<number>`count(*)`,
      rollCallsDone: sql<number>`coalesce(sum(CASE WHEN ${CALLED} THEN 1 ELSE 0 END), 0)`,
      rollCallsMissing: sql<number>`coalesce(sum(CASE WHEN NOT (${CALLED}) AND ${ended} THEN 1 ELSE 0 END), 0)`,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.coachId))
    .where(liveIn(f))
    .groupBy(users.id)
    .orderBy(users.displayName)
    .all();
  const taught = db
    .selectDistinct({ coachId: sessions.coachId, id: groups.id, name: groups.name })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(liveIn(f))
    .orderBy(groups.name)
    .all();
  return rows.map((r) => ({
    ...r,
    groups: taught.filter((t) => t.coachId === r.coachId).map(({ id, name }) => ({ id, name })),
  }));
}

export function provisionalCount(db: Db, f: StatFilter) {
  return db
    .select({ n: sql<number>`count(*)` })
    .from(sessions)
    .where(
      and(
        liveIn(f),
        eq(sessions.status, "planned"),
        sql`EXISTS (SELECT 1 FROM attendance WHERE attendance.session_id = ${sessions.id})`,
      ),
    )
    .get()!.n;
}
