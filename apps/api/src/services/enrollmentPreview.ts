import { folded } from "@aquapresence/shared";
import type { EnrollmentReport } from "@aquapresence/shared";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/index.js";
import {
  swimmers,
  groups,
  sessions,
  seasons,
  attendance,
  enrollments as periods,
} from "../db/schema.js";

// One historical mark establishes an observation, never an enrollment boundary.
export function enrollmentPreview(db: Db): EnrollmentReport {
  return db.transaction((tx) => {
    const dated = new Map(
      tx
        .select()
        .from(periods)
        .all()
        .map((row) => [row.swimmerId, row]),
    );
    const people = new Set<string>();
    const roster = tx
      .select({
        id: swimmers.id,
        first: swimmers.firstName,
        last: swimmers.lastName,
        groupId: groups.id,
        group: groups.name,
        archived: swimmers.archived,
        deleted: swimmers.deletedAt,
        birthYear: swimmers.birthYear,
        birthDate: swimmers.birthDate,
      })
      .from(swimmers)
      .innerJoin(groups, eq(swimmers.groupId, groups.id))
      .orderBy(swimmers.lastName, swimmers.firstName, groups.name)
      .all();
    const clusters = new Map<string, EnrollmentReport["candidates"][number]>();
    const identifiable = new Map<string, { name: string; groupId: string }>();
    let archived = 0;
    for (const r of roster) {
      if (r.deleted) continue;
      const name = r.first + " " + r.last;
      identifiable.set(r.id, { name, groupId: r.groupId });
      if (r.archived) archived++;
      const person = dated.get(r.id)?.personId ?? r.id;
      if (people.has(person)) continue;
      people.add(person);
      const key = JSON.stringify([folded(r.first), folded(r.last)]);
      const cluster = clusters.get(key) ?? [];
      cluster.push({
        id: r.id,
        name,
        year: r.birthDate ? Number(r.birthDate.slice(0, 4)) : r.birthYear,
        group: r.group,
        archived: r.archived,
      });
      clusters.set(key, cluster);
    }
    const history = tx
      .select({
        id: attendance.swimmerId,
        groupId: sessions.groupId,
        group: groups.name,
        seasonId: seasons.id,
        season: seasons.label,
        marks: sql<number>`count(*)`,
        first: sql<string>`min(${sessions.date})`,
        last: sql<string>`max(${sessions.date})`,
      })
      .from(attendance)
      .innerJoin(sessions, eq(attendance.sessionId, sessions.id))
      .innerJoin(groups, eq(groups.id, sessions.groupId))
      .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
      .groupBy(attendance.swimmerId, sessions.groupId, sessions.seasonId)
      .orderBy(seasons.startDate, groups.name, attendance.swimmerId)
      .all();
    const evidence: EnrollmentReport["evidence"] = [];
    const observed = new Set<string>();
    let confirmed = 0;
    let marks = 0;
    for (const { id, groupId, seasonId, ...row } of history) {
      marks += row.marks;
      const record = identifiable.get(id);
      if (!record) continue;
      const current = record.groupId === groupId;
      if (current) {
        observed.add(id);
        if (dated.get(id)?.seasonId === seasonId) confirmed++;
      }
      evidence.push({ ...row, current, name: record.name });
    }
    const known = [...dated.keys()].filter((id) => identifiable.has(id));
    const unknownSeasons = identifiable.size - new Set([...observed, ...known]).size;
    const enrollments = evidence.length + unknownSeasons + known.length - confirmed;
    return {
      people: people.size,
      archived,
      anonymized: roster.length - identifiable.size,
      marks,
      enrollments,
      unknownPeriods: enrollments - known.length,
      unknownSeasons,
      candidates: [...clusters.values()].filter((c) => c.length > 1),
      evidence,
    };
  });
}
