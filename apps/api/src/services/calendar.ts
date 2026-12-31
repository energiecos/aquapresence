import {
  canAccess,
  closureInput,
  closureProblem,
  idSchema,
  isClosed,
  noticeInput,
  toParisDate,
  toParisTime,
  uuidv7,
} from "@aquapresence/shared";
import { and, eq, gte, isNull, ne, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Db, DbLike } from "../db/index.js";
import { closures, notices, seasons, sessions, slots } from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import { readDirectory } from "./venues.js";

export function assertOpen(db: DbLike, session: Parameters<typeof isClosed>[1]) {
  if (isClosed(db.select().from(closures).all(), session, readDirectory(db).venues))
    throw new AppError("CONFLICT", "L’établissement est fermé pendant ce créneau.");
}

/** A session typed by hand: during the closure of one place, it must say where it is held. */
export function assertBookable(
  db: DbLike,
  user: { role: string },
  session: Parameters<typeof isClosed>[1],
) {
  const known =
    user.role === "admin"
      ? undefined
      : db
          .select({ location: slots.location })
          .from(slots)
          .all()
          .map((s) => s.location);
  const periods = db.select().from(closures).all();
  const problem = closureProblem(periods, session, readDirectory(db).venues, known);
  if (problem) throw new AppError("CONFLICT", problem);
}

// Only revert cancellations caused by a closure. Completed sessions and past marks are protected.
// From today on, a roll call already started is suspended too: its marks come back with the session.
export function reconcileClosures(tx: DbLike, actor: string, delegated = false) {
  const cancelled: string[] = [],
    restored: string[] = [];
  const venues = readDirectory(tx).venues;
  const periods = tx.select().from(closures).all();
  const rows = tx
    .select({ session: sessions })
    .from(sessions)
    .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
    .where(
      and(
        ne(seasons.status, "closed"),
        isNull(sessions.deletedAt),
        or(
          eq(sessions.facilityClosed, true),
          and(
            eq(sessions.status, "planned"),
            or(
              gte(sessions.date, toParisDate(new Date().toISOString())),
              sql`NOT EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = ${sessions.id})`,
            ),
          ),
        ),
      ),
    )
    .all();
  const now = new Date().toISOString();
  for (const { session } of rows) {
    const closed = isClosed(periods, session, venues);
    if (closed !== session.facilityClosed) {
      (closed ? cancelled : restored).push(session.id);
      if (delegated && cancelled.length + restored.length > 10)
        throw new AppError(
          "FORBIDDEN",
          "Au-delà de 10 séances modifiées, demande à un administrateur d’enregistrer la fermeture.",
        );
      tx.update(sessions)
        .set({ facilityClosed: closed, status: closed ? "cancelled" : "planned", updatedAt: now })
        .where(eq(sessions.id, session.id))
        .run();
    }
  }
  const count = cancelled.length + restored.length;
  if (count) audit(tx, actor, "closures.reconcile", "user", actor, { count, cancelled, restored });
}

export function registerCalendar(app: FastifyInstance, db: Db) {
  app.get("/calendar", async (req) => ({
    venueNames: canAccess(req.user, "closures") ? readDirectory(db).venues.map((v) => v.name) : [],
    closures: canAccess(req.user, "closures")
      ? db.select().from(closures).orderBy(closures.startDate).all()
      : [],
    notices: canAccess(req.user, "notices")
      ? db.select().from(notices).orderBy(notices.starts).all()
      : [],
  }));
  for (const kind of ["closures", "notices"] as const) {
    const table = kind === "closures" ? closures : notices;
    const path = "/calendar/" + kind;
    for (const method of ["POST", "PATCH", "DELETE"] as const) {
      app.route({
        method,
        url: method === "POST" ? path : path + "/:id",
        handler: async (req) => {
          const id =
            method === "POST" ? uuidv7() : idSchema.parse((req.params as { id: string }).id);
          return db.transaction((tx) => {
            if (
              method !== "POST" &&
              !tx.select({ id: table.id }).from(table).where(eq(table.id, id)).get()
            )
              throw new AppError("NOT_FOUND", "Élément introuvable.");
            if (method === "DELETE") tx.delete(table).where(eq(table.id, id)).run();
            else if (kind === "closures") {
              const data = closureInput.parse(req.body);
              if (method === "POST")
                tx.insert(closures)
                  .values({ ...data, id })
                  .run();
              else tx.update(closures).set(data).where(eq(closures.id, id)).run();
            } else {
              const data = { ...noticeInput.parse(req.body), revision: uuidv7() };
              if (method === "POST")
                tx.insert(notices)
                  .values({ ...data, id })
                  .run();
              else tx.update(notices).set(data).where(eq(notices.id, id)).run();
            }
            if (kind === "closures")
              reconcileClosures(tx, req.user!.id, req.user!.role !== "admin");
            audit(
              tx,
              req.user!.id,
              kind + "." + { POST: "create", PATCH: "update", DELETE: "delete" }[method],
              kind,
              id,
            );
            return { id };
          });
        },
      });
    }
  }
}
export function liveNotices(db: Db, role: string) {
  const iso = new Date().toISOString();
  const now = toParisDate(iso) + "T" + toParisTime(iso);
  return db
    .select()
    .from(notices)
    .where(eq(notices.enabled, true))
    .orderBy(notices.starts)
    .all()
    .filter(
      (n) => (n.audience === "all" || n.audience === role) && n.starts <= now && now < n.ends,
    );
}
