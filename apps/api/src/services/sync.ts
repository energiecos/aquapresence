// Offline sync (SPEC §8). No business rule here: every mutation runs the L4 service that owns it.
import {
  addDays,
  bootstrapSchema,
  mutationSchema,
  toParisDate,
  type ErrorCode,
  type Mutation,
  type PushResult,
  type Rejection,
  type ServerState,
} from "@aquapresence/shared";
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  type AnyColumn,
} from "drizzle-orm";
import type { Db } from "../db/index.js";
import {
  attendance,
  closures,
  enrollments,
  groups,
  processedMutations,
  seasons,
  sessions,
  slots,
  swimmers,
  trials,
  users,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { visibleGroups } from "./access.js";
import { runSessionAction, type CoachAction } from "./assignment.js";
import { clearAttendance, upsertAttendance } from "./attendance.js";
import type { AuthUser } from "./auth.js";
import { readLanes } from "./lanes.js";
import { ensureSessionsForRange, parisNow } from "./sessionFactory.js";
import { createSession, updateSession } from "./sessions.js";
import { createSwimmer, updateSwimmer, visibleSwimmer } from "./swimmers.js";
import { readDirectory } from "./venues.js";
import { settings as watchSettings } from "./watch.js";

type Outcome = Omit<Rejection, "id"> | null; // null = applied

/** Rejections that say "who holds this session": they carry the fresh serverState. */
const ASSIGNMENT_CODES = new Set<ErrorCode>([
  "SESSION_TAKEN",
  "SESSION_LOCKED",
  "SESSION_UNASSIGNED",
  "NOT_SESSION_COACH",
  "ALREADY_SESSION_COACH",
]);
/** A rejection of these takes the session away from the author: later mutations on it cascade. */
const GIVES_SESSION = new Set<Mutation["type"]>([
  "session.create",
  "session.claim",
  "session.takeover",
]);

const sessionIdOf = (m: Mutation) =>
  m.type === "session.create"
    ? m.payload.id
    : "sessionId" in m.payload
      ? m.payload.sessionId
      : null;

function apply(db: Db, user: AuthUser, m: Mutation): void {
  switch (m.type) {
    case "session.create":
      return void createSession(db, user, m.payload);
    case "session.claim":
    case "session.takeover":
    case "session.release":
    case "session.cancel":
      return void runSessionAction(
        db,
        user,
        m.type.slice("session.".length) as CoachAction,
        m.payload.sessionId,
      );
    case "session.update": {
      const { sessionId, ...patch } = m.payload;
      return void updateSession(db, user, sessionId, patch);
    }
    case "attendance.upsert":
      return upsertAttendance(db, user, m.payload, m.clientUpdatedAt);
    case "attendance.clear":
      return clearAttendance(db, user, m.payload, m.clientUpdatedAt);
    case "swimmer.create":
      return void createSwimmer(db, user, m.payload);
    case "swimmer.update": {
      const { swimmerId, ...patch } = m.payload;
      return void updateSwimmer(db, user, swimmerId, patch);
    }
  }
}

function serverState(db: Db, sessionId: string): ServerState | undefined {
  return db
    .select({
      coachId: sessions.coachId,
      coachName: users.displayName,
      locked: sessions.coachLocked,
    })
    .from(sessions)
    .leftJoin(users, eq(users.id, sessions.coachId))
    .where(eq(sessions.id, sessionId))
    .get();
}

/** SEC-16: replay ids only matter while an outbox can still hold them (drafts: 7 days). */
export function purgeProcessedMutations(db: Db, days = 90) {
  const limit = new Date(Date.now() - days * 86_400_000).toISOString();
  return db.delete(processedMutations).where(lt(processedMutations.processedAt, limit)).run()
    .changes;
}

function record(db: Db, id: string, userId: string, outcome: Outcome, sessionId?: string | null) {
  db.insert(processedMutations)
    .values({
      id,
      userId,
      result: outcome ? "rejected" : "applied",
      rejectionJson: outcome ? JSON.stringify({ ...outcome, sessionId }) : null,
      processedAt: new Date().toISOString(),
    })
    .run();
}

/** Runs one new mutation: service + "applied" row in one transaction; on rejection, rollback then "rejected" row. */
function runNew(
  db: Db,
  user: AuthUser,
  id: string,
  m: Mutation | undefined,
  cascade?: Outcome,
): Outcome {
  let outcome: Outcome = cascade ?? null;
  if (!m) outcome = { code: "VALIDATION_ERROR", message: new AppError("VALIDATION_ERROR").message };
  if (m && !outcome) {
    try {
      db.transaction(() => {
        apply(db, user, m);
        record(db, id, user.id, null);
      });
      return null;
    } catch (e) {
      if (!(e instanceof AppError)) throw e; // unexpected: 500, the client retries the batch
      const sid = sessionIdOf(m);
      const state = sid && ASSIGNMENT_CODES.has(e.code) ? serverState(db, sid) : undefined;
      outcome = { code: e.code, message: e.message, ...(state ? { serverState: state } : {}) };
    }
  }
  record(db, id, user.id, outcome, m && sessionIdOf(m));
  return outcome;
}

/**
 * In order, one transaction per mutation, idempotent: a mutation already processed answers its
 * stored result. A rejected create/claim/takeover rejects the rest of the batch on that session.
 */
export function push(db: Db, user: AuthUser, batch: { id: string }[]): PushResult {
  const result: PushResult = { applied: [], rejected: [] };
  const lost = new Map<string, Outcome>(); // sessionId → rejection that took it from the author
  for (const raw of batch) {
    const parsed = mutationSchema.safeParse(raw);
    const m = parsed.success ? parsed.data : undefined;
    const sid = m && sessionIdOf(m);
    const done = db
      .select()
      .from(processedMutations)
      .where(eq(processedMutations.id, raw.id))
      .get();
    let outcome: Outcome;
    if (done && done.userId !== user.id) {
      outcome = { code: "CONFLICT", message: "Identifiant de mutation déjà utilisé." }; // not recorded: not ours
    } else if (done) {
      outcome = null;
      if (done.rejectionJson) {
        const { sessionId, ...stored } = JSON.parse(done.rejectionJson) as NonNullable<Outcome> & {
          sessionId?: string;
        };
        outcome = stored;
        // A replay can change the supplied payload, or arrive after membership
        // was withdrawn. Legacy records without a session binding are redacted.
        if (user.role !== "admin" && stored.serverState) {
          const session =
            sid &&
            sid === sessionId &&
            db
              .select({ groupId: sessions.groupId })
              .from(sessions)
              .where(eq(sessions.id, sid))
              .get();
          const readable = visibleGroups(db, user);
          if (!session || (readable && !readable.includes(session.groupId)))
            outcome = { code: "FORBIDDEN", message: new AppError("FORBIDDEN").message };
        }
      }
    } else {
      outcome = runNew(db, user, raw.id, m, sid ? lost.get(sid) : undefined);
    }
    if (!outcome) result.applied.push(raw.id);
    else {
      result.rejected.push({ id: raw.id, ...outcome });
      if (m && sid && GIVES_SESSION.has(m.type)) lost.set(sid, outcome);
    }
  }
  return result;
}

const SYNC_PAST_DAYS = 30;
const SYNC_FUTURE_DAYS = 7;

/**
 * Everything the client keeps locally. With `since`: only rows changed since then (>=: a duplicate
 * beats a miss in the same millisecond), plus sessions that entered the window since then.
 * Each returned session comes with its whole roll call.
 */
export function bootstrap(db: Db, user: AuthUser, since?: string) {
  const serverTime = new Date().toISOString(); // before reading: a later write is caught next time
  const today = parisNow().date;
  const from = addDays(today, -SYNC_PAST_DAYS);
  const to = addDays(today, SYNC_FUTURE_DAYS);
  ensureSessionsForRange(db, today, to, user.id); // like the planning: never invent the past
  const visible = visibleGroups(db, user);
  let s = since && new Date(since).toISOString();
  // Rights just changed: rows that did not move since then may now be readable.
  if (s && user.updatedAt >= s) s = undefined;
  // A new membership must load unchanged children too. A transfer out must
  // remove the old profile even though its new group is now invisible.
  if (
    s &&
    visible &&
    (db
      .select({ id: groups.id })
      .from(groups)
      .where(and(inArray(groups.id, visible), gte(groups.updatedAt, s)))
      .get() ||
      db
        .select({ id: swimmers.id })
        .from(swimmers)
        .where(and(notInArray(swimmers.groupId, visible), gte(swimmers.updatedAt, s)))
        .get())
  )
    s = undefined;
  const changed = (col: AnyColumn) => (s ? gte(col, s) : undefined);

  const sessionRows = db
    .select()
    .from(sessions)
    .where(
      and(
        visible ? inArray(sessions.groupId, visible) : undefined,
        gte(sessions.date, from),
        lte(sessions.date, to),
        s
          ? or(
              gte(sessions.updatedAt, s),
              gt(sessions.date, addDays(toParisDate(s), SYNC_FUTURE_DAYS)),
            )
          : // Offline, the client creates today's sessions from the slots: it must know the removed ones.
            or(
              isNull(sessions.deletedAt),
              and(gte(sessions.date, today), isNotNull(sessions.slotId)),
            ),
      ),
    )
    .all();
  const ids = sessionRows.map((r) => r.id);
  const roster = visible
    ? new Set(
        db
          .select({ team: groups.coachIds })
          .from(groups)
          .where(inArray(groups.id, visible))
          .all()
          .flatMap((g) => g.team),
      )
    : undefined;
  if (visible && roster) {
    // Include assigned staff for visible sessions/slots even if not currently listed on the team.
    for (const { coach } of db
      .select({ coach: slots.defaultCoachId })
      .from(slots)
      .where(inArray(slots.groupId, visible))
      .all())
      if (coach) roster.add(coach);
    for (const { coach } of db
      .select({ coach: sessions.coachId })
      .from(sessions)
      .where(
        and(
          inArray(sessions.groupId, visible),
          gte(sessions.date, from),
          lte(sessions.date, to),
          isNull(sessions.deletedAt),
        ),
      )
      .all())
      if (coach) roster.add(coach);
  }

  return bootstrapSchema.parse({
    serverTime,
    absences: watchSettings(db).rules,
    full: !s,
    venues: readDirectory(db).venues,
    lanes: readLanes(db).active,
    closures: db.select().from(closures).all(),
    seasons: db.select().from(seasons).all(),
    // Incremental clients need the surviving IDs even after the audit journal is purged.
    groupIds: s
      ? (visible ??
        db
          .select({ id: groups.id })
          .from(groups)
          .all()
          .map((g) => g.id))
      : undefined,
    groups: db
      .select()
      .from(groups)
      .where(and(visible ? inArray(groups.id, visible) : undefined, changed(groups.updatedAt)))
      .all(),
    slots: db
      .select()
      .from(slots)
      .where(and(visible ? inArray(slots.groupId, visible) : undefined, changed(slots.updatedAt)))
      .all(),
    swimmers: db
      .select({
        row: swimmers,
        period: {
          seasonId: enrollments.seasonId,
          startDate: enrollments.startDate,
          endDate: enrollments.endDate,
          days: enrollments.days,
        },
        trial: trials.swimmerId,
      })
      .from(swimmers)
      .leftJoin(enrollments, eq(swimmers.id, enrollments.swimmerId))
      .leftJoin(trials, eq(swimmers.id, trials.swimmerId))
      .where(
        and(visible ? inArray(swimmers.groupId, visible) : undefined, changed(swimmers.updatedAt)),
      )
      .all()
      .map(({ row, period, trial }) => ({
        ...visibleSwimmer(user, row),
        period: period ?? undefined,
        ...(trial && { trial: true }),
      })),
    completeRoster: true,
    coaches: db
      .select({ id: users.id, displayName: users.displayName, active: users.active })
      .from(users)
      .where(roster ? and(eq(users.active, true), inArray(users.id, [...roster])) : undefined)
      .all(),
    sessions: sessionRows,
    attendance: ids.length
      ? db.select().from(attendance).where(inArray(attendance.sessionId, ids)).all()
      : [],
  });
}
