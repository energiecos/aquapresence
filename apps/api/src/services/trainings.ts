// Training library: read by every account, changed by its author or the office.
import { canEditTraining, idSchema, trainingInput, uuidv7 } from "@aquapresence/shared";
import { count, eq } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { DbLike } from "../db/index.js";
import { trainings, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";

// shortcut: the whole library travels at each reading, paginate before raising this.
export const MAX_TRAININGS = 500;

export function registerTrainings(app: FastifyInstance) {
  const { db } = app;
  app.get("/trainings", async () => ({
    trainings: db
      .select({
        id: trainings.id,
        title: trainings.title,
        content: trainings.content,
        authorId: trainings.authorId,
        authorName: users.displayName,
        updatedAt: trainings.updatedAt,
      })
      .from(trainings)
      .innerJoin(users, eq(users.id, trainings.authorId))
      .all()
      .sort((a, b) => a.title.localeCompare(b.title, "fr", { numeric: true })),
  }));

  app.post("/trainings", async (req, reply) => {
    const input = trainingInput.parse(req.body);
    const id = uuidv7();
    const now = new Date().toISOString();
    db.transaction((tx) => {
      if (tx.select({ n: count() }).from(trainings).get()!.n >= MAX_TRAININGS)
        throw new AppError(
          "CONFLICT",
          `Le cahier contient déjà ${MAX_TRAININGS} séances types. Supprimes-en avant d’en ajouter.`,
        );
      tx.insert(trainings)
        .values({ ...input, id, authorId: req.user!.id, createdAt: now, updatedAt: now })
        .run();
      audit(tx, req.user!.id, "training.create", "training", id);
    });
    reply.code(201);
    return { id };
  });

  const editable = (tx: DbLike, req: FastifyRequest) => {
    const id = idSchema.parse((req.params as { id: string }).id);
    const row = tx.select().from(trainings).where(eq(trainings.id, id)).get();
    if (!row) throw new AppError("NOT_FOUND", "Cette séance type n’existe plus.");
    if (!canEditTraining(req.user!, row))
      throw new AppError("FORBIDDEN", "Seuls son auteur et le bureau modifient une séance type.");
    return id;
  };
  app.patch("/trainings/:id", async (req) => {
    const input = trainingInput.parse(req.body);
    return db.transaction((tx) => {
      const id = editable(tx, req);
      tx.update(trainings)
        .set({ ...input, updatedAt: new Date().toISOString() })
        .where(eq(trainings.id, id))
        .run();
      audit(tx, req.user!.id, "training.update", "training", id);
      return { id };
    });
  });
  app.delete("/trainings/:id", async (req) =>
    db.transaction((tx) => {
      const id = editable(tx, req);
      tx.delete(trainings).where(eq(trainings.id, id)).run();
      audit(tx, req.user!.id, "training.delete", "training", id);
      return { id };
    }),
  );
}
