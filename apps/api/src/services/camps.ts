import { createHash } from "node:crypto";
import {
  folded,
  uuidv7,
  campInput,
  venueOverflow,
  expectedOn,
  isClosed,
  supervisionIssue,
  isoWeekday,
  type CampBoard,
  type CampInput,
} from "@aquapresence/shared";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db, DbLike } from "../db/index.js";
import {
  groups,
  users,
  swimmers,
  seasons,
  camps,
  capacityRules,
  sessions,
  enrollments,
  coachAbsences,
  closures,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { daySchedule, supervision } from "./coachPolicy.js";
import { forecastCost } from "./payroll.js";
import { declarations } from "./coachHours.js";
import { insertSwimmer } from "./swimmers.js";
import { parisNow } from "./sessionFactory.js";
import { audit } from "./audit.js";

const conflict = (message: string) => new AppError("CONFLICT", message);
function sources(db: DbLike) {
  return db
    .select({ s: swimmers, p: enrollments, group: groups.name })
    .from(swimmers)
    .innerJoin(groups, eq(groups.id, swimmers.groupId))
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .leftJoin(camps, eq(camps.groupId, groups.id))
    .where(
      and(
        eq(groups.archived, false),
        eq(swimmers.archived, false),
        isNull(swimmers.deletedAt),
        isNull(camps.groupId),
      ),
    )
    .orderBy(groups.priority, groups.name, swimmers.lastName, swimmers.firstName, swimmers.id)
    .all();
}
function board(db: DbLike): CampBoard {
  const open = db
    .select()
    .from(seasons)
    .where(ne(seasons.status, "closed"))
    .orderBy(seasons.startDate)
    .all();
  return {
    seasons: open,
    coaches: db
      .select({ id: users.id, name: users.displayName })
      .from(users)
      .where(eq(users.active, true))
      .orderBy(users.displayName)
      .all(),
    members: sources(db)
      .filter(({ p }) => !p || open.some((s) => s.id === p.seasonId))
      .map(({ s, p, group }) => ({
        id: s.id,
        groupId: s.groupId,
        name: s.firstName + " " + s.lastName,
        year: s.birthYear,
        group,
        seasonId: p?.seasonId ?? null,
        start: p?.startDate ?? null,
        end: p?.endDate ?? null,
      })),
    camps: db
      .select({
        entry: camps,
        name: groups.name,
        maximum: capacityRules.maximum,
        count: sql<number>`(SELECT count(*) FROM swimmers m WHERE m.group_id=${groups.id} AND m.archived=0 AND m.deleted_at IS NULL)`,
        sessions: sql<number>`(SELECT count(*) FROM sessions s WHERE s.group_id=${groups.id} AND s.deleted_at IS NULL AND s.status!='cancelled')`,
      })
      .from(camps)
      .innerJoin(groups, eq(groups.id, camps.groupId))
      .leftJoin(capacityRules, eq(capacityRules.groupId, camps.groupId))
      .where(eq(groups.archived, false))
      .orderBy(camps.startDate)
      .all()
      .map(({ entry, ...rest }) => ({ ...entry, ...rest })),
  };
}
function prepare(db: Db, p: CampInput) {
  const now = parisNow();
  const season = db.select().from(seasons).where(eq(seasons.id, p.seasonId)).get();
  if (!season || season.status === "closed") throw new AppError("SEASON_CLOSED");
  const name = "Stage · " + p.name;
  if (
    db
      .select()
      .from(groups)
      .all()
      .some((g) => g.id === p.id || folded(g.name) === folded(name))
  )
    throw conflict("Ce stage existe déjà. Vérifie le nom et les groupes archivés.");
  const dates = [...new Set(p.blocks.map((b) => b.date))].sort(),
    startDate = dates[0]!,
    endDate = dates.at(-1)!;
  if (startDate < season.startDate || endDate > season.endDate || startDate < now.date)
    throw conflict("Choisis des dates à venir dans une même saison.");
  const byId = new Map(sources(db).map((row) => [row.s.id, row]));
  const persons = new Set<string>();
  const selected = p.participants.map((id) => {
    const row = byId.get(id);
    if (
      !row ||
      (row.p &&
        (row.p.seasonId !== season.id || row.p.startDate > startDate || row.p.endDate < endDate))
    )
      throw conflict("Une inscription d’origine ne couvre pas toute la période.");
    if (!row.p && season.status !== "active")
      throw conflict(
        "Date la fiche sans période dans son dossier avant de l’inscrire à un stage futur.",
      );
    const person = row.p?.personId ?? id;
    if (persons.has(person))
      throw conflict("Une même personne a été sélectionnée dans plusieurs groupes.");
    persons.add(person);
    return row;
  });
  const memberships = db
    .select({ s: swimmers, p: enrollments })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(and(isNull(swimmers.deletedAt), eq(swimmers.archived, false)))
    .all()
    .filter(({ s, p }) => persons.has(p?.personId ?? s.id));
  const team = [...new Set(p.blocks.map((b) => b.coachId))];
  const coaches = db
    .select()
    .from(users)
    .where(eq(users.active, true))
    .all()
    .filter((c) => team.includes(c.id));
  if (team.length !== coaches.length) throw conflict("Un intervenant n’est plus disponible.");
  const hours = declarations(db).filter((d) => d.seasonId === season.id);
  const absences = db.select().from(coachAbsences).where(eq(coachAbsences.cancelled, false)).all();
  const periods = db.select().from(closures).all(),
    { policy } = supervision(db);
  const schedules = new Map(dates.map((d) => [d, daySchedule(db, d)]));
  const rows = p.blocks.map((b, i) => {
    const overlaps = (x: { startTime: string; endTime: string }) =>
      x.startTime < b.endTime && x.endTime > b.startTime;
    if (b.date === now.date && b.startTime <= now.time)
      throw conflict("Cette séance est déjà commencée.");
    if (p.blocks.slice(0, i).some((x) => x.date === b.date && overlaps(x)))
      throw conflict("Deux séances du stage se chevauchent.");
    const { events, sizes, venues } = schedules.get(b.date)!;
    if (isClosed(periods, b, venues)) throw conflict("Lieu fermé le " + b.date + ".");
    const available = hours.find((h) => h.coachId === b.coachId)?.available;
    if (
      (available &&
        !available.some(
          (a) => a.day === isoWeekday(b.date) && a.start <= b.startTime && a.end >= b.endTime,
        )) ||
      absences.some(
        (a) =>
          a.userId === b.coachId && a.startDate <= b.date && a.endDate >= b.date && overlaps(a),
      )
    )
      throw conflict("Intervenant indisponible le " + b.date + ".");
    const event = { ...b, groupId: p.id };
    sizes.set(p.id, p.maximum);
    const full = venueOverflow(venues, event, events, sizes);
    if (full) throw conflict("Capacité insuffisante pour " + full + " le " + b.date + ".");
    const related = new Set(
      memberships
        .filter(({ p }) => expectedOn({ period: p ?? undefined }, b.date))
        .map(({ s }) => s.groupId),
    );
    if (events.some((s) => related.has(s.groupId) && overlaps(s)))
      throw conflict("Un inscrit a déjà un entraînement le " + b.date + " à cette heure.");
    if (events.some((s) => s.coachId === b.coachId && overlaps(s)))
      throw conflict("Intervenant déjà affecté le " + b.date + ".");
    if (policy) {
      const reason = supervisionIssue(
        policy,
        venues,
        event,
        [
          ...events,
          ...p.blocks
            .slice(0, i)
            .filter((x) => x.date === b.date)
            .map((x) => ({ ...x, groupId: p.id })),
        ],
        sizes,
      );
      if (reason) throw conflict(reason);
    }
    return {
      coachId: b.coachId,
      groupId: p.id,
      dates: [b.date],
      start: b.startTime,
      end: b.endTime,
    };
  });
  const cost = forecastCost(db, rows, new Map());
  const token = createHash("sha256")
    .update(JSON.stringify([p, season, selected, coaches.map((c) => [c.id, c.displayName]), cost]))
    .digest("hex");
  return {
    name,
    season,
    selected,
    team,
    preview: {
      token,
      days: dates.length,
      startDate,
      endDate,
      legacy: selected.filter((m) => !m.p).length,
      ...cost,
    },
  };
}
export function registerCamps(app: FastifyInstance, db: Db) {
  app.get("/camps", async () => board(db));
  app.post("/camps/preview", async (req) => prepare(db, campInput.parse(req.body)).preview);
  app.post("/camps", async (req) => {
    const { proposal: p, token } = z
      .object({ proposal: campInput, token: z.string().length(64), confirmed: z.literal(true) })
      .parse(req.body);
    return db.transaction(
      (tx) => {
        const { selected, team, name, season, preview } = prepare(db, p);
        if (token !== preview.token) throw conflict("Le stage a changé. Vérifie le nouvel aperçu.");
        const now = new Date().toISOString();
        const groupId = p.id,
          admin = req.user!,
          seasonId = p.seasonId;
        tx.insert(groups)
          .values({
            id: groupId,
            name,
            coachIds: team,
            color: "#087578",
            createdAt: now,
            updatedAt: now,
          })
          .run();
        tx.insert(camps)
          .values({ groupId, seasonId, startDate: preview.startDate, endDate: preview.endDate })
          .run();
        tx.insert(capacityRules).values({ groupId, minimum: 0, maximum: p.maximum }).run();
        for (const { s, p: period } of selected) {
          if (!period) {
            tx.insert(enrollments)
              .values({
                swimmerId: s.id,
                personId: s.id,
                seasonId,
                startDate: season.startDate,
                endDate: season.endDate,
              })
              .run();
            tx.update(swimmers)
              .set({ updatedAt: now, updatedBy: admin.id })
              .where(eq(swimmers.id, s.id))
              .run();
          }
          const id = uuidv7();
          insertSwimmer(
            tx,
            admin,
            {
              id,
              groupId,
              firstName: s.firstName,
              lastName: s.lastName,
              birthYear: s.birthYear,
              birthDate: s.birthDate,
              emergency: s.emergency,
            },
            "enrollment",
          );
          tx.insert(enrollments)
            .values({
              swimmerId: id,
              personId: period?.personId ?? s.id,
              seasonId,
              startDate: preview.startDate,
              endDate: preview.endDate,
            })
            .run();
        }
        for (const block of p.blocks)
          tx.insert(sessions)
            .values({
              ...block,
              id: uuidv7(),
              groupId,
              seasonId,
              createdAt: now,
              updatedAt: now,
              createdBy: admin.id,
              coachAssignedAt: now,
              coachAssignedBy: admin.id,
            })
            .run();
        audit(tx, admin.id, "camp.create", "group", groupId, {
          seasonId,
          sessions: p.blocks.length,
          participants: selected.length,
        });
        return board(tx);
      },
      { behavior: "immediate" },
    );
  });
}
