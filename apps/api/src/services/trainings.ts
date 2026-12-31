// Training library: read by every account, changed by its author or the office.
import {
  canEditTraining,
  fileType,
  idSchema,
  MAX_LIBRARY,
  MAX_TRAINING_FILE,
  MAX_TRAINING_FILES,
  trainingFileName,
  trainingInput,
  uuidv7,
} from "@aquapresence/shared";
import { count, eq, isNotNull, sum } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { DbLike } from "../db/index.js";
import { sessions, trainingFiles, trainings, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { COOKIE, documentLimit } from "../plugins/auth.js";
import { audit } from "./audit.js";
import { findSession } from "./auth.js";
import { contentDisposition } from "./exports.js";

// shortcut: the whole library travels at each reading, paginate before raising this.
export const MAX_TRAININGS = 500;

const ZIP = "PK\x03\x04"; // every Office and LibreOffice document
const START: Record<string, string> = {
  "application/pdf": "%PDF-",
  "image/jpeg": "\xff\xd8\xff",
  "image/png": "\x89PNG\r\n\x1a\n",
};
/** The first bytes must be those of the type its name announces. */
const isGenuine = (name: string, body: Buffer) => {
  const start = START[fileType(name)!] ?? ZIP;
  return body.toString("latin1", 0, start.length) === start;
};

/** Documents about to leave the library also leave the sessions that show them, on every device. */
function withdraw(tx: DbLike, ids: string[]) {
  const rows = tx
    .select({ id: sessions.id, files: sessions.trainingFiles })
    .from(sessions)
    .where(isNotNull(sessions.trainingFiles))
    .all();
  for (const { id, files } of rows) {
    const left = files!.filter((f) => !ids.includes(f.id));
    if (left.length < files!.length)
      tx.update(sessions)
        .set({ trainingFiles: left, updatedAt: new Date().toISOString() })
        .where(eq(sessions.id, id))
        .run();
  }
}

export function registerTrainings(app: FastifyInstance) {
  const { db } = app;
  app.get("/trainings", async () => {
    const files = db
      .select({
        id: trainingFiles.id,
        trainingId: trainingFiles.trainingId,
        name: trainingFiles.name,
        size: trainingFiles.size,
      })
      .from(trainingFiles)
      .orderBy(trainingFiles.id)
      .all();
    return {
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
        .map((t) => ({
          ...t,
          files: files
            .filter((f) => f.trainingId === t.id)
            .map(({ id, name, size }) => ({ id, name, size })),
        }))
        .sort((a, b) => a.title.localeCompare(b.title, "fr", { numeric: true })),
    };
  });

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

  const param = (req: FastifyRequest) => idSchema.parse((req.params as { id: string }).id);
  const editable = (tx: DbLike, req: FastifyRequest, id = param(req)) => {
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
      withdraw(
        tx,
        tx
          .select({ id: trainingFiles.id })
          .from(trainingFiles)
          .where(eq(trainingFiles.trainingId, id))
          .all()
          .map((f) => f.id),
      );
      tx.delete(trainings).where(eq(trainings.id, id)).run();
      audit(tx, req.user!.id, "training.delete", "training", id);
      return { id };
    }),
  );

  // Documents: read by every account, like the text.
  app.addContentTypeParser("application/octet-stream", { parseAs: "buffer" }, (_req, body, done) =>
    done(null, body),
  );
  app.post(
    "/trainings/:id/files",
    {
      bodyLimit: MAX_TRAINING_FILE,
      // The session comes first: a stranger never makes the server hold 5 MiB.
      onRequest: async (req) => {
        const token = req.cookies[COOKIE];
        if (!token || !findSession(db, token)) throw new AppError("UNAUTHENTICATED");
      },
      ...documentLimit(app),
    },
    async (req, reply) => {
      const named = trainingFileName.safeParse((req.query as { name?: unknown }).name);
      const body = req.body;
      if (!named.success || !Buffer.isBuffer(body) || !isGenuine(named.data, body))
        throw new AppError(
          "VALIDATION_ERROR",
          "Document refusé. Formats acceptés : PDF, JPEG, PNG, DOCX, XLSX, PPTX, ODT et ODS.",
        );
      const id = uuidv7();
      db.transaction((tx) => {
        const trainingId = editable(tx, req);
        const own = tx
          .select({ n: count() })
          .from(trainingFiles)
          .where(eq(trainingFiles.trainingId, trainingId))
          .get()!.n;
        if (own >= MAX_TRAINING_FILES)
          throw new AppError(
            "CONFLICT",
            `Une séance type garde ${MAX_TRAINING_FILES} documents au maximum.`,
          );
        const used = Number(
          tx
            .select({ n: sum(trainingFiles.size) })
            .from(trainingFiles)
            .get()!.n,
        );
        if (used + body.length > MAX_LIBRARY)
          throw new AppError(
            "CONFLICT",
            "Le cahier n’a plus de place pour ce document. Supprimes-en avant d’en ajouter.",
          );
        tx.insert(trainingFiles)
          .values({
            id,
            trainingId,
            name: named.data,
            size: body.length,
            content: body.toString("base64"),
            createdAt: new Date().toISOString(),
          })
          .run();
        audit(tx, req.user!.id, "training.attach", "training", trainingId);
      });
      reply.code(201);
      return { id };
    },
  );
  const fileOf = (tx: DbLike, req: FastifyRequest) => {
    const row = tx
      .select()
      .from(trainingFiles)
      .where(eq(trainingFiles.id, param(req)))
      .get();
    if (!row) throw new AppError("NOT_FOUND", "Ce document n’est plus dans le cahier.");
    return row;
  };
  app.get("/training-files/:id", documentLimit(app), async (req, reply) => {
    const file = fileOf(db, req);
    return reply
      .type(fileType(file.name)!)
      .header("Content-Disposition", contentDisposition(file.name))
      .send(Buffer.from(file.content, "base64"));
  });
  app.delete("/training-files/:id", async (req) =>
    db.transaction((tx) => {
      const file = fileOf(tx, req);
      editable(tx, req, file.trainingId);
      withdraw(tx, [file.id]);
      tx.delete(trainingFiles).where(eq(trainingFiles.id, file.id)).run();
      audit(tx, req.user!.id, "training.detach", "training", file.trainingId);
      return { id: file.id };
    }),
  );
}
