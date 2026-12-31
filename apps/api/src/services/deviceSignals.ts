import { and, eq, isNull, ne, or } from "drizzle-orm";
import { admissions, capacityRules, groups } from "../db/schema.js";
import { occupancy } from "./capacity.js";
import { createHash } from "node:crypto";
import { addDays, parisToUtcIso } from "@aquapresence/shared";
import type { FastifyInstance } from "fastify";
import type { Db } from "../db/index.js";
import { requireAuth } from "../plugins/auth.js";
import { settings } from "./backupPolicy.js";
import { parisNow } from "./sessionFactory.js";
import { calendarEvents } from "./personalCalendar.js";
import { unreadRevisions } from "./communications.js";
import { replacementBoard } from "./substitutions.js";
import { awaiting } from "./trials.js";
import type { AuthUser } from "./auth.js";
const fingerprint = (items: string[]) =>
  items.length
    ? createHash("sha256").update(JSON.stringify(items.sort())).digest("hex").slice(0, 20)
    : "";
// Query only active groups with a limit and a pending candidate, without loading identities.
function availablePlaces(db: Db, date: string) {
  const eligible = db
    .selectDistinct({ id: groups.id, maximum: capacityRules.maximum })
    .from(groups)
    .innerJoin(capacityRules, eq(groups.id, capacityRules.groupId))
    .innerJoin(admissions, eq(groups.id, admissions.groupId))
    .where(
      and(
        eq(groups.archived, false),
        eq(admissions.converted, false),
        or(isNull(admissions.outcome), ne(admissions.outcome, "declined")),
      ),
    )
    .all();
  return fingerprint(
    eligible.flatMap(({ id, maximum }) => {
      const free = maximum - occupancy(db, id, date).peak;
      return free > 0 ? [id + "@" + free] : [];
    }),
  );
}
export function signals(db: Db, user: AuthUser, now = new Date()) {
  const { date } = parisNow(now);
  const reminder: string[] = [],
    missed: string[] = [],
    closed: string[] = [],
    failed: string[] = [];
  const times: { reminder?: string; missed?: string; closed?: string } = {};
  for (const e of calendarEvents(db, user, date, 7)) {
    const moment = e.date + "T" + e.startTime;
    if (e.closed && e.date >= date) {
      closed.push(e.id + "@" + moment);
      times.closed ??= moment;
    }
    if (e.cancelled || e.done || e.date > addDays(date, 1)) continue;
    const left = Date.parse(parisToUtcIso(e.date, e.startTime)) - now.getTime();
    const ended = Date.parse(parisToUtcIso(e.date, e.endTime)) <= now.getTime();
    if (ended) {
      missed.push(e.id + "@" + moment);
      times.missed = moment;
    } else if (left <= 1800000) {
      reminder.push(e.id + "@" + moment);
      times.reminder ??= moment;
    }
  }
  if (user.role === "admin") {
    try {
      const b = settings(undefined, now);
      if (b.configurationError) failed.push("config");
      for (const d of b.destinations) {
        if (
          (d.id === "local" || b.policy.targets.includes(d.id)) &&
          (!d.available || d.status?.error || d.overdue)
        )
          failed.push(
            d.id + (d.overdue && !d.status?.error ? "late" : (d.status?.lastAttempt ?? "")),
          );
      }
    } catch {
      failed.push("status");
    }
  }
  const changes = replacementBoard(db, user)
    .requests.filter((r) => r.offer || r.review || (r.mine && r.state === "accepted"))
    .map((r) => r.id + "-" + r.state);
  const messages = unreadRevisions(db, user);
  return {
    times,
    reminder: fingerprint(reminder),
    missed: fingerprint(missed),
    closed: fingerprint(closed),
    replacement: fingerprint(changes),
    message: fingerprint(messages),
    trial: fingerprint(awaiting(db, user)),
    ...(user.role === "admin" && {
      backup: fingerprint(failed),
      vacancy: availablePlaces(db, date),
    }),
  };
}
export function registerSignals(app: FastifyInstance) {
  // AUTH2-5: polled once a minute per open app; per account, as all users may share the proxy IP.
  const limit = app.rateLimit({ max: 60, timeWindow: 60000, keyGenerator: (req) => req.user!.id });
  app.get("/signals", { preHandler: [requireAuth, limit] }, async (req) =>
    signals(app.db, req.user!),
  );
}
