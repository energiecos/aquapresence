import { z } from "zod";
import { isoWeekday } from "./dates.js";

const name = z.string().trim().min(1).max(100);
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const windowSchema = z
  .object({ day: z.int().min(1).max(7), start: time, end: z.union([time, z.literal("24:00")]) })
  .refine((w) => w.start < w.end);
const venueSchema = z.object({
  id: z.uuid(),
  name,
  kind: z.enum(["site", "pool", "room", "lane"]),
  parent: z.uuid().nullable(),
  capacity: z.int().min(1).max(10000).nullable(),
  aliases: z.array(z.string().trim().min(1).max(120)).max(100),
  open: z.array(windowSchema).max(42),
});
export type Venue = z.infer<typeof venueSchema>;
export const venueKey = (value?: string | null) => (value ?? "").trim().toLocaleLowerCase("fr");
export function directoryIssue(venues: Venue[]) {
  const ids = new Map(venues.map((v) => [v.id, v.kind])),
    names = new Set<string>();
  if (ids.size !== venues.length) return "Deux identifiants de lieux sont identiques.";
  for (const v of venues) {
    if (
      v.kind === "site"
        ? v.parent !== null
        : !v.parent || ids.get(v.parent) !== (v.kind === "lane" ? "pool" : "site")
    )
      return (
        "Vérifie le rattachement de " +
        v.name +
        ". Un bassin ou une salle dépend d’un site et une ligne dépend d’un bassin."
      );
    for (const x of [v.name, ...v.aliases]) {
      const k = venueKey(x);
      if (names.has(k))
        return "Le nom « " + x + " » correspond à plusieurs entrées. Précise le site ou la ligne.";
      names.add(k);
    }
  }
  return null;
}
export const venueList = z
  .array(venueSchema)
  .max(250)
  .refine((v) => !directoryIssue(v));
export const directorySchema = z.object({ revision: z.uuid().nullable(), venues: venueList });
export const directoryBoard = directorySchema.extend({
  labels: z.array(
    z.object({ name: z.string(), slots: z.int(), sessions: z.int(), closures: z.int() }),
  ),
});
export type DirectoryBoard = z.infer<typeof directoryBoard>;
export const venuePreview = z.object({
  token: z.string(),
  affected: z.array(
    z.object({
      id: z.uuid(),
      date: z.string(),
      time: z.string(),
      name: z.string(),
      closed: z.boolean(),
    }),
  ),
  matches: z.array(z.object({ name: z.string(), destination: z.string().nullable() })),
});

export function venueChain(venues: readonly Venue[], location?: string | null) {
  const key = venueKey(location);
  if (!key) return [];
  let entry = venues.find(
    (v) => venueKey(v.name) === key || v.aliases.some((a) => venueKey(a) === key),
  );
  const chain: Venue[] = [];
  while (entry && chain.length < 3) {
    chain.push(entry);
    const parent: string | null = entry.parent;
    entry = parent ? venues.find((v) => v.id === parent) : undefined;
  }
  return chain;
}
export function fitsOpening(
  chain: readonly Venue[],
  s: { date?: string; weekday?: number; startTime: string; endTime: string },
) {
  const day = s.weekday ?? (s.date ? isoWeekday(s.date) : 0);
  return chain.every(
    (v) =>
      !v.open.length ||
      v.open.some((o) => o.day === day && o.start <= s.startTime && o.end >= s.endTime),
  );
}

export type VenueBlock = {
  groupId: string;
  location?: string | null;
  startTime: string;
  endTime: string;
};
// Each ancestor imposes its own simultaneous capacity. Adjacent sessions do not overlap.
export function venueOverflow(
  venues: readonly Venue[],
  event: VenueBlock,
  busy: VenueBlock[],
  sizes: Map<string, number>,
) {
  for (const space of venueChain(venues, event.location)) {
    if (space.capacity === null) continue;
    let count = sizes.get(event.groupId) ?? 1;
    if (count > space.capacity) return space.name;
    const edges: [string, number][] = [];
    for (const b of busy) {
      if (
        b.startTime >= event.endTime ||
        b.endTime <= event.startTime ||
        !venueChain(venues, b.location).some((x) => x.id === space.id)
      )
        continue;
      const size = sizes.get(b.groupId) ?? 1;
      edges.push([b.startTime, size], [b.endTime, -size]);
    }
    for (const [, delta] of edges.sort(([a, x], [b, y]) => (a === b ? x - y : a < b ? -1 : 1))) {
      count += delta;
      if (count > space.capacity) return space.name;
    }
  }
  return null;
}
