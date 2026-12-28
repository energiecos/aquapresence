import {
  createMessage,
  messagesQuery,
  messageUpdate,
  MESSAGES_PER_PAGE,
  idSchema,
  uuidv7,
  type ClubMessage,
  type MessageView,
} from "@aquapresence/shared";
import { and, count, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { DbLike } from "../db/index.js";
import { communications as messages, messageReads, groups, sessions, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { requireAdmin } from "../plugins/auth.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { requireTeam } from "./access.js";

const kinds: Record<MessageView, ClubMessage["kind"][]> = {
  idees: ["club", "app"],
  groupes: ["group"],
  prive: ["private"],
  signalements: ["report"],
};

// Never use the browser's copy of the group or the sender's old account role.
function teams(db: DbLike, user: AuthUser) {
  const all = db
    .select({ id: groups.id, name: groups.name, team: groups.coachIds })
    .from(groups)
    .where(eq(groups.archived, false))
    .orderBy(groups.priority, groups.name)
    .all();
  return all
    .filter((g) => user.role === "admin" || g.team.includes(user.id))
    .map(({ id, name }) => ({ id, name }));
}

function visible(user: AuthUser, eligible: { id: string }[]) {
  return user.role === "admin"
    ? undefined
    : or(
        and(
          eq(messages.authorId, user.id),
          or(
            isNull(messages.groupId),
            inArray(
              messages.groupId,
              eligible.map((g) => g.id),
            ),
          ),
        ),
        eligible.length
          ? and(
              eq(messages.kind, "group"),
              inArray(
                messages.groupId,
                eligible.map((g) => g.id),
              ),
            )
          : undefined,
      );
}
function unseen(id: string) {
  return sql<number>`NOT EXISTS (SELECT 1 FROM message_reads r WHERE r.user_id=${id} AND r.message_id=${messages.id} AND r.revision=${messages.updatedAt})`;
}
function markRead(db: DbLike, userId: string, messageId: string, revision: string) {
  db.insert(messageReads)
    .values({ userId, messageId, revision })
    .onConflictDoUpdate({
      target: [messageReads.userId, messageReads.messageId],
      set: { revision },
    })
    .run();
}

export function unreadRevisions(db: DbLike, user: AuthUser) {
  return db
    .select({ id: messages.id, revision: messages.updatedAt })
    .from(messages)
    .where(and(visible(user, user.role === "admin" ? [] : teams(db, user)), unseen(user.id)))
    .all()
    .map((row) => row.id + "@" + row.revision);
}
function unreadCounts(db: DbLike, user: AuthUser) {
  const counters = { idees: 0, groupes: 0, prive: 0, signalements: 0 };
  for (const row of db
    .select({ kind: messages.kind, n: count() })
    .from(messages)
    .where(and(visible(user, user.role === "admin" ? [] : teams(db, user)), unseen(user.id)))
    .groupBy(messages.kind)
    .all()) {
    for (const view of Object.keys(kinds) as MessageView[])
      if (kinds[view].includes(row.kind)) counters[view] += row.n;
  }
  return counters;
}
export function registerCommunications(app: FastifyInstance) {
  const { db } = app;
  app.get("/communications/unread", async (req) => {
    const user = req.user!;
    return unreadCounts(db, user);
  });
  app.post("/communications/read", async (req) => {
    const user = req.user!;
    const items = z
      .array(z.object({ id: idSchema, updatedAt: z.iso.datetime() }))
      .min(1)
      .max(MESSAGES_PER_PAGE)
      .parse(req.body);
    const access = visible(user, user.role === "admin" ? [] : teams(db, user));
    db.transaction((tx) => {
      for (const item of items) {
        const ok = tx
          .select({ id: messages.id })
          .from(messages)
          .where(and(access, eq(messages.id, item.id), eq(messages.updatedAt, item.updatedAt)))
          .get();
        if (ok) markRead(tx, user.id, item.id, item.updatedAt);
      }
    });
    return { ok: true };
  });
  app.get("/communications/pending", { preHandler: requireAdmin }, async () => {
    const tally = { idees: 0, groupes: 0, prive: 0, signalements: 0 };
    for (const row of db
      .select({ kind: messages.kind, n: count() })
      .from(messages)
      .where(ne(messages.status, "done"))
      .groupBy(messages.kind)
      .all()) {
      for (const view of Object.keys(kinds) as MessageView[]) {
        if (kinds[view].includes(row.kind)) tally[view] += row.n;
      }
    }
    return tally;
  });
  app.get("/communications", async (req) => {
    const user = req.user!;
    const q = messagesQuery.parse(req.query);
    const eligible = user.role !== "admin" || q.view === "groupes" ? teams(db, user) : [];
    const where = and(
      inArray(messages.kind, kinds[q.view]),
      q.groupId ? eq(messages.groupId, q.groupId) : undefined,
      q.archived
        ? eq(messages.status, "done")
        : q.openOnly
          ? ne(messages.status, "done")
          : undefined,
      visible(user, eligible),
    );
    const total = db.select({ n: count() }).from(messages).where(where).get()!.n;
    const items = db
      .select({
        id: messages.id,
        kind: messages.kind,
        body: messages.body,
        authorId: messages.authorId,
        unread: unseen(user.id).mapWith(Boolean),
        author: users.displayName,
        createdAt: messages.createdAt,
        updatedAt: messages.updatedAt,
        status: messages.status,
        reply: messages.reply,
        groupName: groups.name,
        date: sessions.date,
        startTime: sessions.startTime,
      })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.authorId))
      .leftJoin(groups, eq(groups.id, messages.groupId))
      .leftJoin(sessions, eq(sessions.id, messages.sessionId))
      .where(where)
      .orderBy(desc(messages.updatedAt), desc(messages.id))
      .limit(MESSAGES_PER_PAGE)
      .offset((q.page - 1) * MESSAGES_PER_PAGE)
      .all();
    return { groups: q.view === "groupes" ? eligible : [], total, items };
  });
  app.post(
    "/communications",
    {
      preHandler: app.rateLimit({
        max: 30,
        timeWindow: "1 minute",
        keyGenerator: (req) => req.user!.id,
      }),
    },
    async (req, reply) => {
      const user = req.user!;
      const input = createMessage.parse(req.body);
      const sessionId = "sessionId" in input ? input.sessionId : undefined;
      const result = db.transaction((tx) => {
        const session = sessionId
          ? tx
              .select({ groupId: sessions.groupId })
              .from(sessions)
              .where(and(eq(sessions.id, sessionId), isNull(sessions.deletedAt)))
              .get()
          : undefined;
        if (sessionId && !session)
          throw new AppError("NOT_FOUND", "Séance introuvable. Vérifie sa synchronisation.");
        if (session) requireTeam(tx, user, session.groupId);
        if (input.kind === "group") {
          if (session && session.groupId !== input.groupId)
            throw new AppError("VALIDATION_ERROR", "La séance appartient à un autre groupe.");
          if (!teams(tx, user).some((g) => g.id === input.groupId))
            throw new AppError("FORBIDDEN", "Tu ne fais pas partie de cette équipe.");
        }
        const id = uuidv7(),
          now = new Date().toISOString();
        tx.insert(messages)
          .values({
            id,
            authorId: user.id,
            kind: input.kind,
            body: input.body,
            groupId: input.kind === "group" ? input.groupId : session?.groupId,
            sessionId,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        markRead(tx, user.id, id, now);
        audit(tx, user.id, "communication.create", "communication", id, { kind: input.kind });
        return { id };
      });
      reply.code(201);
      return result;
    },
  );
  app.patch("/communications/:id", { preHandler: requireAdmin }, async (req) => {
    const user = req.user!;
    const { id } = z.object({ id: idSchema }).parse(req.params);
    const data = messageUpdate.parse(req.body);
    return db.transaction((tx) => {
      const updatedAt = new Date(
        Math.max(Date.now(), Date.parse(data.updatedAt) + 1),
      ).toISOString();
      const changed = tx
        .update(messages)
        .set({ status: data.status, reply: data.reply || null, updatedAt })
        .where(and(eq(messages.id, id), eq(messages.updatedAt, data.updatedAt)))
        .run();
      if (!changed.changes)
        throw new AppError("CONFLICT", "Le message a changé. Recharge-le avant de répondre.");
      markRead(tx, user.id, id, updatedAt);
      audit(tx, user.id, "communication.update", "communication", id, { status: data.status });
      return { id };
    });
  });
}
