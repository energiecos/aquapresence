import { z } from "zod";
import { idSchema, dateSchema, timeSchema, seasonSchema } from "./schemas.js";
const block = z
  .object({
    coachId: idSchema,
    date: dateSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    location: z.string().trim().min(1).max(100),
  })
  .refine((b) => b.startTime < b.endTime);
export const campSchema = z.object({
  groupId: idSchema,
  seasonId: idSchema,
  startDate: dateSchema,
  endDate: dateSchema,
});
export const campInput = z
  .object({
    id: idSchema,
    seasonId: idSchema,
    name: z.string().trim().min(1).max(85),
    maximum: z.int().min(1).max(500),
    participants: z.array(idSchema).min(1).max(500),
    blocks: z.array(block).min(1).max(60),
  })
  .refine(
    (c) =>
      c.participants.length <= c.maximum && new Set(c.participants).size === c.participants.length,
  );
export const campPreview = z.object({
  token: z.string(),
  legacy: z.int(),
  minutes: z.int(),
  missingMinutes: z.int(),
  cents: z.int(),
  days: z.int(),
  startDate: dateSchema,
  endDate: dateSchema,
});
export const campBoard = z.object({
  seasons: z.array(seasonSchema),
  coaches: z.array(z.object({ id: idSchema, name: z.string() })),
  members: z.array(
    z.object({
      id: idSchema,
      name: z.string(),
      group: z.string(),
      groupId: idSchema,
      seasonId: idSchema.nullable(),
      year: z.int().nullable(),
      start: dateSchema.nullable(),
      end: dateSchema.nullable(),
    }),
  ),
  camps: z.array(
    campSchema.extend({
      name: z.string(),
      count: z.int(),
      maximum: z.int().nullable(),
      sessions: z.int(),
    }),
  ),
});
export type CampInput = z.infer<typeof campInput>;
export type CampBoard = z.infer<typeof campBoard>;
