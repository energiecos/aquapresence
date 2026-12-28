import { z } from "zod";
import { idSchema, dateSchema } from "./schemas.js";
const periodKey = z.string().regex(/^(season|20\d\d-(0[1-9]|1[0-2]))$/);
export const summaryKey = z.object({
  seasonId: idSchema,
  period: periodKey,
  compare: idSchema.optional(),
});
export const seasonSummary = z.object({
  at: z.string(),
  scope: z.string(),
  periods: z.array(
    z.object({
      title: z.string(),
      from: dateSchema,
      to: dateSchema,
      values: z.array(z.tuple([z.string(), z.string()])),
    }),
  ),
});
export const reportOptions = z.object({
  today: dateSchema,
  seasons: z.array(
    z.object({
      id: idSchema,
      label: z.string(),
      start: dateSchema,
      end: dateSchema,
      closed: z.boolean(),
      budget: z.int().nullable().optional(),
    }),
  ),
  enabled: z.boolean().optional(),
  jobs: z.array(
    z.object({
      id: z.string(),
      seasonId: idSchema,
      period: periodKey,
      attempt: z.string(),
      generated: z.string().nullable(),
      error: z.string().nullable(),
    }),
  ),
});
export type SeasonSummary = z.infer<typeof seasonSummary>;
export type ReportOptions = z.infer<typeof reportOptions>;
