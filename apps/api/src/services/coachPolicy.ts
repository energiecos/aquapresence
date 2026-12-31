import {
  uuidv7,
  supervisionIssue,
  supervisionSchema,
  venueOverflow,
  isClosed,
  isoWeekday,
  type SupervisionBoard,
  type Coached,
  type Supervision,
} from "@aquapresence/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db, DbLike } from "../db/index.js";
import {
  supervisionPolicy,
  sessions,
  slots,
  groups,
  users,
  swimmers,
  enrollments,
  onDay,
  closures,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import { readDirectory } from "./venues.js";
import { slotAssignment, activeUserIds, parisNow, notStarted } from "./sessionFactory.js";

export function supervision(db: DbLike) {
  const row = db.select().from(supervisionPolicy).get();
  return {
    revision: row?.revision ?? null,
    policy: row ? supervisionSchema.nullable().parse(JSON.parse(row.payload)) : null,
  };
}
function sizesAt(db: DbLike, day: string) {
  const rows = db
    .select({ id: swimmers.groupId, count: sql<number>`count(*)` })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(
      and(
        isNull(swimmers.deletedAt),
        eq(swimmers.archived, false),
        sql`(${enrollments.swimmerId} IS NULL OR (${day} BETWEEN ${enrollments.startDate} AND ${enrollments.endDate} AND ${onDay(day)}))`,
      ),
    )
    .groupBy(swimmers.groupId)
    .all();
  return new Map(rows.map((r) => [r.id, r.count]));
}
function weekly(db: DbLike) {
  const active = activeUserIds(db);
  return db
    .select({ slot: slots, team: groups.coachIds })
    .from(slots)
    .innerJoin(groups, eq(slots.groupId, groups.id))
    .where(and(eq(slots.active, true), eq(groups.archived, false)))
    .all()
    .map(({ slot, team }) => ({ ...slot, ...slotAssignment(slot, active, team) }));
}
type Dated = Coached & { date: string; id: string; slotId?: string | null };
export function daySchedule(db: DbLike, day: string) {
  const entries = db.select().from(sessions).where(eq(sessions.date, day)).all();
  const taken = new Set(entries.map((s) => s.slotId));
  const periods = db.select().from(closures).all(),
    venues = readDirectory(db).venues;
  return {
    venues,
    sizes: sizesAt(db, day),
    events: [
      ...entries.filter((s) => !s.deletedAt && s.status !== "cancelled"),
      ...weekly(db)
        .filter(
          (s) =>
            !taken.has(s.id) &&
            s.weekday === isoWeekday(day) &&
            !isClosed(periods, { ...s, date: day }, venues),
        )
        .map((s) => ({ ...s, slotId: s.id, date: day })),
    ],
  };
}
export function coachIssue(db: DbLike, event: Dated, policy: Supervision) {
  const { venues, sizes, events } = daySchedule(db, event.date);
  return supervisionIssue(
    policy,
    venues,
    event,
    events.filter((b) => b.id !== event.id && (!event.slotId || b.slotId !== event.slotId)),
    sizes,
  );
}
export function assertCoachSchedule(db: DbLike, event: Dated) {
  if (!event.coachId) return;
  const { policy } = supervision(db);
  if (!policy) return;
  const reason = coachIssue(db, event, policy);
  if (reason) throw new AppError("CONFLICT", reason);
}
function weeklyIssues(
  db: DbLike,
  policy: Supervision | null,
  filter?: (s: typeof slots.$inferSelect) => boolean,
) {
  const venues = readDirectory(db).venues;
  if (!policy && !venues.some((v) => v.capacity !== null)) return [];
  const list = weekly(db);
  const sizes = sizesAt(db, parisNow().date);
  const names = new Map(
    db
      .select()
      .from(groups)
      .all()
      .map((g) => [g.id, g.name]),
  );
  const days = ["", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  const issues: string[] = [];
  for (const slot of list) {
    if (filter && !filter(slot)) continue;
    const busy = list.filter((s) => s.weekday === slot.weekday && s.id !== slot.id);
    const overflow = venueOverflow(venues, slot, busy, sizes);
    const reason = overflow
      ? "Capacité dépassée pour " + overflow
      : policy
        ? supervisionIssue(policy, venues, slot, busy, sizes)
        : null;
    if (reason)
      issues.push(
        [days[slot.weekday], slot.startTime, names.get(slot.groupId), reason].join(" · "),
      );
  }
  return issues;
}
export function assertWeeklySchedule(
  db: DbLike,
  filter: (s: typeof slots.$inferSelect) => boolean,
) {
  const reason = weeklyIssues(db, supervision(db).policy, filter)[0];
  if (reason) throw new AppError("CONFLICT", reason);
}
function board(db: DbLike): SupervisionBoard {
  const data = supervision(db);
  const teams = db
    .select({ id: groups.id, name: groups.name })
    .from(groups)
    .where(eq(groups.archived, false))
    .orderBy(groups.priority, groups.name)
    .all();
  const coaches = db
    .select({ id: users.id, name: users.displayName })
    .from(users)
    .where(eq(users.active, true))
    .orderBy(users.displayName)
    .all();
  const locations = readDirectory(db)
    .venues.filter((v) => v.kind === "pool" || v.kind === "room")
    .map(({ id, name }) => ({ id, name }));
  const issues = weeklyIssues(db, data.policy);
  if (data.policy || readDirectory(db).venues.some((v) => v.capacity !== null)) {
    const planned = db
      .select()
      .from(sessions)
      .where(and(notStarted(), eq(sessions.status, "planned")))
      .orderBy(sessions.date)
      .all();
    const names = new Map(teams.map((t) => [t.id, t.name]));
    let schedule: ReturnType<typeof daySchedule> | undefined,
      date = "";
    for (const event of planned) {
      if (!schedule || event.date !== date) {
        date = event.date;
        schedule = daySchedule(db, date);
      }
      const busy = schedule.events.filter((s) => s.id !== event.id);
      const overflow = venueOverflow(schedule.venues, event, busy, schedule.sizes);
      const reason = overflow
        ? "Capacité dépassée pour " + overflow
        : data.policy
          ? supervisionIssue(data.policy, schedule.venues, event, busy, schedule.sizes)
          : null;
      if (reason)
        issues.push([date, event.startTime, names.get(event.groupId), reason].join(" · "));
      if (issues.length >= 200) {
        issues.push("Affichage limité aux premiers conflits.");
        break;
      }
    }
  }
  return { ...data, locations, teams, coaches, issues };
}
export function registerCoachPolicy(app: FastifyInstance, db: Db) {
  app.get("/coach-policy", async () => board(db));
  app.post("/coach-policy", async (req) => {
    const { revision, policy } = z
      .object({
        revision: z.uuid().nullable(),
        policy: supervisionSchema.nullable(),
        confirmed: z.literal(true),
      })
      .parse(req.body);
    return db.transaction(
      (tx) => {
        if (revision !== supervision(tx).revision)
          throw new AppError(
            "CONFLICT",
            "Une autre personne a changé ces règles. Recharge les données.",
          );
        if (policy) {
          const teams = new Set(
            tx
              .select()
              .from(groups)
              .where(eq(groups.archived, false))
              .all()
              .map((g) => g.id),
          );
          const coaches = activeUserIds(tx);
          const locations = readDirectory(tx).venues.filter(
            (v) => v.kind === "pool" || v.kind === "room",
          );
          if (
            policy.allowed.some(
              (a) =>
                !locations.some((v) => v.id === a.location) || a.teams.some((id) => !teams.has(id)),
            ) ||
            policy.exceptions.some((r) => !coaches.has(r.coach))
          )
            throw new AppError("CONFLICT", "Vérifie les groupes, les lieux et les comptes actifs.");
        }
        const row = { id: 1, revision: uuidv7(), payload: JSON.stringify(policy) };
        tx.insert(supervisionPolicy)
          .values(row)
          .onConflictDoUpdate({ target: supervisionPolicy.id, set: row })
          .run();
        audit(tx, req.user!.id, "coachPolicy.update", "policy", row.revision, {
          enabled: !!policy,
        });
        return board(tx);
      },
      { behavior: "immediate" },
    );
  });
}
