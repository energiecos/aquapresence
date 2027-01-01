// Licence, fee and parental authorization, received or missing. Administrators only.
import {
  addDays,
  FILE_FIELDS,
  fileUpdate,
  idSchema,
  missingFields,
  toParisDate,
  type MemberFile,
} from "@aquapresence/shared";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { enrollments, groups, memberFiles, seasons, swimmers, trials } from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import { listSeasons } from "./seasons.js";

type Season = typeof seasons.$inferSelect;
const today = () => toParisDate(new Date().toISOString());

/** Until the end of the following season, or one year when the club has not created it. */
function keptUntil(all: Season[], season: Season) {
  const next = all
    .filter((s) => s.startDate > season.endDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  return next?.endDate ?? addDays(season.endDate, 365);
}

export function purgeMemberFiles(db: Db, day = today()) {
  const all = listSeasons(db);
  const expired = all.filter((s) => keptUntil(all, s) < day).map((s) => s.id);
  if (!expired.length) return 0;
  return db.delete(memberFiles).where(inArray(memberFiles.seasonId, expired)).run().changes;
}

const adultOn = (day: string, birthDate: string | null, birthYear: number | null) =>
  birthDate
    ? `${Number(birthDate.slice(0, 4)) + 18}${birthDate.slice(4)}` <= day
    : birthYear !== null && Number(day.slice(0, 4)) - birthYear > 18;

/** Cards of a season, trials aside: dated ones by their enrollment, undated ones in every open season. */
function cards(db: Db, season: Season) {
  return db
    .select({ s: swimmers, group: groups.name, e: enrollments, f: memberFiles })
    .from(swimmers)
    .innerJoin(groups, eq(groups.id, swimmers.groupId))
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .leftJoin(
      memberFiles,
      and(eq(memberFiles.swimmerId, swimmers.id), eq(memberFiles.seasonId, season.id)),
    )
    .leftJoin(trials, eq(trials.swimmerId, swimmers.id))
    .where(and(isNull(swimmers.deletedAt), isNull(trials.swimmerId)))
    .orderBy(swimmers.lastName, swimmers.firstName, groups.priority, groups.name)
    .all()
    .filter(({ s, e, f }) =>
      season.status === "closed"
        ? e?.seasonId === season.id || (!e && f)
        : !s.archived && (!e || e.seasonId === season.id),
    )
    .map((c) => ({ ...c, person: c.e?.personId ?? c.s.id }));
}

/** One line per person, whatever the number of groups. */
function lines(db: Db, season: Season): MemberFile[] {
  const day = today();
  const members = new Map<string, MemberFile>();
  for (const { s, group, f, person } of cards(db, season)) {
    const line = members.get(person) ?? {
      id: s.id,
      name: s.lastName + " " + s.firstName,
      groupId: s.groupId,
      groups: [],
      emergency: false,
      adult: adultOn(day, s.birthDate, s.birthYear),
      licence: false,
      fee: false,
      consent: false,
    };
    if (!line.groups.includes(group)) line.groups.push(group);
    line.emergency ||= !!s.emergency;
    for (const field of FILE_FIELDS) line[field] ||= f?.[field] ?? false;
    members.set(person, line);
  }
  return [...members.values()];
}

/** For the dashboard. A club that never ticked anything this season is not using the follow-up. */
export function incompleteFiles(db: Db, season: Season) {
  if (!db.select().from(memberFiles).where(eq(memberFiles.seasonId, season.id)).get()) return null;
  return lines(db, season).filter((m) => missingFields(m).length).length;
}

export function registerMemberFiles(app: FastifyInstance, db: Db) {
  app.get("/files", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const { seasonId } = z.object({ seasonId: idSchema.optional() }).parse(req.query);
    const all = listSeasons(db);
    const day = today();
    const kept = all.filter((s) => keptUntil(all, s) >= day);
    const season = seasonId
      ? kept.find((s) => s.id === seasonId)
      : (kept.find((s) => s.status === "active") ?? kept.at(-1));
    if (seasonId && !season) throw new AppError("NOT_FOUND", "Suivi effacé ou saison introuvable.");
    return {
      season: season
        ? {
            id: season.id,
            label: season.label,
            status: season.status,
            keptUntil: keptUntil(all, season),
          }
        : null,
      seasons: kept.map(({ id, label }) => ({ id, label })),
      members: season ? lines(db, season) : [],
    };
  });

  app.patch("/files", async (req) => {
    const { seasonId, field, received, ids } = fileUpdate.parse(req.body);
    return db.transaction(() => {
      const season = listSeasons(db).find((s) => s.id === seasonId);
      if (!season) throw new AppError("NOT_FOUND", "Saison introuvable.");
      if (season.status === "closed") throw new AppError("SEASON_CLOSED");
      const list = cards(db, season);
      const person = new Map(list.map((c) => [c.s.id, c.person]));
      if (ids.some((id) => !person.has(id)))
        throw new AppError(
          "NOT_FOUND",
          "Une fiche n’est plus inscrite dans cette saison. Rien n’a été modifié, recharge la page.",
        );
      const people = new Set(ids.map((id) => person.get(id)));
      // Every card of the person carries the status, so separating or deleting one loses nothing.
      for (const card of list.filter((c) => people.has(c.person)))
        db.insert(memberFiles)
          .values({ swimmerId: card.s.id, seasonId, [field]: received })
          .onConflictDoUpdate({
            target: [memberFiles.swimmerId, memberFiles.seasonId],
            set: { [field]: received },
          })
          .run();
      // No value: the audit log outlives the statuses.
      for (const id of ids)
        audit(db, req.user!.id, "file.update", "swimmer", id, { seasonId, field });
      return { field, received };
    });
  });
}
