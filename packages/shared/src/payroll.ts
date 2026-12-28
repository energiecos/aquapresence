import { z } from "zod";
import { dateSchema, idSchema, timeSchema, validReportRange } from "./schemas.js";

export const payrollPeriod = z
  .object({ seasonId: idSchema, from: dateSchema, to: dateSchema })
  .refine(validReportRange);
const rateSchema = z.object({
  id: idSchema,
  coachId: idSchema,
  startDate: dateSchema,
  endDate: dateSchema,
  startTime: timeSchema,
  endTime: timeSchema,
  cents: z.number().int().min(0).max(999999),
});
export const rateInput = rateSchema
  .omit({ id: true })
  .refine((r) => r.startDate <= r.endDate && r.startTime < r.endTime);
export type RateInput = z.infer<typeof rateInput>;
export type CoachRate = z.infer<typeof rateSchema>;
export const isBaseRate = (r: RateInput) => r.startTime === "00:00" && r.endTime === "23:59";

const amount = z.object({
  minutes: z.number().int().nonnegative(),
  cents: z.number().int().nonnegative(),
  missingMinutes: z.number().int().nonnegative(),
});
export type PayrollAmount = z.infer<typeof amount>;

export const payrollResponse = z.object({
  rates: z.array(rateSchema),
  coaches: z.array(
    z.object({
      id: idSchema,
      displayName: z.string(),
      active: z.boolean(),
      done: amount,
      remaining: amount,
    }),
  ),
  unassigned: z.number().int().nonnegative(),
  unfinished: z.number().int().nonnegative(),
});
export type PayrollReport = z.infer<typeof payrollResponse>;
