// Admin management of groups and their recurring slots.
import {
  toParisDate,
  uuidv7,
  type CreateGroupInput,
  type CreateSlotInput,
  type UpdateGroupInput,
  type UpdateSlotInput,
} from "@aquapresence/shared";
import { and, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import type { Db, DbLike } from "../db/index.js";
import { groups, sessions, slots } from "../db/schema.js";
import { AppError } from "../errors.js";
import { applyAssignment, assertActiveUser, assertEligibleCoach } from "./assignment.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";
import { reconcileClosures } from "./calendar.js";
import { assertCoachSchedule, assertWeeklySchedule } from "./coachPolicy.js";
import { activeUserIds, notStarted, slotAssignment } from "./sessionFactory.js";
import { assertWeeklyOpening } from "./venues.js";

const notFound = (what: string) => new AppError("NOT_FOUND", `${what} introuvable.`);

export const listGroups = (db: Db) =>
  db
    .select({
      ...getTableColumns(groups),
      swimmerCount: sql<number>`(SELECT count(*) FROM swimmers LEFT JOIN enrollments e ON e.swimmer_id=swimmers.id WHERE swimmers.group_id = "groups"."id" AND swimmers.archived = 0 AND (e.swimmer_id IS NULL OR ${toParisDate(new Date().toISOString())} BETWEEN e.start_date AND e.end_date))`,
    })
    .from(groups)
    .orderBy(groups.priority, groups.name)
    .all();

export function getGroup(db: Db, id: string) {
  const group = listGroups(db).find((g) => g.id === id);
  if (!group) throw notFound("Groupe");
  return group;
}

export function createGroup(db: Db, admin: AuthUser, input: CreateGroupInput) {
  for (const id of input.coachIds ?? []) assertActiveUser(db, id);
  return db.transaction((tx) => insertGroup(tx, admin, input));
}
export function insertGroup(tx: DbLike, admin: AuthUser, input: CreateGroupInput) {
  const now = new Date().toISOString();
  const group = tx
    .insert(groups)
    .values({
      id: uuidv7(),
      ...input,
      description: input.description ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
  audit(tx, admin.id, "group.create", "group", group.id, input);
  return group;
}

export function updateGroup(db: Db, admin: AuthUser, id: string, input: UpdateGroupInput) {
  return db.transaction((tx) => {
    const previous = tx.select().from(groups).where(eq(groups.id, id)).get();
    if (!previous) throw notFound("Groupe");
    for (const coach of input.coachIds ?? [])
      if (!previous.coachIds.includes(coach)) assertActiveUser(tx, coach);
    const group = tx
      .update(groups)
      .set({ ...input, updatedAt: new Date().toISOString() })
      .where(eq(groups.id, id))
      .returning()
      .get();
    if (!group) throw notFound("Groupe");
    if (input.coachIds && JSON.stringify(previous.coachIds) !== JSON.stringify(input.coachIds)) {
      assertWeeklySchedule(tx, (s) => s.groupId === id);
      const active = activeUserIds(tx);
      const oldLead = previous.coachIds.find((c) => active.has(c));
      const lead = group.coachIds.find((c) => active.has(c)) ?? null;
      const future = tx
        .select({ session: sessions })
        .from(sessions)
        .innerJoin(slots, eq(slots.id, sessions.slotId))
        .where(
          and(
            eq(sessions.groupId, id),
            notStarted(),
            isNull(slots.defaultCoachId),
            eq(sessions.coachLocked, false),
            sql`NOT EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = ${sessions.id})`,
          ),
        )
        .all();
      for (const { session } of future)
        if (!session.coachId || session.coachId === oldLead)
          applyAssignment(tx, session, { coachId: lead, locked: false }, admin.id, "group.update");
    }
    audit(tx, admin.id, "group.update", "group", id, input);
    return group;
  });
}

export function listSlots(db: Db, groupId: string) {
  if (!db.select({ id: groups.id }).from(groups).where(eq(groups.id, groupId)).get()) {
    throw notFound("Groupe");
  }
  return db
    .select()
    .from(slots)
    .where(eq(slots.groupId, groupId))
    .orderBy(slots.weekday, slots.startTime)
    .all();
}

function validateSlot(s: { startTime: string; endTime: string }) {
  if (s.endTime <= s.startTime) {
    throw new AppError("VALIDATION_ERROR", "L'heure de fin doit suivre l'heure de début.");
  }
}

/** One slot, or the same one on several days: all of them or none. Returns the first. */
export function createSlot(
  db: Db,
  admin: AuthUser,
  groupId: string,
  { alsoOn, ...first }: CreateSlotInput,
) {
  listSlots(db, groupId); // 404 if the group is unknown
  validateSlot(first);
  if (first.defaultCoachId) assertEligibleCoach(db, first.defaultCoachId, groupId);
  const add = (tx: DbLike, input: typeof first) => {
    assertWeeklyOpening(tx, input);
    const slot = tx
      .insert(slots)
      .values({
        id: uuidv7(),
        groupId,
        ...input,
        location: input.location ?? null,
        defaultCoachId: input.defaultCoachId ?? null,
        active: true,
        updatedAt: new Date().toISOString(),
      })
      .returning()
      .get();
    assertWeeklySchedule(tx, (s) => s.id === slot.id);
    audit(tx, admin.id, "slot.create", "slot", slot.id, input);
    return slot;
  };
  return db.transaction((tx) => {
    const slot = add(tx, first);
    for (const weekday of alsoOn) add(tx, { ...first, weekday });
    return slot;
  });
}

/**
 * Sessions already created are untouched unless `applyToFuture`: then future not-yet-started
 * sessions of this slot get the new time/location and, if coach or lock was in the patch, the slot's assignment.
 * shortcut: a weekday change never moves existing sessions (attendance hangs on them); cancel them by hand.
 */
export function updateSlot(db: Db, admin: AuthUser, id: string, input: UpdateSlotInput) {
  const { applyToFuture, ...patch } = input;
  const current = db.select().from(slots).where(eq(slots.id, id)).get();
  if (!current) throw notFound("Créneau");
  validateSlot({ ...current, ...patch });
  const next = { ...current, ...patch };
  if (
    next.active &&
    (patch.weekday !== undefined ||
      patch.startTime !== undefined ||
      patch.endTime !== undefined ||
      patch.location !== undefined ||
      !current.active)
  )
    assertWeeklyOpening(db, next);
  if (next.defaultCoachId && (next.active || patch.defaultCoachId || applyToFuture))
    assertEligibleCoach(db, next.defaultCoachId, current.groupId);

  return db.transaction((tx) => {
    const now = new Date().toISOString();
    const slot = tx
      .update(slots)
      .set({ ...patch, updatedAt: now })
      .where(eq(slots.id, id))
      .returning()
      .get()!;
    if (slot.active) assertWeeklySchedule(tx, (s) => s.id === id);
    audit(tx, admin.id, "slot.update", "slot", id, input);
    let updatedSessions = 0;
    if (applyToFuture) {
      const timing = {
        startTime: patch.startTime,
        endTime: patch.endTime,
        location: patch.location,
      };
      const timingChanged = Object.values(timing).some((v) => v !== undefined);
      const coachChanged = patch.defaultCoachId !== undefined || patch.coachLocked !== undefined;
      const target = slotAssignment(
        slot,
        activeUserIds(tx),
        tx.select().from(groups).where(eq(groups.id, slot.groupId)).get()?.coachIds,
      );
      for (const s of tx
        .select()
        .from(sessions)
        .where(and(eq(sessions.slotId, id), notStarted()))
        .all()) {
        if (timingChanged)
          tx.update(sessions)
            .set({ ...timing, updatedAt: now })
            .where(eq(sessions.id, s.id))
            .run();
        const moved = coachChanged && applyAssignment(tx, s, target, admin.id, "slot.update");
        if (timingChanged && !moved)
          assertCoachSchedule(tx, tx.select().from(sessions).where(eq(sessions.id, s.id)).get()!);
        if (timingChanged || moved) updatedSessions++;
      }
    }
    if (updatedSessions) reconcileClosures(tx, admin.id);
    return { slot, updatedSessions };
  });
}
