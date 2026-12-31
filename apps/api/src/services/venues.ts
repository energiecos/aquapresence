import {
  venueList,
  venueChain,
  venueOverflow,
  fitsOpening,
  isClosed,
  isoWeekday,
  type VenueBlock,
} from "@aquapresence/shared";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { DbLike } from "../db/index.js";
import {
  venueDirectory,
  swimmers,
  enrollments,
  onDay,
  sessions,
  slots,
  closures,
  groups,
} from "../db/schema.js";
import { AppError } from "../errors.js";

export function readDirectory(db: DbLike) {
  const row = db.select().from(venueDirectory).get();
  return {
    revision: row?.revision ?? null,
    venues: row ? venueList.parse(JSON.parse(row.payload)) : [],
  };
}

export function assertWeeklyOpening(
  db: DbLike,
  slot: { weekday: number; startTime: string; endTime: string; location?: string | null },
) {
  if (!fitsOpening(venueChain(readDirectory(db).venues, slot.location), slot))
    throw new AppError(
      "CONFLICT",
      "Ce créneau est en dehors des heures d’ouverture du lieu ou de son établissement.",
    );
}
export function assertVenueSize(
  db: DbLike,
  event: VenueBlock & { date: string; slotId?: string | null },
  exclude?: string,
) {
  const venues = readDirectory(db).venues;
  if (!venueChain(venues, event.location).some((v) => v.capacity !== null)) return;
  const all = db.select().from(sessions).where(eq(sessions.date, event.date)).all();
  const occupied = new Set(all.map((s) => s.slotId));
  const busy: VenueBlock[] = all.filter(
    (s) => s.id !== exclude && !s.deletedAt && s.status !== "cancelled",
  );
  const periods = db.select().from(closures).all();
  for (const { slot } of db
    .select({ slot: slots })
    .from(slots)
    .innerJoin(groups, eq(groups.id, slots.groupId))
    .where(
      and(
        eq(slots.active, true),
        eq(groups.archived, false),
        eq(slots.weekday, isoWeekday(event.date)),
      ),
    )
    .all()) {
    if (
      slot.id !== event.slotId &&
      !occupied.has(slot.id) &&
      !isClosed(periods, { ...slot, date: event.date }, venues)
    )
      busy.push(slot);
  }
  const members = db
    .select({ id: swimmers.groupId, count: sql<number>`count(*)` })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(
      and(
        isNull(swimmers.deletedAt),
        ne(swimmers.archived, true),
        sql`(${enrollments.swimmerId} IS NULL OR (${event.date} BETWEEN ${enrollments.startDate} AND ${enrollments.endDate} AND ${onDay(event.date)}))`,
      ),
    )
    .groupBy(swimmers.groupId)
    .all();
  const overflow = venueOverflow(venues, event, busy, new Map(members.map((g) => [g.id, g.count])));
  if (overflow)
    throw new AppError("CONFLICT", "Capacité simultanée dépassée pour " + overflow + ".");
}
