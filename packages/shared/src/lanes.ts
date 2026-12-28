// Swimming lanes: optional, off until an administrator switches it on.
// The most precise choice wins: this session, then its weekly slot, then its group.
import { z } from "zod";
import { toParisDate } from "./dates.js";
import { venueChain, venueKey, type Venue } from "./venues.js";

export const MAX_LANES = 20;
export const laneList = z
  .array(z.int().min(1).max(MAX_LANES))
  .max(MAX_LANES)
  .refine((a) => new Set(a).size === a.length);
const perItem = z.record(z.uuid(), laneList).refine((r) => Object.keys(r).length <= 2000);
export const laneSettings = z.object({
  enabled: z.boolean(),
  pools: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        count: z.int().min(1).max(MAX_LANES),
      }),
    )
    .max(10)
    .refine((p) => new Set(p.map((x) => venueKey(x.name))).size === p.length),
  groups: perItem,
  slots: perItem, // an empty list means "no lane that day"
});
export type LaneSettings = z.infer<typeof laneSettings>;
export const lanePlan = laneSettings.extend({
  sessions: z.record(z.uuid(), z.object({ date: z.iso.date(), lanes: laneList })),
});
export type LanePlan = z.infer<typeof lanePlan>;

export const laneUseSchema = z.object({
  pool: z.string(),
  count: z.int(),
  lanes: laneList,
  special: z.boolean(), // changed for this session only
});
export type LaneUse = z.infer<typeof laneUseSchema>;

function poolOf(plan: LaneSettings, venues: readonly Venue[], location?: string | null) {
  // A club with one pool rarely writes the place on its slots.
  if (!venueKey(location)) return plan.pools.length === 1 ? plan.pools[0] : undefined;
  const exact = plan.pools.find((p) => venueKey(p.name) === venueKey(location));
  if (exact) return exact;
  // From the closest place up. Not the site itself: its gym has no lanes.
  for (const [i, v] of venueChain(venues, location).entries()) {
    if (i && v.kind === "site") continue;
    const found = plan.pools.find((p) => venueChain(venues, p.name)[0]?.id === v.id);
    if (found) return found;
  }
  return undefined;
}

/**
 * Null when the option is off, the place has no lanes, or the session is over: a past day would show
 * today's choices, not the lanes really used.
 */
export function laneUse(
  plan: LanePlan | null | undefined,
  venues: readonly Venue[],
  event: {
    id?: string;
    slotId?: string | null;
    groupId: string;
    date?: string;
    location?: string | null;
  },
  today = toParisDate(new Date().toISOString()),
): LaneUse | null {
  if (!plan?.enabled || (event.date && event.date < today)) return null;
  const pool = poolOf(plan, venues, event.location);
  if (!pool) return null;
  const special = event.id ? plan.sessions[event.id] : undefined;
  const lanes =
    special?.lanes ??
    (event.slotId ? plan.slots[event.slotId] : undefined) ??
    plan.groups[event.groupId] ??
    [];
  return {
    pool: pool.name,
    count: pool.count,
    lanes: lanes.filter((n) => n <= pool.count).sort((a, b) => a - b),
    special: !!special,
  };
}

/** « Ligne 3 », « Lignes 1 à 3 », « Lignes 1, 2 et 5 »; empty without lanes. */
export function laneLabel(lanes: readonly number[] = []) {
  const n = [...lanes].sort((a, b) => a - b);
  if (!n.length) return "";
  if (n.length === 1) return `Ligne ${n[0]}`;
  if (n.length > 2 && n.at(-1)! - n[0]! === n.length - 1) return `Lignes ${n[0]} à ${n.at(-1)}`;
  return `Lignes ${n.slice(0, -1).join(", ")} et ${n.at(-1)}`;
}

export type LaneBlock = {
  id: string;
  day: string | number;
  startTime: string;
  endTime: string;
  name: string;
  use: LaneUse | null;
};
/** Lanes of the same pool taken by others at the same time, with their names. */
export function busyLanes(blocks: readonly LaneBlock[], own: LaneBlock) {
  const busy = new Map<number, string[]>();
  for (const b of blocks) {
    if (
      b.id === own.id ||
      b.day !== own.day ||
      !b.use ||
      b.use.pool !== own.use?.pool ||
      b.startTime >= own.endTime ||
      b.endTime <= own.startTime
    )
      continue;
    for (const n of b.use.lanes) busy.set(n, [...(busy.get(n) ?? []), b.name]);
  }
  return busy;
}
export const sharedLanes = (blocks: readonly LaneBlock[], own: LaneBlock) => {
  const busy = busyLanes(blocks, own);
  return (own.use?.lanes ?? []).filter((n) => busy.has(n));
};
