import { z } from "zod";
import { createSwimmerInput, idSchema, seasonSchema } from "./schemas.js";

const opinion = z.enum(["stay", "move", "leave", "wait"]);
const advice = opinion.or(z.literal("none"));
const officeChoice = z.object({
  id: idSchema,
  groupId: idSchema,
  decision: z.enum(["stay", "move", "leave", "renew", "wait"]),
  advice,
  newcomer: createSwimmerInput
    .pick({ firstName: true, lastName: true, birthYear: true })
    .nullable(),
});
const choice = officeChoice.extend({
  coachAdvice: z
    .array(
      z.object({
        coachId: idSchema,
        name: z.string(),
        groupId: idSchema,
        advice: opinion,
      }),
    )
    .optional(),
});
export const coachIntake = z
  .object({
    revision: idSchema,
    target: z.string(),
    members: z.array(
      z.object({
        id: idSchema,
        firstName: z.string(),
        lastName: z.string(),
        groupId: idSchema,
        group: z.string(),
        advice,
      }),
    ),
  })
  .nullable();
export const coachIntakeCommand = z.strictObject({
  revision: idSchema,
  updates: z
    .array(z.strictObject({ id: idSchema, advice }))
    .min(1)
    .max(2000),
});
export type CoachIntakeBoard = NonNullable<z.infer<typeof coachIntake>>;
export const intakeChoices = z.array(choice).max(2000);
const version = z.object({
  state: z.enum(["new", "draft", "approved"]),
  sourceId: idSchema,
  revision: idSchema.nullable(),
  digest: z.string().length(64),
});
export const intakeCommand = z.discriminatedUnion("action", [
  version.extend({ action: z.literal("save"), choices: z.array(officeChoice).max(2000) }),
  version.extend({ action: z.literal("approve"), confirmed: z.literal(true) }),
  version.extend({ action: z.literal("discard") }),
]);
export const intakeBoard = z.object({
  source: seasonSchema,
  target: seasonSchema,
  revision: idSchema.nullable(),
  digest: z.string(),
  stale: z.boolean(),
  state: z.enum(["new", "draft", "approved", "applied"]),
  groups: z.array(
    z.object({ id: idSchema, name: z.string(), maximum: z.int().nullable(), reserved: z.int() }),
  ),
  members: z.array(
    z.object({
      id: idSchema,
      groupId: idSchema,
      firstName: z.string(),
      lastName: z.string(),
      birthYear: z.int().nullable(),
      legacy: z.boolean(),
      ending: z.boolean(),
      attendance: z.number().nullable(),
      scheduled: z.array(idSchema),
    }),
  ),
  choices: intakeChoices,
});
export type IntakeBoard = z.infer<typeof intakeBoard>;
export type IntakeChoice = z.infer<typeof choice>;

export function intakeCounts(b: IntakeBoard, choices: IntakeChoice[]) {
  const counts = new Map(
    b.groups.map((g) => [g.id, { ...g, current: 0, planned: g.reserved, waiting: 0 }]),
  );
  for (const m of b.members) if (!m.ending) counts.get(m.groupId)!.current++;
  for (const c of choices) {
    const g = counts.get(c.groupId);
    if (!g || c.decision === "leave") continue;
    if (c.decision === "wait") g.waiting++;
    else g.planned++;
  }
  return [...counts.values()];
}

// A suggestion never edits a decision. A full destination is an invitation to review the queue.
export function suggestIntake(
  member: IntakeBoard["members"][number],
  choice: IntakeChoice,
  criteria: { year: number; age: number; rate: number; destination: string },
  counts: ReturnType<typeof intakeCounts>,
) {
  const eligible =
    member.birthYear !== null &&
    criteria.year - member.birthYear >= criteria.age &&
    member.attendance !== null &&
    member.attendance >= criteria.rate;
  let decision: IntakeChoice["decision"] =
    choice.advice === "none"
      ? member.ending
        ? "leave"
        : eligible && criteria.destination !== member.groupId
          ? "move"
          : "stay"
      : choice.advice;
  const groupId =
    decision === "move"
      ? criteria.destination
      : decision === "wait"
        ? choice.groupId
        : member.groupId;
  if (decision === "move" && groupId === member.groupId) return null;
  if (decision !== "leave") {
    if (member.scheduled.includes(groupId)) return null;
    const g = counts.find((x) => x.id === groupId);
    if (!g) return null;
    const own = choice.groupId === groupId && !["leave", "wait"].includes(choice.decision) ? 1 : 0;
    if (g.maximum !== null && g.planned - own >= g.maximum) decision = "wait";
  }
  return { ...choice, decision, groupId };
}
