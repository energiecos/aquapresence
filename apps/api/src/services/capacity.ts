import { and, eq, isNull, or, ne, sql } from "drizzle-orm";
import { toParisDate } from "@aquapresence/shared";
import type { DbLike } from "../db/index.js";
import { admissions, capacityRules, enrollments, sessions, swimmers } from "../db/schema.js";
import { AppError } from "../errors.js";

// Intervals are inclusive. Count starts before ends on the same calendar day.
export function occupancy(
  tx: DbLike,
  id: string,
  today = toParisDate(new Date().toISOString()),
  projectionEnd?: string,
) {
  const edges: [string, number][] = [];
  let base = 0;
  const roster = tx
    .select({ start: enrollments.startDate, end: enrollments.endDate })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(and(eq(swimmers.groupId, id), eq(swimmers.archived, false), isNull(swimmers.deletedAt)))
    .all();
  for (const r of roster) {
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
    if (!projectionEnd || trial.date <= projectionEnd)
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
