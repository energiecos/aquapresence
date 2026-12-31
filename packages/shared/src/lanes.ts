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
export const LANE_STEP = 15; // minutes
/** Changes during a session, in minutes after its start: they follow a slot moved to another time. */
export const laneSteps = z
  .array(z.object({ at: z.int().min(LANE_STEP).max(1425).multipleOf(LANE_STEP), lanes: laneList }))
  .max(95)
  .refine((s) => new Set(s.map((x) => x.at)).size === s.length);
export type LaneSteps = z.infer<typeof laneSteps>;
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
  // Only for the slots above. Absent when sent by a page older than 2.36.
  slotSteps: z
    .record(z.uuid(), laneSteps)
    .refine((r) => Object.keys(r).length <= 2000)
    .optional(),
});
export type LaneSettings = z.infer<typeof laneSettings>;
export const lanePlan = laneSettings.extend({
  sessions: z.record(
    z.uuid(),
    z.object({ date: z.iso.date(), lanes: laneList, steps: laneSteps.optional() }),
  ),
});
export type LanePlan = z.infer<typeof lanePlan>;

export const laneUseSchema = z.object({
  pool: z.string(),
  count: z.int(),
  lanes: laneList, // at the start
  steps: laneSteps, // then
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
  const slot = event.slotId ? plan.slots[event.slotId] : undefined;
  const lanes = special?.lanes ?? slot ?? plan.groups[event.groupId] ?? [];
  const steps = special ? special.steps : slot && plan.slotSteps?.[event.slotId!];
  const inPool = (list: readonly number[]) =>
    list.filter((n) => n <= pool.count).sort((a, b) => a - b);
  return {
    pool: pool.name,
    count: pool.count,
    lanes: inPool(lanes),
    steps: (steps ?? [])
      .map((s) => ({ at: s.at, lanes: inPool(s.lanes) }))
      .sort((a, b) => a.at - b.at),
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

type Hours = { startTime: string; endTime: string };
export type LaneBlock = Hours & {
  id: string;
  day: string | number;
  name: string;
  use: LaneUse | null;
  color?: string; // these two only for the preview
  swimmers?: number;
};
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** "18:00" + 30 → "18:30" */
export function laneTime(startTime: string, at: number) {
  const n = minutes(startTime) + at;
  return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
}
/** One block for each period with its own lanes. A change after the end, or to the same lanes, is ignored. */
export function laneParts<T extends Hours & { use: LaneUse | null }>(block: T): T[] {
  if (!block.use) return [block];
  const use = block.use;
  const steps = use.steps
    .filter((s, i) => laneLabel(s.lanes) !== laneLabel((use.steps[i - 1] ?? use).lanes))
    .map((s) => ({ startTime: laneTime(block.startTime, s.at), lanes: s.lanes }))
    .filter((s) => s.startTime < block.endTime);
  return [{ startTime: block.startTime, lanes: use.lanes }, ...steps].map((p, i) => ({
    ...block,
    startTime: p.startTime,
    endTime: steps[i]?.startTime ?? block.endTime,
    use: { ...use, lanes: p.lanes, steps: [] },
  }));
}
/** « Lignes 1 à 3, puis à 18:30 lignes 1 et 2 »; empty when no lane is ever used. */
export function laneText(use: LaneUse | null | undefined, { startTime, endTime }: Hours) {
  const parts = use ? laneParts({ startTime, endTime, use }) : [];
  if (!parts.some((p) => p.use!.lanes.length)) return "";
  return parts
    .map((p, i) => {
      const words = laneLabel(p.use!.lanes) || "Aucune ligne";
      return i ? `puis à ${p.startTime} ${words.toLowerCase()}` : words;
    })
    .join(", ");
}
/** The other blocks of the same pool that meet `own`. */
export const laneNeighbours = <T extends LaneBlock>(blocks: readonly T[], own: LaneBlock) =>
  blocks.filter(
    (b) =>
      b.id !== own.id &&
      b.day === own.day &&
      b.use &&
      b.use.pool === own.use?.pool &&
      b.startTime < own.endTime &&
      b.endTime > own.startTime,
  );
/** Lanes of the same pool taken by others between the start and the end of `own`, with their names. */
export function busyLanes(blocks: readonly LaneBlock[], own: LaneBlock) {
  const busy = new Map<number, string[]>();
  for (const b of laneNeighbours(laneNeighbours(blocks, own).flatMap(laneParts), own))
    for (const n of b.use!.lanes) busy.set(n, [...new Set([...(busy.get(n) ?? []), b.name])]);
  return busy;
}
/**
 * Lanes the others give back during `own` and that stay free until its end: « ligne 2 à 18:30 ».
 * `at` counts from the start of `own`, on the next quarter of an hour.
 */
export function freedLanes(blocks: readonly LaneBlock[], own: LaneBlock) {
  const until = new Map<number, number>();
  for (const b of laneNeighbours(laneNeighbours(blocks, own).flatMap(laneParts), own))
    for (const n of b.use!.lanes) until.set(n, Math.max(until.get(n) ?? 0, minutes(b.endTime)));
  return [...until]
    .map(([lane, end]) => ({
      lane,
      at: Math.ceil((end - minutes(own.startTime)) / LANE_STEP) * LANE_STEP,
    }))
    .filter(
      ({ lane, at }) =>
        laneTime(own.startTime, at) < own.endTime &&
        lane <= own.use!.count &&
        laneParts(own).some(
          (p) => p.endTime > laneTime(own.startTime, at) && !p.use!.lanes.includes(lane),
        ),
    )
    .sort((a, b) => a.at - b.at || a.lane - b.lane);
}
/** The same lanes, plus one from `at` until the end. */
export function addLane(value: { lanes: number[]; steps: LaneSteps }, lane: number, at: number) {
  const steps = [...value.steps].sort((a, b) => a.at - b.at);
  const before = steps.filter((s) => s.at <= at).at(-1)?.lanes ?? value.lanes;
  return {
    lanes: value.lanes,
    steps: [
      ...steps.filter((s) => s.at < at),
      ...[{ at, lanes: before }, ...steps.filter((s) => s.at > at)].map((s) => ({
        at: s.at,
        lanes: [...new Set([...s.lanes, lane])].sort((a, b) => a - b),
      })),
    ],
  };
}
export const sharedLanes = (blocks: readonly LaneBlock[], own: LaneBlock) => {
  const shared = laneParts(own).flatMap((part) => {
    const busy = busyLanes(blocks, part);
    return (part.use?.lanes ?? []).filter((n) => busy.has(n));
  });
  return [...new Set(shared)].sort((a, b) => a - b);
};
