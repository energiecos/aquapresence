import { createHash } from "node:crypto";
import {
  directorySchema,
  uuidv7,
  venueChain,
  venueKey,
  isClosed,
  type Venue,
  type DirectoryBoard,
} from "@aquapresence/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db, DbLike } from "../db/index.js";
import { venueDirectory, sessions, slots, closures } from "../db/schema.js";
import { AppError } from "../errors.js";
import { readDirectory } from "./venues.js";
import { notStarted } from "./sessionFactory.js";
import { audit } from "./audit.js";

function board(db: DbLike): DirectoryBoard {
  const labels = new Map<string, DirectoryBoard["labels"][number]>();
  for (const [kind, table] of [
    ["slots", slots],
    ["sessions", sessions],
    ["closures", closures],
  ] as const) {
    for (const row of db
      .select({ name: table.location, total: sql<number>`count(*)` })
      .from(table)
      .groupBy(table.location)
      .all()) {
      const key = venueKey(row.name);
      if (!key) continue;
      const counts = labels.get(key) ?? {
        name: row.name!.trim(),
        slots: 0,
        sessions: 0,
        closures: 0,
      };
      counts[kind] += row.total;
      labels.set(key, counts);
    }
  }
  return {
    ...readDirectory(db),
    labels: [...labels.values()].sort((a, b) => a.name.localeCompare(b.name, "fr")),
  };
}
function preview(db: DbLike, current: DirectoryBoard, venues: Venue[]) {
  const periods = db.select().from(closures).orderBy(closures.id).all();
  const changes = db
    .select()
    .from(sessions)
    .where(
      and(
        notStarted(),
        sql`NOT EXISTS(SELECT 1 FROM attendance a WHERE a.session_id=${sessions.id})`,
      ),
    )
    .orderBy(sessions.date, sessions.startTime, sessions.id)
    .all()
    .flatMap((s) => {
      const closed = isClosed(periods, s, venues);
      return closed === s.facilityClosed
        ? []
        : [{ id: s.id, name: s.location ?? "", date: s.date, time: s.startTime, closed }];
    });
  const matches = current.labels.map((l) => ({
    name: l.name,
    destination: venueChain(venues, l.name)[0]?.name ?? null,
  }));
  const token = createHash("sha256")
    .update(JSON.stringify([current, periods, venues, changes]))
    .digest("hex");
  return { token, affected: changes, matches };
}
export function registerVenues(app: FastifyInstance, db: Db) {
  app.get("/venues", async () => board(db));
  app.post("/venues/preview", async (req) =>
    preview(db, board(db), directorySchema.parse(req.body).venues),
  );
  app.post("/venues/apply", async (req) => {
    const { revision, venues, token } = directorySchema
      .extend({ token: z.string().length(64) })
      .parse(req.body);
    return db.transaction(
      (tx) => {
        const current = board(tx),
          result = preview(tx, current, venues);
        if (current.revision !== revision || token !== result.token)
          throw new AppError(
            "CONFLICT",
            "Les lieux ou les séances ont changé. Recharge le répertoire et refais l’aperçu.",
          );
        const row = { id: 1, revision: uuidv7(), payload: JSON.stringify(venues) };
        tx.insert(venueDirectory)
          .values(row)
          .onConflictDoUpdate({ target: venueDirectory.id, set: row })
          .run();
        const now = new Date().toISOString();
        for (const change of result.affected)
          tx.update(sessions)
            .set({
              updatedAt: now,
              facilityClosed: change.closed,
              status: change.closed ? "cancelled" : "planned",
            })
            .where(eq(sessions.id, change.id))
            .run();
        audit(tx, req.user!.id, "venues.update", "directory", row.revision, {
          count: venues.length,
          changes: result.affected.length,
        });
        return board(tx);
      },
      { behavior: "immediate" },
    );
  });
}
