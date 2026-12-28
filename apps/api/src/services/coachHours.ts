import type { FastifyInstance } from "fastify";
import { and, eq, ne } from "drizzle-orm";
import { hourDeclaration, uuidv7 } from "@aquapresence/shared";
import { seasons, coachHours } from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import type { DbLike } from "../db/index.js";

export function declarations(db: DbLike, owner?: string) {
  return db
    .select({ record: coachHours })
    .from(coachHours)
    .innerJoin(seasons, eq(seasons.id, coachHours.seasonId))
    .where(and(ne(seasons.status, "closed"), owner ? eq(coachHours.coachId, owner) : undefined))
    .orderBy(coachHours.seasonId, coachHours.coachId)
    .all()
    .map(({ record }) => ({
      ...hourDeclaration.parse(JSON.parse(record.payload)),
      coachId: record.coachId,
      seasonId: record.seasonId,
      revision: record.revision,
    }));
}
export function registerCoachHours(app: FastifyInstance) {
  const db = app.db;
  const conflict = () =>
    new AppError(
      "CONFLICT",
      "La saison, le compte ou la déclaration a changé. Recharge les disponibilités.",
    );
  const read = (id: string) => ({
    seasons: db
      .select({ id: seasons.id, label: seasons.label })
      .from(seasons)
      .where(ne(seasons.status, "closed"))
      .orderBy(seasons.startDate)
      .all(),
    entries: declarations(db, id),
  });
  app.get("/coach-hours", async (req) => {
    const id = req.user!.id;
    return read(id);
  });
  app.post("/coach-hours", async (req) => {
    const id = req.user!.id;
    const data = hourDeclaration.parse(req.body);
    return db.transaction(
      (tx) => {
        const current = tx
          .select()
          .from(coachHours)
          .where(and(eq(coachHours.coachId, id), eq(coachHours.seasonId, data.seasonId)))
          .get();
        if (
          (current?.revision ?? null) !== data.revision ||
          !tx
            .select()
            .from(seasons)
            .where(and(eq(seasons.id, data.seasonId), ne(seasons.status, "closed")))
            .get()
        )
          throw conflict();
        const row = {
          coachId: id,
          seasonId: data.seasonId,
          revision: uuidv7(),
          payload: JSON.stringify(data),
        };
        tx.insert(coachHours)
          .values(row)
          .onConflictDoUpdate({ target: [coachHours.coachId, coachHours.seasonId], set: row })
          .run();
        audit(tx, id, "availability.update", "season", data.seasonId, {
          count: data.available?.length ?? null,
        });
        return read(id);
      },
      { behavior: "immediate" },
    );
  });
}
