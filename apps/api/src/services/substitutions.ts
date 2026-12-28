import { createHash } from "node:crypto";
import { supervision, coachIssue } from "./coachPolicy.js";
import {
  addDays,
  uuidv7,
  dateSchema,
  timeSchema,
  idSchema,
  toParisDate,
} from "@aquapresence/shared";
import { and, eq, gte, lte, ne, isNull, lt, gt, inArray, notExists, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { DbLike } from "../db/index.js";
import {
  coachAbsences as breaks,
  substitutions as swaps,
  groups,
  sessions,
  users,
  attendance,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import { applyAssignment, assertEligibleCoach } from "./assignment.js";
import { notStarted, ensureSessionsForRange } from "./sessionFactory.js";
import type { AuthUser } from "./auth.js";
import { scopedGroups } from "./access.js";
const conflict = () =>
  new AppError("CONFLICT", "Cette demande n’est plus disponible. Actualise les remplacements.");
const input = z
  .object({
    startDate: dateSchema,
    endDate: dateSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    approval: z.boolean(),
  })
  .refine(
    (a) =>
      a.startDate <= a.endDate &&
      a.startTime < a.endTime &&
      a.endDate <= addDays(a.startDate, 90) &&
      a.startDate >= toParisDate(new Date().toISOString()) &&
      // ACL2-4: no session materialized years ahead with today's default coach.
      a.startDate <= addDays(toParisDate(new Date().toISOString()), 365),
    "Choisis une période future de 91 jours maximum, dans l’année, et une plage valide.",
  );
const overlaps = (id: string, s: typeof sessions.$inferSelect) =>
  and(
    eq(sessions.date, s.date),
    eq(sessions.coachId, id),
    ne(sessions.id, s.id),
    isNull(sessions.deletedAt),
    ne(sessions.status, "cancelled"),
    lt(sessions.startTime, s.endTime),
    gt(sessions.endTime, s.startTime),
  );
function busy(db: DbLike, id: string, s: typeof sessions.$inferSelect) {
  const { policy } = supervision(db);
  return (
    (policy
      ? !!coachIssue(db, { ...s, coachId: id }, policy)
      : !!db.select({ id: sessions.id }).from(sessions).where(overlaps(id, s)).get()) ||
    !!db
      .select({ id: breaks.id })
      .from(breaks)
      .where(
        and(
          eq(breaks.userId, id),
          eq(breaks.cancelled, false),
          lte(breaks.startDate, s.date),
          gte(breaks.endDate, s.date),
          lt(breaks.startTime, s.endTime),
          gt(breaks.endTime, s.startTime),
        ),
      )
      .get()
  );
}
const withinAbsence = () =>
  and(
    gte(sessions.date, breaks.startDate),
    lte(sessions.date, breaks.endDate),
    lt(sessions.startTime, breaks.endTime),
    gt(sessions.endTime, breaks.startTime),
  );

function missingSessions(db: DbLike, user: AuthUser, absence: typeof breaks.$inferSelect) {
  const allowed = scopedGroups(db, user);
  // Two disjoint absences can both intersect a single long session.
  const covered = db
    .select({ id: swaps.id })
    .from(swaps)
    .innerJoin(breaks, eq(breaks.id, swaps.absenceId))
    .where(
      and(
        eq(swaps.sessionId, sessions.id),
        eq(breaks.userId, user.id),
        or(
          eq(breaks.id, absence.id),
          and(
            eq(breaks.cancelled, false),
            inArray(swaps.state, ["open", "pending"]),
            withinAbsence(),
          ),
        ),
      ),
    );
  return db
    .select({
      id: sessions.id,
      groupId: groups.id,
      group: groups.name,
      date: sessions.date,
      start: sessions.startTime,
      end: sessions.endTime,
      locked: sessions.coachLocked,
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(
      and(
        notStarted(),
        eq(sessions.status, "planned"),
        eq(sessions.facilityClosed, false),
        eq(groups.archived, false),
        eq(sessions.coachId, user.id),
        allowed ? inArray(sessions.groupId, allowed) : undefined,
        gte(sessions.date, absence.startDate),
        lte(sessions.date, absence.endDate),
        lt(sessions.startTime, absence.endTime),
        gt(sessions.endTime, absence.startTime),
        notExists(covered),
        notExists(
          db
            .select({ id: attendance.sessionId })
            .from(attendance)
            .where(eq(attendance.sessionId, sessions.id)),
        ),
      ),
    )
    .orderBy(sessions.date, sessions.startTime, sessions.id)
    .all()
    .map((s) => ({ ...s, approval: s.locked || absence.approval }));
}

function createRequests(
  tx: DbLike,
  user: AuthUser,
  id: string,
  targets: { id: string }[],
  action: "create" | "refresh",
) {
  for (const target of targets)
    tx.insert(swaps).values({ id: uuidv7(), absenceId: id, sessionId: target.id }).run();
  audit(tx, user.id, "replacement." + action, "absence", id, { count: targets.length });
  return { count: targets.length };
}

export function replacementBoard(db: DbLike, user: AuthUser) {
  const allowed = scopedGroups(db, user);
  const rows = db
    .select({
      request: swaps,
      absence: breaks,
      session: sessions,
      group: groups.name,
      team: groups.coachIds,
    })
    .from(swaps)
    .innerJoin(breaks, eq(breaks.id, swaps.absenceId))
    .innerJoin(sessions, eq(sessions.id, swaps.sessionId))
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(
      and(
        allowed ? inArray(groups.id, allowed) : undefined,
        notStarted(),
        eq(sessions.status, "planned"),
        eq(sessions.facilityClosed, false),
        eq(groups.archived, false),
        eq(breaks.cancelled, false),
        ne(swaps.state, "cancelled"),
        or(eq(swaps.state, "accepted"), withinAbsence()),
      ),
    )
    .orderBy(sessions.date, sessions.startTime)
    .all();
  const names = new Map(
    db
      .select({ name: users.displayName, id: users.id })
      .from(users)
      .all()
      .map((u) => [u.id, u.name]),
  );
  const requests = rows.flatMap(({ request: r, absence: a, session: s, group, team }) => {
    const mine = a.userId === user.id,
      admin = user.role === "admin",
      candidate = r.candidateId === user.id;
    if (s.coachId !== (r.state === "accepted" ? r.candidateId : a.userId)) return [];
    const offer =
      r.state === "open" &&
      !mine &&
      team.includes(user.id) &&
      !r.declined.includes(user.id) &&
      !busy(db, user.id, s);
    if (!mine && !admin && !candidate && !offer) return [];
    return [
      {
        id: r.id,
        owner: names.get(a.userId),
        mine,
        offer,
        state: r.state,
        group,
        date: s.date,
        start: s.startTime,
        end: s.endTime,
        approval: s.coachLocked || a.approval,
        candidate: r.candidateId ? names.get(r.candidateId) : undefined,
        review: admin && r.state === "pending",
        withdraw: candidate && r.state === "pending",
      },
    ];
  });
  const own = db
    .select()
    .from(breaks)
    .where(
      and(
        eq(breaks.userId, user.id),
        eq(breaks.cancelled, false),
        gte(breaks.endDate, toParisDate(new Date().toISOString())),
      ),
    )
    .all();
  return { requests, own };
}
export function registerSubstitutions(app: FastifyInstance) {
  const db = app.db;
  app.get("/replacements", async (req) => {
    return replacementBoard(db, req.user!);
  });
  app.post(
    "/replacements",
    {
      preHandler: app.rateLimit({
        max: 10,
        timeWindow: "1 minute",
        keyGenerator: (req) => req.user!.id,
      }),
    },
    async (req) => {
      const user = req.user!,
        p = input.parse(req.body),
        id = uuidv7();
      if (
        db
          .select({ id: breaks.id })
          .from(breaks)
          .where(
            and(
              eq(breaks.userId, user.id),
              eq(breaks.cancelled, false),
              lte(breaks.startDate, p.endDate),
              gte(breaks.endDate, p.startDate),
              lt(breaks.startTime, p.endTime),
              gt(breaks.endTime, p.startTime),
            ),
          )
          .get()
      )
        throw new AppError("CONFLICT", "Une indisponibilité existe déjà sur cette plage.");
      ensureSessionsForRange(db, p.startDate, p.endDate, user.id);
      return db.transaction((tx) => {
        const absence = { ...p, id, userId: user.id, cancelled: false };
        tx.insert(breaks).values(absence).run();
        return createRequests(tx, user, id, missingSessions(tx, user, absence), "create");
      });
    },
  );
  app.post(
    "/replacements/refresh",
    {
      preHandler: app.rateLimit({
        max: 20,
        timeWindow: "1 minute",
        keyGenerator: (req) => req.user!.id,
      }),
    },
    async (req) => {
      const user = req.user!;
      const { id, revision } = z
        .object({
          id: idSchema,
          revision: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .optional(),
        })
        .strict()
        .parse(req.body);
      return db.transaction((tx) => {
        const today = toParisDate(new Date().toISOString());
        const absence = tx
          .select()
          .from(breaks)
          .where(
            and(
              eq(breaks.id, id),
              eq(breaks.userId, user.id),
              eq(breaks.cancelled, false),
              gte(breaks.endDate, today),
            ),
          )
          .get();
        if (!absence) throw conflict();
        // Include new recurring slots, as when declaring the absence.
        ensureSessionsForRange(
          db,
          absence.startDate < today ? today : absence.startDate,
          absence.endDate,
          user.id,
        );
        const targets = missingSessions(tx, user, absence);
        const current = createHash("sha256")
          .update(JSON.stringify([id, targets]))
          .digest("hex");
        if (!revision) return { targets, revision: current };
        if (revision !== current || !targets.length)
          throw new AppError("CONFLICT", "Le planning a changé. Vérifie à nouveau les séances.");
        return createRequests(tx, user, id, targets, "refresh");
      });
    },
  );
  app.post("/replacements/action", async (req) => {
    const user = req.user!;
    const { id, action } = z
      .object({
        id: idSchema,
        action: z.enum(["cancel", "accept", "decline", "approve", "reject", "withdraw"]),
      })
      .parse(req.body);
    return db.transaction((tx) => {
      const found = replacementBoard(tx, user);
      if (action === "cancel") {
        if (!found.own.some((a) => a.id === id)) throw conflict();
        tx.update(breaks).set({ cancelled: true }).where(eq(breaks.id, id)).run();
        tx.update(swaps)
          .set({ state: "cancelled" })
          .where(and(eq(swaps.absenceId, id), ne(swaps.state, "accepted")))
          .run();
        audit(tx, user.id, "replacement.cancel", "absence", id);
        return { ok: true };
      }
      const v = found.requests.find((r) => r.id === id);
      if (
        !v ||
        !(action === "withdraw"
          ? v.withdraw
          : action === "approve" || action === "reject"
            ? v.review
            : v.offer)
      )
        throw conflict();
      const r = tx.select().from(swaps).where(eq(swaps.id, id)).get()!;
      const s = tx.select().from(sessions).where(eq(sessions.id, r.sessionId)).get()!;
      if (action === "decline" || action === "reject" || action === "withdraw") {
        tx.update(swaps)
          .set({
            state: "open",
            candidateId: null,
            declined: [...r.declined, r.candidateId ?? user.id],
          })
          .where(eq(swaps.id, id))
          .run();
      } else {
        const candidate = r.candidateId ?? user.id;
        assertEligibleCoach(tx, candidate, s.groupId);
        if (
          busy(tx, candidate, s) ||
          tx.select().from(attendance).where(eq(attendance.sessionId, s.id)).get()
        )
          throw conflict();
        const approved = action === "approve" || !v.approval;
        tx.update(swaps)
          .set({ state: approved ? "accepted" : "pending", candidateId: candidate })
          .where(eq(swaps.id, id))
          .run();
        if (approved)
          applyAssignment(
            tx,
            s,
            { coachId: candidate, locked: s.coachLocked },
            user.id,
            "replacement",
          );
      }
      audit(tx, user.id, "replacement." + action, "request", id, { sessionId: s.id });
      return { ok: true };
    });
  });
}
