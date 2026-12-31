import { and, eq, isNull, or, ne, sql } from "drizzle-orm";
import { isoWeekday, toParisDate } from "@aquapresence/shared";
import type { DbLike } from "../db/index.js";
import { admissions, capacityRules, enrollments, sessions, swimmers } from "../db/schema.js";
import { AppError } from "../errors.js";

/** The busiest weekday decides: someone who only comes on Fridays leaves their place free the other days. */
export function occupancy(
  tx: DbLike,
  id: string,
  today = toParisDate(new Date().toISOString()),
  projectionEnd?: string,
) {
  const loads = [1, 2, 3, 4, 5, 6, 7].map((day) => occupancyOn(tx, id, day, today, projectionEnd));
  return {
    count: loads[isoWeekday(today) - 1]!.count,
    peak: Math.max(...loads.map((l) => l.peak)),
  };
}
// Intervals are inclusive. Count starts before ends on the same calendar day.
function occupancyOn(tx: DbLike, id: string, day: number, today: string, projectionEnd?: string) {
  const edges: [string, number][] = [];
  let base = 0;
  const roster = tx
    .select({ start: enrollments.startDate, end: enrollments.endDate, days: enrollments.days })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(and(eq(swimmers.groupId, id), eq(swimmers.archived, false), isNull(swimmers.deletedAt)))
    .all();
  for (const r of roster) {
    if (r.days && !r.days.includes(day)) continue;
    if (!r.start || !r.end) {
      if (!projectionEnd) base++;
    } else if (projectionEnd && r.start > projectionEnd) continue;
    else if (r.end >= today) edges.push([r.start < today ? today : r.start, 1], [r.end, -1]);
  }
  const trials = tx
    .select({ date: sessions.date })
    .from(admissions)
    .innerJoin(sessions, eq(sessions.id, admissions.trialSession))
    .where(
      and(
        eq(admissions.groupId, id),
        eq(admissions.converted, false),
        isNull(admissions.outcome),
        isNull(sessions.deletedAt),
        or(ne(sessions.status, "cancelled"), eq(sessions.facilityClosed, true)),
        sql`${sessions.date}>=${today}`,
      ),
    )
    .all();
  for (const trial of trials)
    if (isoWeekday(trial.date) === day && (!projectionEnd || trial.date <= projectionEnd))
      edges.push([trial.date, 1], [trial.date, -1]);
  let load = base,
    peak = base,
    count = base;
  for (const [date, delta] of edges.sort(([a, x], [b, y]) => (a === b ? y - x : a < b ? -1 : 1))) {
    load += delta;
    peak = Math.max(peak, load);
    if (date === today) count = Math.max(count, load);
  }
  return { count, peak };
}
export function checkCapacity(tx: DbLike, id: string) {
  const rule = tx.select().from(capacityRules).where(eq(capacityRules.groupId, id)).get();
  if (rule && occupancy(tx, id).peak > rule.maximum)
    throw new AppError(
      "CONFLICT",
      "Capacité dépassée sur au moins une date. Vérifie les périodes et les essais ou utilise la liste d’attente.",
    );
}
