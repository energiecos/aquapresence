import { z } from "zod";

export const backupTargetId = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,31}$/)
  .refine((id) => !["local", "constructor", "prototype"].includes(id));
export const backupPolicy = z
  .strictObject({
    frequency: z.enum(["6h", "12h", "daily", "weekly"]),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    weekday: z.number().int().min(1).max(7),
    keepDays: z.number().int().min(1).max(365),
    targets: z
      .array(backupTargetId)
      .max(8)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .refine((p) => p.frequency !== "weekly" || p.keepDays >= 7);
export type BackupPolicy = z.infer<typeof backupPolicy>;

export const backupTargetStatus = z.object({
  lastSuccess: z.iso.datetime().optional(),
  lastAttempt: z.iso.datetime(),
  error: z.string().optional(),
  folder: z.string().optional(),
  automatic: z.string().optional(),
  encrypted: z.boolean().optional(),
});
export const backupSettings = z.object({
  policy: backupPolicy,
  configurationError: z.boolean(),
  encryption: z.enum(["on", "off", "error"]).optional(),
  destinations: z.array(
    z.object({
      id: z.string(),
      available: z.boolean(),
      overdue: z.boolean().optional(),
      status: backupTargetStatus.optional(),
    }),
  ),
});
export type BackupSettings = z.infer<typeof backupSettings>;

export const backupFolders = z.object({ folders: z.array(z.string()) });
