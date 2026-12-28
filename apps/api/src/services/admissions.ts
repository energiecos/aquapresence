import { waitingIdentity } from "./intake.js";
import {
  folded,
  addCandidate,
  addDays,
  idSchema,
  limitRule,
  uuidv7,
  type Places,
} from "@aquapresence/shared";
import { and, asc, eq, gte, isNull, lte, ne } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db, DbLike } from "../db/index.js";
import {
  admissions,
  capacityRules,
  enrollments,
  groups,
  seasons,
  sessions,
  swimmers,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import { checkCapacity, occupancy } from "./capacity.js";
import { parisNow } from "./sessionFactory.js";
import { insertSwimmer } from "./swimmers.js";

const conflict = (message = "La demande a changé. Actualise la file avant de continuer.") =>
  new AppError("CONFLICT", message);
const invalid = (message: string) => new AppError("VALIDATION_ERROR", message);
function group(tx: DbLike, id: string) {
  const g = tx.select().from(groups).where(eq(groups.id, id)).get();
  if (!g || g.archived) throw conflict("Groupe absent ou archivé.");
}
function queue(tx: DbLike, id: string) {
  return tx
    .select()
    .from(admissions)
    .where(and(eq(admissions.groupId, id), eq(admissions.converted, false)))
    .orderBy(asc(admissions.rank), admissions.id)
    .all();
}
const nextRank = (tx: DbLike, id: string) => (queue(tx, id).at(-1)?.rank ?? 0) + 1;
function dashboard(db: Db): Places {
  const today = parisNow().date;
  const all = db
    .select()
    .from(groups)
    .where(eq(groups.archived, false))
    .orderBy(groups.priority, groups.name)
    .all();
  const rows = db
    .select()
    .from(admissions)
    .innerJoin(groups, eq(groups.id, admissions.groupId))
    .where(eq(groups.archived, false))
    .orderBy(admissions.rank, admissions.id)
    .all()
    .map((row) => row.admissions);
  const active = rows.filter((r) => !r.converted);
  return {
    today,
    queue: active,
    groups: all.map((g) => ({
      id: g.id,
      name: g.name,
      ...occupancy(db, g.id, today),
      limit: db.select().from(capacityRules).where(eq(capacityRules.groupId, g.id)).get() ?? null,
      waiting: active.filter((r) => r.groupId === g.id && r.outcome !== "declined").length,
      trials: rows.filter((r) => r.groupId === g.id && r.trialDate).length,
      converted: rows.filter((r) => r.groupId === g.id && r.converted && r.trialDate).length,
    })),
    sessions: db
      .select({
        id: sessions.id,
        groupId: sessions.groupId,
        date: sessions.date,
        start: sessions.startTime,
      })
      .from(sessions)
      .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
      .where(
        and(
          eq(seasons.status, "active"),
          ne(sessions.status, "cancelled"),
          isNull(sessions.deletedAt),
          gte(sessions.date, addDays(today, -30)),
          lte(sessions.date, addDays(today, 90)),
        ),
      )
      .orderBy(sessions.date, sessions.startTime)
      .all(),
  };
}

const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("trial"), sessionId: idSchema.nullable() }),
  z.object({ action: z.literal("outcome"), result: z.enum(["present", "absent", "declined"]) }),
  z.object({ action: z.literal("move"), groupId: idSchema }),
  z.object({ action: z.literal("up"), previousId: idSchema }),
  z.object({ action: z.literal("admit"), acceptNamesake: z.boolean().optional() }),
  z.object({ action: z.literal("remove"), confirm: z.literal(true) }),
]);
export function registerAdmissions(app: FastifyInstance, db: Db) {
  app.get("/places", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
    return dashboard(db);
  });
  app.post("/places/limit", async (req) => {
    const { groupId, rule, previous } = z
      .object({ groupId: idSchema, rule: limitRule.nullable(), previous: limitRule.nullable() })
      .parse(req.body);
    return db.transaction(
      (tx) => {
        group(tx, groupId);
        const old = tx.select().from(capacityRules).where(eq(capacityRules.groupId, groupId)).get();
        if (
          (old?.maximum ?? null) !== (previous?.maximum ?? null) ||
          (old?.minimum ?? null) !== (previous?.minimum ?? null)
        )
          throw conflict();
        if (rule) {
          if (rule.groupId !== groupId) throw invalid("Groupe incohérent.");
          tx.insert(capacityRules)
            .values(rule)
            .onConflictDoUpdate({ target: capacityRules.groupId, set: rule })
            .run();
          checkCapacity(tx, groupId);
        } else tx.delete(capacityRules).where(eq(capacityRules.groupId, groupId)).run();
        audit(tx, req.user!.id, "places.limit", "group", groupId, { rule });
        return { saved: true };
      },
      { behavior: "immediate" },
    );
  });
  app.post("/places/wait", async (req) => {
    const data = addCandidate.parse(req.body);
    return db.transaction(
      (tx) => {
        group(tx, data.groupId);
        if (
          queue(tx, data.groupId).some(
            (p) =>
              folded(p.firstName) === folded(data.firstName) &&
              folded(p.lastName) === folded(data.lastName) &&
              p.birthYear === (data.birthYear ?? null),
          )
        )
          throw conflict("Une demande similaire figure déjà dans cette file.");
        const id = uuidv7();
        tx.insert(admissions)
          .values({
            ...data,
            id,
            revision: uuidv7(),
            createdAt: new Date().toISOString(),
            rank: nextRank(tx, data.groupId),
          })
          .run();
        audit(tx, req.user!.id, "places.wait", "admission", id, { groupId: data.groupId });
        return { id };
      },
      { behavior: "immediate" },
    );
  });
  app.post("/places/queue/:id", async (req) => {
    const { id } = z.object({ id: idSchema }).parse(req.params);
    const { revision } = z.object({ revision: idSchema }).parse(req.body);
    const input = command.parse(req.body);
    return db.transaction(
      (tx) => {
        const row = tx.select().from(admissions).where(eq(admissions.id, id)).get();
        if (!row || row.converted || row.revision !== revision) throw conflict();
        group(tx, row.groupId);
        const now = parisNow();
        const update = (patch: Partial<typeof admissions.$inferInsert>) =>
          tx
            .update(admissions)
            .set({ ...patch, revision: uuidv7() })
            .where(eq(admissions.id, id))
            .run();
        const session = (sessionId: string) => {
          const s = tx
            .select({ event: sessions, season: seasons.status })
            .from(sessions)
            .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
            .where(eq(sessions.id, sessionId))
            .get();
          if (
            !s ||
            s.season !== "active" ||
            s.event.deletedAt ||
            s.event.status === "cancelled" ||
            s.event.groupId !== row.groupId
          )
            throw conflict("Séance indisponible. Choisis une séance active de ce groupe.");
          return s.event;
        };
        switch (input.action) {
          case "up": {
            const list = queue(tx, row.groupId),
              prior = list[list.findIndex((r) => r.id === id) - 1];
            if (!prior || prior.id !== input.previousId) throw conflict();
            tx.update(admissions)
              .set({ rank: row.rank, revision: uuidv7() })
              .where(eq(admissions.id, prior.id))
              .run();
            update({ rank: prior.rank });
            break;
          }
          case "trial": {
            if (row.outcome) throw conflict("Un résultat est déjà enregistré.");
            const date = input.sessionId ? session(input.sessionId).date : null;
            update({ trialSession: input.sessionId, trialDate: date });
            checkCapacity(tx, row.groupId);
            break;
          }
          case "outcome": {
            if (!row.trialSession) throw invalid("Aucune séance d’essai.");
            const event = session(row.trialSession);
            if (
              event.date !== row.trialDate ||
              event.date > now.date ||
              (event.date === now.date && event.startTime > now.time)
            )
              throw conflict("La séance est future ou déplacée. Vérifie sa date.");
            update({ outcome: input.result });
            break;
          }
          case "move": {
            if (row.trialSession)
              throw conflict(
                "Un essai est lié à ce groupe. Annule la réservation avant le transfert.",
              );
            group(tx, input.groupId);
            if (input.groupId === row.groupId) throw conflict();
            if (
              queue(tx, input.groupId).some(
                (p) =>
                  folded(p.firstName) === folded(row.firstName) &&
                  folded(p.lastName) === folded(row.lastName) &&
                  p.birthYear === row.birthYear,
              )
            )
              throw conflict("Une demande similaire figure déjà dans cette file.");
            const rule = tx
              .select()
              .from(capacityRules)
              .where(eq(capacityRules.groupId, input.groupId))
              .get();
            if (rule && occupancy(tx, input.groupId).peak >= rule.maximum)
              throw conflict("Destination complète.");
            update({ groupId: input.groupId, rank: nextRank(tx, input.groupId) });
            break;
          }
          case "remove":
            tx.delete(admissions).where(eq(admissions.id, id)).run();
            break;
          case "admit": {
            if (row.trialSession && row.outcome !== "present")
              throw conflict("Seul un essai réalisé peut être converti.");
            const season = tx
              .select()
              .from(seasons)
              .where(
                and(
                  eq(seasons.status, "active"),
                  lte(seasons.startDate, now.date),
                  gte(seasons.endDate, now.date),
                ),
              )
              .get();
            if (!season) throw conflict("Il faut une saison active couvrant aujourd’hui.");
            const startDate = row.trialDate === now.date ? addDays(now.date, 1) : now.date;
            if (startDate > season.endDate)
              throw conflict("La saison prend fin le jour de l’essai.");
            const linked = waitingIdentity(tx, id, row.groupId, season.id);
            const similar = tx
              .select()
              .from(swimmers)
              .where(isNull(swimmers.deletedAt))
              .all()
              .some(
                (s) =>
                  folded(s.firstName) === folded(row.firstName) &&
                  folded(s.lastName) === folded(row.lastName),
              );
            if (!linked && similar && !input.acceptNamesake)
              throw conflict(
                "Un homonyme existe. Vérifie les dossiers avant de confirmer une nouvelle identité.",
              );
            insertSwimmer(
              tx,
              req.user!,
              {
                id,
                groupId: row.groupId,
                firstName: linked?.profile.firstName ?? row.firstName,
                lastName: linked?.profile.lastName ?? row.lastName,
                birthYear: linked ? linked.profile.birthYear : row.birthYear,
                birthDate: linked?.profile.birthDate,
                emergency: linked?.profile.emergency,
              },
              "enrollment",
            );
            tx.insert(enrollments)
              .values({
                swimmerId: id,
                personId: linked?.personId ?? id,
                seasonId: season.id,
                startDate,
                endDate: season.endDate,
              })
              .run();
            update({ converted: true, firstName: "", lastName: "", birthYear: null });
            checkCapacity(tx, row.groupId);
            break;
          }
        }
        audit(tx, req.user!.id, "places." + input.action, "admission", id, {
          groupId: row.groupId,
          ...(input.action === "move" ? { to: input.groupId } : {}),
        });
        return { saved: true };
      },
      { behavior: "immediate" },
    );
  });
}
