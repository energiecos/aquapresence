// Sessions are created on demand from active slots, never pre-generated for the season (SPEC §6).
import {
  addDays,
  isClosed,
  isoWeekday,
  toParisDate,
  toParisTime,
  uuidv7,
} from "@aquapresence/shared";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { Db, DbLike } from "../db/index.js";
import { closures, groups, seasons, sessions, slots, users } from "../db/schema.js";
import { readDirectory } from "./venues.js";

export function parisNow(now = new Date()) {
  const iso = now.toISOString();
  return { date: toParisDate(iso), time: toParisTime(iso) };
}

/** Future planned or temporarily suspended sessions of a season that is not closed. */
export function notStarted() {
  const { date, time } = parisNow();
  return and(
    isNull(sessions.deletedAt),
    or(eq(sessions.status, "planned"), eq(sessions.facilityClosed, true)),
    sql`${sessions.seasonId} IN (SELECT id FROM seasons WHERE status != 'closed')`,
    or(gt(sessions.date, date), and(eq(sessions.date, date), gt(sessions.startTime, time))),
  );
}

export function activeUserIds(db: DbLike) {
  const active = db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.active, true))
    .all();
  return Object.assign(new Set(active.map((u) => u.id)), {
    admins: new Set(active.filter((u) => u.role === "admin").map((u) => u.id)),
  });
}

/** What a slot imposes on its sessions. A deactivated default coach leaves the session free (lock kept: admin must reassign). */
export const slotAssignment = (
  slot: Pick<typeof slots.$inferSelect, "defaultCoachId" | "coachLocked">,
  activeIds: ReturnType<typeof activeUserIds>,
  team: readonly string[] = [],
) => ({
  coachId:
    slot.defaultCoachId &&
    activeIds.has(slot.defaultCoachId) &&
    (team.includes(slot.defaultCoachId) || activeIds.admins.has(slot.defaultCoachId))
      ? slot.defaultCoachId
      : slot.coachLocked
        ? null
        : (team.find((id) => activeIds.has(id)) ?? null),
  locked: slot.coachLocked,
});

/**
 * Creates the missing sessions of [from, to] (inclusive "YYYY-MM-DD") from active slots of
 * non-archived groups, inside the active season. Idempotent on (slot_id, date): an existing,
 * cancelled or soft-deleted session is never recreated. Returns the number created.
 */
export function ensureSessionsForRange(
  db: Db,
  from: string,
  to: string,
  createdBy: string,
): number {
  const activeSeasons = db.select().from(seasons).where(eq(seasons.status, "active")).all();
  const activeSlots = db
    .select({ slot: slots, team: groups.coachIds })
    .from(slots)
    .innerJoin(groups, eq(groups.id, slots.groupId))
    .where(and(eq(slots.active, true), eq(groups.archived, false)))
    .all()
    .map((r) => ({ ...r.slot, team: r.team }));
  const venues = readDirectory(db).venues;
  const periods = db.select().from(closures).all();
  const activeIds = activeUserIds(db);
  const now = new Date().toISOString();
  let created = 0;
  db.transaction((tx) => {
    for (let date = from; date <= to; date = addDays(date, 1)) {
      const season = activeSeasons.find((s) => s.startDate <= date && date <= s.endDate);
      if (!season) continue;
      for (const slot of activeSlots.filter((s) => s.weekday === isoWeekday(date))) {
        if (isClosed(periods, { ...slot, date }, venues)) continue;
        const { coachId, locked } = slotAssignment(slot, activeIds, slot.team);
        created += tx
          .insert(sessions)
          .values({
            id: uuidv7(),
            groupId: slot.groupId,
            seasonId: season.id,
            slotId: slot.id,
            date,
            startTime: slot.startTime,
            endTime: slot.endTime,
            location: slot.location,
            coachId,
            coachLocked: locked,
            coachAssignedAt: coachId ? now : null,
            createdBy,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing({ target: [sessions.slotId, sessions.date] })
          .run().changes;
      }
    }
  });
  return created;
}
