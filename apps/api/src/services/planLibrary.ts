import { createHash } from "node:crypto";
import { uuidv7, idSchema, planInput, type Withdrawal } from "@aquapresence/shared";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db, DbLike } from "../db/index.js";
import {
  groups,
  planRevisions,
  planMembers,
  publications,
  scenarios,
  seasons,
  sessions,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import { parisNow } from "./sessionFactory.js";

const conflict = () =>
  new AppError(
    "CONFLICT",
    "Cette version a changé ou a déjà été retirée. Actualise puis vérifie la proposition.",
  );
export const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const planTitle = z.string().trim().min(1).max(100);
const meta = {
  id: scenarios.id,
  revision: scenarios.revision,
  name: scenarios.name,
  author: scenarios.author,
  updatedAt: scenarios.updatedAt,
  seasonId: scenarios.seasonId,
};

export function withdrawal(db: DbLike, id: string, seasonId?: string): Withdrawal {
  const batch = db.select().from(publications).where(eq(publications.id, id)).get();
  if (!batch || batch.withdrawnAt || (seasonId && batch.seasonId !== seasonId)) throw conflict();
  const now = parisNow();
  const items = db
    .select({
      s: sessions,
      group: groups.name,
      archived: groups.archived,
      season: seasons.status,
      snapshot: planMembers.snapshot,
      marked: sql<number>`exists(select 1 from attendance where session_id=${sessions.id})`,
      linked: sql<number>`exists(select 1 from admissions where trial_session=${sessions.id}) or exists(select 1 from substitutions where session_id=${sessions.id} and state!='cancelled') or exists(select 1 from communications where session_id=${sessions.id})`,
    })
    .from(planMembers)
    .innerJoin(sessions, eq(sessions.id, planMembers.sessionId))
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
    .where(eq(planMembers.publicationId, id))
    .orderBy(sessions.date, sessions.startTime, sessions.id)
    .all()
    .map(({ s, group, archived, season, snapshot, marked, linked }) => {
      const reason =
        season === "closed"
          ? "Saison clôturée"
          : archived
            ? "Groupe archivé"
            : marked
              ? "Appel renseigné"
              : s.date <= now.date
                ? "Séance passée ou du jour"
                : linked
                  ? "Message, essai ou remplacement associé"
                  : s.deletedAt || s.status !== "planned" || digest(s) !== snapshot
                    ? "Séance modifiée"
                    : "";
      return { id: s.id, group, date: s.date, start: s.startTime, reason };
    });
  return {
    title: batch.title,
    id,
    token: digest([id, items]),
    items,
    missing: batch.created - items.length,
  };
}
export function removePlan(tx: DbLike, preview: Withdrawal, actor: string) {
  const ids = preview.items.filter((i) => !i.reason).map((i) => i.id);
  if (!ids.length) throw conflict();
  const now = new Date().toISOString();
  for (let i = 0; i < ids.length; i += 400)
    tx.update(sessions)
      .set({ deletedAt: now, updatedAt: now })
      .where(inArray(sessions.id, ids.slice(i, i + 400)))
      .run();
  tx.update(publications)
    .set({ withdrawnAt: now, removed: ids.length })
    .where(eq(publications.id, preview.id))
    .run();
  audit(tx, actor, "plan.withdraw", "publication", preview.id, {
    removed: ids.length,
    protected: preview.items.length - ids.length,
  });
  return { removed: ids.length };
}

export function registerPlanLibrary(app: FastifyInstance, db: Db) {
  app.get("/planner/library", async () => ({
    scenarios: db.select(meta).from(scenarios).orderBy(desc(scenarios.updatedAt)).all(),
    publications: db.select().from(publications).orderBy(desc(publications.publishedAt)).all(),
  }));
  app.get("/planner/scenarios/:id", async (req) => {
    const { id } = z.object({ id: idSchema }).parse(req.params);
    const row = db.select().from(scenarios).where(eq(scenarios.id, id)).get();
    if (!row) throw conflict();
    const { version } = z
      .object({ version: z.coerce.number().int().positive().optional() })
      .parse(req.query);
    const source = version
      ? db
          .select()
          .from(planRevisions)
          .where(and(eq(planRevisions.scenarioId, id), eq(planRevisions.revision, version)))
          .get()
      : row;
    if (!source) throw conflict();
    return {
      id,
      seasonId: row.seasonId,
      name: source.name,
      revision: source.revision,
      author: source.author,
      updatedAt: source.updatedAt,
      proposal: planInput.parse(JSON.parse(source.proposal)),
    };
  });
  app.post("/planner/scenarios", async (req) => {
    const { name, proposal, edit } = z
      .object({
        name: planTitle,
        proposal: planInput,
        edit: z.object({ id: idSchema, revision: z.int().positive() }).optional(),
      })
      .parse(req.body);
    const seasonId = proposal.seasonId;
    const season = db.select().from(seasons).where(eq(seasons.id, seasonId)).get();
    if (!season || season.status === "closed") throw new AppError("SEASON_CLOSED");
    const same = db
      .select(meta)
      .from(scenarios)
      .where(and(eq(scenarios.seasonId, seasonId), eq(scenarios.name, name)))
      .get();
    if (same && same.id !== edit?.id)
      throw new AppError(
        "CONFLICT",
        "Ce nom existe déjà pour la saison. Choisis un autre nom ou charge la version enregistrée.",
      );
    return db.transaction((tx) => {
      const data = {
        name,
        seasonId,
        updatedAt: new Date().toISOString(),
        author: req.user!.displayName,
        proposal: JSON.stringify(proposal),
        revision: (edit?.revision ?? 0) + 1,
      };
      const row = edit
        ? tx
            .update(scenarios)
            .set(data)
            .where(
              and(
                eq(scenarios.id, edit.id),
                eq(scenarios.seasonId, seasonId),
                eq(scenarios.revision, edit.revision),
              ),
            )
            .returning(meta)
            .get()
        : tx
            .insert(scenarios)
            .values({ ...data, id: uuidv7() })
            .returning(meta)
            .get();
      if (!row) throw conflict();
      tx.insert(planRevisions)
        .values({
          scenarioId: row.id,
          name,
          revision: row.revision,
          author: row.author,
          updatedAt: row.updatedAt,
          proposal: data.proposal,
        })
        .run();
      audit(tx, req.user!.id, "plan.save", "scenario", row.id, { revision: row.revision });
      return row;
    });
  });
  app.post("/planner/withdraw", async (req) => {
    const { id, token } = z
      .object({ id: idSchema, token: z.string().length(64).optional() })
      .parse(req.body);
    return db.transaction((tx) => {
      const preview = withdrawal(tx, id);
      if (!token) return preview;
      if (preview.token !== token) throw conflict();
      return removePlan(tx, preview, req.user!.id);
    });
  });
}
