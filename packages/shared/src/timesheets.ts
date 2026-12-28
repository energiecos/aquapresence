import { z } from "zod";
import { idSchema, dateSchema, timeSchema } from "./schemas.js";
const period = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
export const sheetKey = z.object({ coachId: idSchema, month: period });
const entry = z
  .object({
    sessionId: idSchema.nullable(),
    date: dateSchema,
    label: z.string().trim().min(1).max(180),
    start: timeSchema,
    end: timeSchema,
    originalStart: timeSchema.nullable(),
    originalEnd: timeSchema.nullable(),
    skip: z.boolean(),
    reason: z.string().trim().max(240),
  })
  .refine((r) => r.start < r.end);
export const sheetData = sheetKey.extend({
  coach: z.string(),
  state: z.enum(["draft", "submitted", "approved", "locked", "paid"]),
  entries: z.array(entry).max(2000),
  minutes: z.int(),
  missingMinutes: z.int(),
  cents: z.int(),
  at: z.string(),
  review: z.string(),
  approvedAt: z.string().nullable(),
  lockedAt: z.string().nullable(),
  paidOn: dateSchema.nullable(),
  reference: z.string(),
  source: z.string(),
  revision: idSchema.nullable(),
});
export const sheetBoard = z.object({
  sheet: sheetData,
  token: z.string(),
  manager: z.boolean(),
  changed: z.boolean(),
  today: dateSchema,
});
export const sheetCommand = sheetKey.extend({
  token: z.string().length(64),
  action: z.enum(["save", "submit", "return", "approve", "lock", "paid"]),
  entries: z.array(entry).max(2000).optional(),
  reason: z.string().trim().max(240).optional(),
  paidOn: dateSchema.optional(),
  reference: z.string().trim().max(100).optional(),
  confirmed: z.literal(true),
});
export type SheetData = z.infer<typeof sheetData>;
export type SheetBoard = z.infer<typeof sheetBoard>;
export type SheetEntry = SheetData["entries"][number];
