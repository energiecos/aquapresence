import { z } from "zod";
import { SEASON_STATUSES } from "./constants.js";

/** Received or missing, nothing else: no amount, number, date or document (club decision). */
export const FILE_FIELDS = ["licence", "fee", "consent"] as const;
export type FileField = (typeof FILE_FIELDS)[number];

export const fileUpdate = z.object({
  seasonId: z.uuid(),
  field: z.enum(FILE_FIELDS),
  received: z.boolean(),
  ids: z.array(z.uuid()).min(1).max(2000),
});
export const memberFilesSchema = z.object({
  season: z
    .object({
      id: z.uuid(),
      label: z.string(),
      status: z.enum(SEASON_STATUSES),
      /** Last day before the automatic erasure. */
      keptUntil: z.string(),
    })
    .nullable(),
  seasons: z.array(z.object({ id: z.uuid(), label: z.string() })),
  members: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      groupId: z.uuid(),
      emergency: z.boolean(), // someone to call is known
      groups: z.array(z.string()),
      /** A parental authorization is not needed. Unknown births stay on the safe side. */
      adult: z.boolean(),
      licence: z.boolean(),
      fee: z.boolean(),
      consent: z.boolean(),
    }),
  ),
});
export type MemberFiles = z.infer<typeof memberFilesSchema>;
export type MemberFile = MemberFiles["members"][number];
/** What the office still has to ask for. */
export const missingFields = (m: MemberFile) =>
  FILE_FIELDS.filter((f) => !m[f] && !(f === "consent" && m.adult));
