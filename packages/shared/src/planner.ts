import { z } from "zod";
import { idSchema, timeSchema, dateSchema } from "./schemas.js";
const windowSchema = z
  .object({ day: z.int().min(1).max(7), start: timeSchema, end: timeSchema })
  .refine((w) => w.start < w.end, "Plage horaire inversée");
const availability = z.array(windowSchema).max(28);
export const hourDeclaration = z.object({
  seasonId: idSchema,
  revision: idSchema.nullable(),
  available: availability.nullable(),
  preferred: availability,
});
export const coachHoursBoard = z.object({
  seasons: z.array(z.object({ id: idSchema, label: z.string() })),
  entries: z.array(hourDeclaration.extend({ coachId: idSchema })),
});
export type CoachHoursBoard = z.infer<typeof coachHoursBoard>;
const fixedSlot = z.object({ day: z.int().min(1).max(7), start: timeSchema, coachId: idSchema });
export type FixedSlot = z.infer<typeof fixedSlot>;
const demand = z
  .object({
    id: idSchema,
    fixed: z.array(fixedSlot).max(7).optional(),
    count: z.int().min(1).max(7),
    duration: z.int().min(15).max(240),
    minAge: z.int().min(0).max(120),
    maxAge: z.int().min(0).max(120),
    size: z.int().min(1).max(500),
    level: z.enum(["Débutant", "Loisir", "Confirmé", "Compétition"]),
    latest: timeSchema,
  })
  .refine((g) => g.minAge <= g.maxAge, "Ages inversés")
  .refine(
    (g) =>
      !g.fixed ||
      (g.fixed.length <= g.count && new Set(g.fixed.map((f) => f.day)).size === g.fixed.length),
    "Une seule contrainte par jour et par groupe.",
  );
export const planInput = z
  .object({
    seasonId: idSchema,
    from: dateSchema,
    to: dateSchema,
    location: z.string().trim().min(1).max(100),
    capacity: z.int().min(1).max(2000),
    open: availability.min(1),
    teams: z.array(demand).min(1).max(60),
    coaches: z
      .array(
        z.object({
          id: idSchema,
          available: availability,
          preferred: availability.optional(),
          pause: z.int().min(0).max(180).optional(),
          dailyMax: z.int().min(15).max(1440).optional(),
        }),
      )
      .max(150),
  })
  .refine(
    (p) =>
      new Set(p.teams.map((t) => t.id)).size === p.teams.length &&
      new Set(p.coaches.map((c) => c.id)).size === p.coaches.length,
    "Doublon",
  );
export type Proposal = z.infer<typeof planInput>;
export type PlannerInfo = {
  venueNames?: string[];
  declarations?: CoachHoursBoard["entries"];
  tomorrow: string;
  seasons: { id: string; label: string; startDate: string; endDate: string; status: string }[];
  groups: {
    id: string;
    name: string;
    team: string[];
    size: number;
    years: (number | null)[];
    existing: number;
  }[];
  coaches: { id: string; displayName: string }[];
};
export type Withdrawal = {
  id: string;
  title: string;
  token: string;
  missing: number;
  items: { id: string; date: string; start: string; group: string; reason: string }[];
};
export type Scenario = {
  id: string;
  name: string;
  revision: number;
  author: string;
  updatedAt: string;
  seasonId: string;
};
export type PublishedPlan = {
  id: string;
  title: string;
  author: string;
  publishedAt: string;
  seasonId: string;
  created: number;
  withdrawnAt: string | null;
  removed: number | null;
};
export type Forecast = {
  fixedMissing: number;
  metrics: {
    requested: number;
    scheduled: number;
    dates: number;
    skipped: number;
    preferred: number;
    preferences: number;
    occupancy: number;
    minutes: number;
    missingMinutes: number;
    cents: number;
  };

  withdrawal?: Withdrawal;
  token: string;
  warnings: string[];
  rows: {
    groupId: string;
    coachId: string;
    day: number;
    start: string;
    end: string;
    dates: string[];
    skipped: number;
  }[];
};
