import { z } from "zod";
import { dateSchema, idSchema } from "./schemas.js";
export const watchRules = z.object({
  consecutive: z.int().min(1).max(100),
  low: z.int().min(0).max(100),
  days: z.int().min(1).max(365),
  drop: z.int().min(1).max(100),
  period: z.int().min(1).max(50),
  minimum: z.int().min(1).max(50),
  excuses: z.enum(["ignore", "absence", "break"]),
});
export const watchDefaults = {
  consecutive: 3,
  low: 50,
  days: 30,
  drop: 25,
  period: 5,
  minimum: 3,
  excuses: "ignore",
} as const;
export type WatchRules = z.infer<typeof watchRules>;
export const followInput = z.object({
  swimmerId: idSchema,
  groupId: idSchema,
  seasonId: idSchema,
  revision: idSchema.nullable(),
  state: z.enum(["pending", "contacted", "unanswered", "closed"]),
  contacted: dateSchema.nullable(),
  nextDate: dateSchema.nullable(),
  lastAbsence: idSchema,
});
export const watchContact = followInput.extend({ revision: idSchema, updatedAt: z.string() });
export const watchBoard = z.object({
  season: z.string().nullable(),
  today: dateSchema,
  rules: watchRules,
  revision: idSchema.nullable(),
  items: z.array(
    followInput.extend({
      name: z.string(),
      group: z.string(),
      rate: z.number().nullable(),
      lastDate: dateSchema,
      reasons: z.array(z.string()),
      due: z.boolean(),
      recovered: z.boolean(),
    }),
  ),
});
export type WatchBoard = z.infer<typeof watchBoard>;

type Mark = { status: "present" | "absent" | "retard" | "excuse"; date: string; id: string };
export function assessAttendance(marks: Mark[], r: WatchRules) {
  let streak = 0,
    last: Mark | undefined,
    absence: Mark | undefined;
  const counted: number[] = [];
  for (const m of marks) {
    if (m.status === "excuse" && r.excuses !== "absence") {
      if (r.excuses === "break") streak = 0;
      continue;
    }
    const here = m.status === "present" || m.status === "retard";
    if (here) {
      streak = 0;
      last = m;
    } else {
      streak++;
      absence = m;
    }
    counted.push(here ? 1 : 0);
  }
  const reasons: string[] = [];
  const ratio = (a: number[]) => (100 * a.reduce((sum, n) => sum + n, 0)) / a.length;
  const rate = counted.length ? ratio(counted) : null;
  if (streak >= r.consecutive) reasons.push(streak + " absences consécutives");
  if (counted.length >= r.minimum) {
    if (!last) reasons.push("Jamais venu sur les appels retenus");
    if (rate !== null && rate < r.low) reasons.push("Taux inférieur à " + r.low + " %");
  }
  if (last && absence && streak > 0) {
    const elapsed = (Date.parse(absence.date) - Date.parse(last.date)) / 86400000;
    if (elapsed >= r.days)
      reasons.push(elapsed + " jours entre la dernière présence et la dernière absence");
  }
  if (counted.length >= 2 * r.period) {
    const drop = ratio(counted.slice(-2 * r.period, -r.period)) - ratio(counted.slice(-r.period));
    if (drop >= r.drop) reasons.push("Baisse de " + Math.round(drop) + " points");
  }
  return { reasons, rate: rate === null ? null : Math.round(rate * 10) / 10, absence, streak };
}
