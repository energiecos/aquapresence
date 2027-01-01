import { z } from "zod";
import { isoWeekday } from "./dates.js";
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
/** Registered that day, and on the list of a session held that day. */
export function expectedOn(s: Pick<Swimmer, "period">, date: string, seasonId?: string) {
  const days = s.period?.days;
  return registeredOn(s, date, seasonId) && (!days || days.includes(isoWeekday(date)));
}
/** Told in advance: shown as excused, and written as such when the call ends without them. */
export const isAway = ({ away }: Pick<Swimmer, "away">, date: string) =>
  !!away && away.from <= date && date <= away.to;
const NAMES = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
/** « le mardi et le jeudi »; empty for every session. */
export const daysLabel = (days?: readonly number[] | null) =>
  new Intl.ListFormat("fr").format(
    [...(days ?? [])].sort((a, b) => a - b).map((d) => "le " + NAMES[d - 1]),
  );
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
  groups: { id: string; name: string; days: number[] }[]; // weekdays of its slots
};
