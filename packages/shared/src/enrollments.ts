import { z } from "zod";
import { enrollmentPeriod, idSchema, isoSchema, type Swimmer } from "./schemas.js";

export type EnrollmentPeriod = z.infer<typeof enrollmentPeriod>;
export const enrollmentWrite = z.object({
  updatedAt: isoSchema,
  period: enrollmentPeriod,
  extra: z
    .object({
      groupId: idSchema,
      period: enrollmentPeriod,
      existing: z
        .object({ id: idSchema, updatedAt: isoSchema, keepPeriod: z.literal(true).optional() })
        .optional(),
    })
    .optional(),
});
export type EnrollmentWrite = z.infer<typeof enrollmentWrite>;

export function registeredOn(s: Pick<Swimmer, "period">, date: string, seasonId?: string) {
  const p = s.period;
  return !p || ((!seasonId || seasonId === p.seasonId) && date >= p.startDate && date <= p.endDate);
}
export type PersonalHistory = {
  updatedAt: string;
  period?: EnrollmentPeriod;
  memberships: {
    id: string;
    group: string;
    groupId: string;
    archived: boolean;
    period?: EnrollmentPeriod;
  }[];
  history: {
    group: string;
    season: string;
    month: string;
    present: number;
    absent: number;
    excused: number;
    late: number;
  }[];
  candidates: {
    id: string;
    period?: EnrollmentPeriod;
    groupId: string;
    updatedAt: string;
    year: number | null;
    name: string;
  }[];
  seasons: { id: string; label: string; startDate: string; endDate: string }[];
  groups: { id: string; name: string }[];
};
