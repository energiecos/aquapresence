import { z } from "zod";
import { idSchema } from "./schemas.js";

/** After four presences or a month, a trial without a decision is late and the reminders say so. */
export const TRIAL_LIMIT = { presences: 4, days: 30 };

/** Swimmers trying a group: added by a coach, kept once the lead coach and the office agree. */
export const trialsSchema = z.object({
  trials: z.array(
    z.object({
      id: idSchema, // the swimmer card in the tried group
      groupId: idSchema,
      group: z.string(),
      firstName: z.string(),
      lastName: z.string(),
      birthYear: z.number().int().nullable(),
      from: z.object({ groupId: idSchema, group: z.string() }).nullable(), // null: new to the club
      createdAt: z.string(),
      proposedBy: z.string().nullable(),
      presences: z.number().int(),
      late: z.boolean(),
      lead: z.string().nullable(), // null: the group has no lead coach, the office decides alone
      leadBy: z.string().nullable(),
      officeBy: z.string().nullable(),
      namesakes: z.array(z.object({ id: idSchema, group: z.string() })),
      can: z.object({ approve: z.boolean(), force: z.boolean(), refuse: z.boolean() }),
    }),
  ),
  groups: z.array(z.object({ id: idSchema, name: z.string() })), // where a swimmer can be tried
});
export type Trial = z.infer<typeof trialsSchema>["trials"][number];

export const trialCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("force"), groupId: idSchema }),
  z.object({ action: z.literal("refuse") }),
  z.object({ action: z.literal("link"), sourceId: idSchema }), // "it is the same person"
]);
export type TrialCommand = z.infer<typeof trialCommand>;
