import { z } from "zod";
import { type Venue, venueChain, venueKey, type VenueBlock } from "./venues.js";

const limits = z.object({ groups: z.int().min(1).max(50), swimmers: z.int().min(1).max(2000) });
const allow = z.object({
  location: z.uuid(),
  teams: z
    .array(z.uuid())
    .min(2)
    .max(100)
    .refine((a) => a.length === new Set(a).size),
});
export const supervisionSchema = limits.extend({
  gap: z.int().min(0).max(180),
  exceptions: z
    .array(limits.extend({ coach: z.uuid() }))
    .max(150)
    .refine((a) => new Set(a.map((e) => e.coach)).size === a.length),
  allowed: z.array(allow).max(250),
});
export type Supervision = z.infer<typeof supervisionSchema>;
const named = z.object({ id: z.uuid(), name: z.string() });
export const supervisionBoard = z.object({
  revision: z.uuid().nullable(),
  policy: supervisionSchema.nullable(),
  locations: z.array(named),
  teams: z.array(named),
  coaches: z.array(named),
  issues: z.array(z.string()),
});
export type SupervisionBoard = z.infer<typeof supervisionBoard>;
export type Coached = VenueBlock & { coachId: string | null };

const mins = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
function area(venues: Venue[], location?: string | null) {
  const chain = venueChain(venues, location);
  return chain.find((v) => v.kind === "pool" || v.kind === "room")?.id;
}
function site(venues: Venue[], location?: string | null) {
  return venueChain(venues, location).at(-1)?.id ?? venueKey(location);
}
// Check each actual simultaneous set, not just the union of all classes touching the candidate.
export function supervisionIssue(
  policy: Supervision,
  venues: Venue[],
  event: Coached,
  busy: Coached[],
  sizes: Map<string, number>,
) {
  if (!event.coachId) return null;
  const limits = policy.exceptions.find((r) => r.coach === event.coachId) ?? policy;
  const areaId = area(venues, event.location);
  const ownSite = site(venues, event.location);
  const overlaps: Coached[] = [];
  for (const b of busy) {
    const gap = Math.max(
      mins(b.startTime) - mins(event.endTime),
      mins(event.startTime) - mins(b.endTime),
    );
    if (gap < 0 && b.groupId === event.groupId)
      return "Le groupe a déjà un entraînement à cette heure.";
    if (b.coachId !== event.coachId) continue;
    if (gap >= 0) {
      if (gap < policy.gap && (!ownSite || ownSite !== site(venues, b.location)))
        return "Le temps entre les deux sites est insuffisant.";
      continue;
    }
    if (!areaId || area(venues, b.location) !== areaId)
      return "Le coach doit rester dans un seul bassin ou une seule salle.";
    overlaps.push(b);
  }
  for (const time of new Set([
    event.startTime,
    ...overlaps.map((o) => o.startTime).filter((t) => t > event.startTime),
  ])) {
    const teams = [
      event.groupId,
      ...overlaps.filter((o) => o.startTime <= time && time < o.endTime).map((o) => o.groupId),
    ];
    if (teams.length > limits.groups)
      return "Le nombre de groupes simultanés du coach est dépassé.";
    if (teams.reduce((total, id) => total + (sizes.get(id) ?? 1), 0) > limits.swimmers)
      return "Le nombre de nageurs du coach est dépassé.";
    if (
      teams.length > 1 &&
      !policy.allowed.some((a) => a.location === areaId && teams.every((t) => a.teams.includes(t)))
    )
      return "Ces groupes ne sont pas autorisés ensemble dans ce lieu.";
  }
  return null;
}
