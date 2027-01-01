import { assertCoachSchedule } from "./coachPolicy.js";
import { assertVenueSize } from "./venues.js";
import { assertCallComplete } from "./attendance.js";
import {
  availableActions,
  canAssign,
  endedForCoach,
  isoWeekday,
  sessionSchema,
  type CreateSessionInput,
  type UpdateSessionInput,
} from "@aquapresence/shared";
import { and, eq, inArray, gte, isNull, lte, ne, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { groups, onDay, seasons, sessions, slots, trainingFiles, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  scopedGroups,
  visibleGroups,
  requireTeam,
  assertSessionWritable,
  loadSessionForWrite,
} from "./access.js";
import { assertBookable, assertOpen } from "./calendar.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import {
  activeUserIds,
  ensureSessionsForRange,
  parisNow,
  slotAssignment,
} from "./sessionFactory.js";

const count = (cond?: SQL) =>
  sql<number>`(SELECT count(*) FROM attendance WHERE attendance.session_id = ${sessions.id}${cond ? sql` AND ${cond}` : sql``})`;

/** Session + group, coach name, season status and roll-call counters (present = present or retard). */
function selectSessions(db: Db, where?: SQL) {
  return db
    .select({
      session: sessions,
      seasonStatus: seasons.status,
      groupName: groups.name,
      groupColor: groups.color,
      coachName: users.displayName,
      presentCount: count(sql`attendance.status IN ('present', 'retard')`),
      markedCount: count(),
      swimmerCount: sql<number>`(SELECT count(*) FROM swimmers LEFT JOIN enrollments e ON e.swimmer_id=swimmers.id WHERE swimmers.group_id = ${sessions.groupId} AND swimmers.archived = 0 AND (e.swimmer_id IS NULL OR (e.season_id=${sessions.seasonId} AND ${sessions.date} BETWEEN e.start_date AND e.end_date AND ${onDay(sessions.date, sql`e.days`)})))`,
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(seasons, eq(seasons.id, sessions.seasonId))
    .leftJoin(users, eq(users.id, sessions.coachId))
    .where(and(isNull(sessions.deletedAt), where))
    .orderBy(sessions.date, sessions.startTime, groups.priority, groups.name)
    .all()
    .map(({ session, ...extra }) => ({ ...sessionSchema.parse(session), ...extra }));
}

/** Today's sessions (created on demand from slots), cancelled ones left out, sorted for the 3 blocks. */
export function todaySessions(db: Db, user: AuthUser) {
  const { date } = parisNow();
  ensureSessionsForRange(db, date, date, user.id);
  const visible = visibleGroups(db, user);
  const mine = scopedGroups(db, user);
  const items = selectSessions(
    db,
    and(
      visible ? inArray(sessions.groupId, visible) : undefined,
      eq(sessions.date, date),
      ne(sessions.status, "cancelled"),
    ),
  ).map((s) => ({
    ...s,
    availableActions: availableActions({
      user,
      session: { ...s, outsideTeam: !!mine && !mine.includes(s.groupId) },
      now: parisNow(),
    }),
  }));
  return {
    mine: items.filter((s) => s.coachId === user.id),
    available: items.filter((s) => s.coachId === null),
    others: items.filter((s) => s.coachId !== null && s.coachId !== user.id),
  };
}

const assertTimes = (s: { startTime: string; endTime: string }) => {
  if (s.endTime <= s.startTime) {
    throw new AppError("VALIDATION_ERROR", "L'heure de fin doit suivre l'heure de début.");
  }
};

/**
 * Ad-hoc session: the creator becomes responsible. With a slot, the slot's assignment applies
 * instead (as the on-demand factory does) so a lock or default coach cannot be bypassed.
 */
export function createSession(db: Db, user: AuthUser, input: CreateSessionInput) {
  requireTeam(db, user, input.groupId);
  const group = db.select().from(groups).where(eq(groups.id, input.groupId)).get();
  if (!group || group.archived) {
    throw new AppError("NOT_FOUND", "Groupe introuvable.");
  }
  const season = db
    .select()
    .from(seasons)
    .where(and(lte(seasons.startDate, input.date), gte(seasons.endDate, input.date)))
    .get();
  if (!season) throw new AppError("VALIDATION_ERROR", "Aucune saison ne couvre cette date.");
  if (season.status === "closed") throw new AppError("SEASON_CLOSED");

  const slot = input.slotId
    ? db
        .select()
        .from(slots)
        .where(and(eq(slots.id, input.slotId), eq(slots.groupId, input.groupId)))
        .get()
    : undefined;
  if (input.slotId && !slot) throw new AppError("NOT_FOUND", "Créneau introuvable.");
  const nowParis = parisNow();
  if (user.role !== "admin" && input.date < nowParis.date)
    throw new AppError(
      "FORBIDDEN",
      "Seul un administrateur peut créer une séance à une date passée.",
    );
  if (slot) {
    if (!slot.active || slot.weekday !== isoWeekday(input.date) || season.status !== "active")
      throw new AppError("VALIDATION_ERROR", "Ce créneau ne correspond pas au jour choisi.");
    if (user.role !== "admin" && input.date === nowParis.date && slot.endTime <= nowParis.time)
      throw new AppError("SESSION_LOCKED");
    input = { ...input, startTime: slot.startTime, endTime: slot.endTime, location: slot.location };
  }
  // SEC-12: a coach cannot create, even without a slot, a session that already ended today.
  if (user.role !== "admin" && input.date === nowParis.date && input.endTime <= nowParis.time)
    throw new AppError("SESSION_LOCKED");
  // ACL2-2: a coach cannot sidestep an existing (possibly locked) session with an overlapping duplicate.
  if (
    user.role !== "admin" &&
    db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.groupId, input.groupId),
          eq(sessions.date, input.date),
          ne(sessions.status, "cancelled"),
          isNull(sessions.deletedAt),
          sql`${sessions.startTime} < ${input.endTime}`,
          sql`${sessions.endTime} > ${input.startTime}`,
        ),
      )
      .get()
  )
    throw new AppError("CONFLICT", "Une séance de ce groupe occupe déjà cet horaire.");
  assertTimes(input);
  if (slot) assertOpen(db, input);
  else assertBookable(db, user, input);
  assertVenueSize(db, input);
  const imposed = slot && slotAssignment(slot, activeUserIds(db), group.coachIds);
  const coachId = imposed && (imposed.coachId || imposed.locked) ? imposed.coachId : user.id;
  assertCoachSchedule(db, { ...input, coachId });
  const now = new Date().toISOString();
  db.transaction((tx) => {
    const n = tx
      .insert(sessions)
      .values({
        ...input,
        slotId: input.slotId ?? null,
        location: input.location ?? null,
        notes: input.notes ?? null,
        seasonId: season.id,
        coachId,
        coachLocked: imposed?.locked ?? false,
        coachAssignedAt: coachId ? now : null,
        coachAssignedBy: coachId ? user.id : null,
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing() // same id, or the slot already has a session that day
      .run().changes;
    if (!n) throw new AppError("CONFLICT");
    audit(tx, user.id, "session.create", "session", input.id, {
      groupId: input.groupId,
      startTime: input.startTime,
      endTime: input.endTime,
      slotId: input.slotId ?? null,
      from: null,
      to: coachId,
    });
  });
  return sessionSchema.parse(loadSessionForWrite(db, input.id));
}

/**
 * Time, place, notes, planned/done: same right as the roll call (its coach, or the admin).
 * From the planning screen (`office`), the admin also edits sessions that nobody has taken yet,
 * but never closes their call. Phone sync never gets this exception.
 */
export function updateSession(
  db: Db,
  user: AuthUser,
  id: string,
  input: UpdateSessionInput,
  office = false,
) {
  const s = loadSessionForWrite(db, id);
  requireTeam(db, user, s.groupId);
  const planning =
    office && user.role === "admin" && !input.status && canAssign({ user, session: s });
  if (!planning) assertSessionWritable(user, s);
  else if (!planning.ok) throw new AppError(planning.code);

  if (input.status === "done" && s.status !== "done") assertCallComplete(db, id, s.groupId);
  if (input.startTime || input.endTime || input.location !== undefined) {
    assertOpen(db, { ...s, ...input });
    assertVenueSize(db, { ...s, ...input }, s.id);
    assertCoachSchedule(db, { ...s, ...input });
  }
  assertTimes({
    startTime: input.startTime ?? s.startTime,
    endTime: input.endTime ?? s.endTime,
  });
  if (
    endedForCoach({ user, session: s, now: parisNow() }) &&
    ((input.startTime && input.startTime !== s.startTime) ||
      (input.endTime && input.endTime !== s.endTime) ||
      (s.status === "done" && input.status === "planned"))
  )
    throw new AppError(
      "SESSION_LOCKED",
      "Seul un administrateur peut modifier les horaires échus ou rouvrir un appel terminé.",
    );
  db.transaction((tx) => {
    // Only documents still in the library, named as it names them.
    const files =
      input.trainingFiles &&
      tx
        .select({ id: trainingFiles.id, name: trainingFiles.name, size: trainingFiles.size })
        .from(trainingFiles)
        .where(
          inArray(
            trainingFiles.id,
            input.trainingFiles.map((f) => f.id),
          ),
        )
        .orderBy(trainingFiles.id)
        .all();
    tx.update(sessions)
      .set({ ...input, trainingFiles: files, updatedAt: new Date().toISOString() })
      .where(eq(sessions.id, id))
      .run();
    const before = { startTime: s.startTime, endTime: s.endTime, status: s.status };
    const after = {
      startTime: input.startTime ?? s.startTime,
      endTime: input.endTime ?? s.endTime,
      status: input.status ?? s.status,
    };
    audit(tx, user.id, "session.update", "session", id, {
      before,
      after,
      notesChanged: input.notes !== undefined && input.notes !== s.notes,
      locationChanged: input.location !== undefined && input.location !== s.location,
      trainingChanged:
        (input.training !== undefined && input.training !== s.training) ||
        (!!files && JSON.stringify(files) !== JSON.stringify(s.trainingFiles ?? [])),
    });
  });
  return sessionSchema.parse(loadSessionForWrite(db, id));
}
