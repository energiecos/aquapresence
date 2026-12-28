import { declarations } from "./coachHours.js";
import { forecastCost } from "./payroll.js";
import { supervision } from "./coachPolicy.js";
import { readDirectory } from "./venues.js";
import { registerPlanLibrary, withdrawal, removePlan, digest, planTitle } from "./planLibrary.js";
import {
  idSchema,
  addDays,
  isoWeekday,
  venueOverflow,
  supervisionIssue,
  venueChain,
  isClosed,
  planInput,
  uuidv7,
  type PlannerInfo,
  type Forecast,
  type Proposal,
} from "@aquapresence/shared";
import { and, count, sql, eq, gte, isNull, lte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import {
  groups,
  users,
  swimmers,
  seasons,
  slots,
  sessions,
  closures,
  publications,
  planMembers,
  enrollments,
  coachAbsences,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import { parisNow, slotAssignment, activeUserIds } from "./sessionFactory.js";

function context(db: Db, period?: Proposal): PlannerInfo {
  const day = parisNow().date;
  const roster = db
    .select({ groupId: swimmers.groupId, year: swimmers.birthYear, date: swimmers.birthDate })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(
      and(
        eq(swimmers.archived, false),
        isNull(swimmers.deletedAt),
        sql`(${enrollments.swimmerId} IS NULL OR (${enrollments.startDate} <= ${period?.to ?? day} AND ${enrollments.endDate} >= ${period?.from ?? day}))`,
      ),
    )
    .all();
  const weekly = db.select().from(slots).where(eq(slots.active, true)).all();
  return {
    declarations: declarations(db),
    venueNames: readDirectory(db).venues.map((v) => v.name),
    tomorrow: addDays(parisNow().date, 1),
    seasons: db
      .select()
      .from(seasons)
      .orderBy(seasons.startDate)
      .all()
      .filter((s) => s.status !== "closed" && s.endDate > parisNow().date),
    coaches: db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(eq(users.active, true))
      .orderBy(users.displayName)
      .all(),
    groups: db
      .select()
      .from(groups)
      .where(eq(groups.archived, false))
      .orderBy(groups.priority, groups.name)
      .all()
      .map((g) => {
        const years = roster
          .filter((r) => r.groupId === g.id)
          .map((r) => (r.date ? Number(r.date.slice(0, 4)) : r.year));
        return {
          id: g.id,
          name: g.name,
          team: g.coachIds,
          years,
          size: years.length,
          existing: weekly.filter((w) => w.groupId === g.id).length,
        };
      }),
  };
}
const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const time = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
const invalid = (message: string) => new AppError("VALIDATION_ERROR", message);
type Block = {
  groupId: string;
  coachId: string | null;
  startTime: string;
  endTime: string;
  location: string | null;
};
type Row = Forecast["rows"][number];
function coachLimit(c: Proposal["coaches"][number], start: string, end: string, blocks: Block[]) {
  if (!c.pause && !c.dailyMax) return null;
  const from = mins(start),
    to = mins(end);
  const spans = [[from, to] as const];
  for (const b of blocks) {
    if (b.coachId !== c.id) continue;
    const a = mins(b.startTime),
      z = mins(b.endTime);
    const space = Math.max(a - to, from - z);
    if (space >= 0 && space < (c.pause ?? 0)) return "Pause insuffisante entre deux entraînements.";
    spans.push([a, z]);
  }
  let total = 0,
    last = 0;
  for (const [a, z] of spans.sort((x, y) => x[0] - y[0])) {
    total += Math.max(0, z - Math.max(last, a));
    last = Math.max(last, z);
  }
  return c.dailyMax && total > c.dailyMax ? "Durée quotidienne du coach dépassée." : null;
}

function calculate(db: Db, p: Proposal, replace?: string): Forecast {
  const retiring = replace ? withdrawal(db, replace, p.seasonId) : undefined;
  const removeIds = new Set(retiring?.items.filter((i) => !i.reason).map((i) => i.id));
  if (retiring && !removeIds.size)
    throw invalid("Toutes les séances de cette publication sont protégées.");
  const absences = db
    .select()
    .from(coachAbsences)
    .where(
      and(
        eq(coachAbsences.cancelled, false),
        lte(coachAbsences.startDate, p.to),
        gte(coachAbsences.endDate, p.from),
      ),
    )
    .all();
  const info = context(db, p);
  const season = info.seasons.find((s) => s.id === p.seasonId);
  if (
    !season ||
    p.from < season.startDate ||
    p.from < info.tomorrow ||
    p.to > season.endDate ||
    p.from > p.to ||
    p.to > addDays(p.from, 365)
  )
    throw invalid("Choisis jusqu’à 366 jours futurs dans une seule saison ouverte ou prévue.");
  const byId = new Map(info.groups.map((g) => [g.id, g]));
  const active = activeUserIds(db);
  const declared =
    info.declarations?.filter(
      (e) => e.seasonId === p.seasonId && p.coaches.some((c) => c.id === e.coachId),
    ) ?? [];
  const declaredById = new Map(declared.map((d) => [d.coachId, d]));
  const criteria = new Map(p.coaches.map((c) => [c.id, c]));
  const preference = (o: Pick<Row, "coachId" | "day" | "start" | "end">) =>
    criteria
      .get(o.coachId)
      ?.preferred?.some((w) => w.day === o.day && w.start <= o.start && w.end >= o.end);
  const available = new Map(
    p.coaches
      .filter((c) => active.has(c.id))
      .map((c) => {
        const hours = declaredById.get(c.id)?.available;
        if (!hours) return [c.id, c.available] as const;
        const common = c.available.flatMap((a) =>
          hours
            .filter((h) => h.day === a.day && h.start < a.end && h.end > a.start)
            .map((h) => ({
              day: a.day,
              start: h.start > a.start ? h.start : a.start,
              end: h.end < a.end ? h.end : a.end,
            })),
        );
        return [c.id, common] as const;
      }),
  );
  const venues = readDirectory(db).venues;
  const { policy } = supervision(db);
  const blocked = new Map<string, string>();
  const periods = db.select().from(closures).all();
  const dates = Array.from({ length: 8 }, () => [] as string[]);
  const busy = new Map<string, Block[]>();
  const overrides = new Set<string>();
  const weekly = db
    .select()
    .from(slots)
    .where(eq(slots.active, true))
    .all()
    .filter((s) => byId.has(s.groupId));
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) {
    dates[isoWeekday(d)]!.push(d);
    busy.set(d, []);
  }
  for (const s of db
    .select()
    .from(sessions)
    .where(and(gte(sessions.date, p.from), lte(sessions.date, p.to)))
    .all()) {
    if (removeIds.has(s.id)) continue;
    if (s.slotId) overrides.add(s.slotId + s.date);
    if (!s.deletedAt && s.status !== "cancelled") busy.get(s.date)!.push(s);
  }
  for (const s of weekly) {
    const { coachId } = slotAssignment(s, active, byId.get(s.groupId)?.team);
    for (const date of dates[s.weekday]!)
      if (!overrides.has(s.id + date) && !isClosed(periods, { ...s, date }, venues))
        busy.get(date)!.push({ ...s, coachId });
  }
  const warnings: string[] = [];
  let effort = 0;
  const jobs = p.teams.flatMap((t) => {
    const g = byId.get(t.id);
    if (!g) throw invalid("Un groupe a changé. Recharge les données.");
    const unknown = g.years.filter((y) => !y).length;
    const outside = g.years.some(
      (y) =>
        y &&
        (Number(season.startDate.slice(0, 4)) - y < t.minAge ||
          Number(season.startDate.slice(0, 4)) - y > t.maxAge),
    );
    const team = g.team.filter((c) => available.get(c)?.length);
    let reason = "";
    if (g.size > t.size || t.size > p.capacity) reason = "effectif ou capacité dépassés";
    else if (outside || (unknown && (t.minAge > 0 || t.maxAge < 120)))
      reason = "âge hors limites ou année de naissance manquante";
    else if (!team.length) reason = "aucun titulaire ou remplaçant disponible";
    if (reason) {
      warnings.push(g.name + " · " + reason);
      return [];
    }
    const options: Omit<Row, "dates" | "skipped">[] = [];
    const seen = new Set<string>();
    for (const w of p.open)
      for (const coachId of team)
        for (const a of available.get(coachId)!) {
          if (a.day !== w.day) continue;
          const end = Math.min(mins(a.end), mins(w.end), mins(t.latest));
          const first = Math.max(mins(a.start), mins(w.start));
          const pin = t.fixed?.find((f) => f.day === w.day);
          if (pin && (pin.coachId !== coachId || mins(pin.start) < first)) continue;
          for (let n = pin ? mins(pin.start) : first; n + t.duration <= end; n += pin ? 1440 : 15) {
            const key = [w.day, n, coachId].join("/");
            if (!seen.has(key)) {
              if ((effort += t.count) > 50000)
                throw invalid("Trop de combinaisons. Réduis le nombre de plages ou de groupes.");
              seen.add(key);
              options.push({
                day: w.day,
                start: time(n),
                end: time(n + t.duration),
                groupId: g.id,
                coachId,
              });
            }
          }
        }
    return [{ g, t, options }];
  });
  const sizes = new Map(info.groups.map((g) => [g.id, Math.max(1, g.size)]));
  for (const t of p.teams) sizes.set(t.id, Math.max(t.size, sizes.get(t.id) ?? 1));
  const location = p.location.toLocaleLowerCase("fr");
  const place = venueChain(venues, location)[0];
  let rows: Row[] = [];
  // Scarce windows first, one allocation per team per round. Score actual dates before preferences.
  jobs.sort((a, b) => a.options.length / a.t.count - b.options.length / b.t.count);
  const closed = new Map<string, boolean>();
  // Compare alternative group orders and start-time preferences on ordinary club workloads.
  const baseline = new Map([...busy].map(([d, b]) => [d, b.length]));
  const orders = [jobs];
  if (jobs.length > 1 && effort < 12000) {
    orders.push(
      [...jobs].reverse(),
      [...jobs].sort((a, b) => b.t.duration - a.t.duration),
      [...jobs].sort((a, b) => b.t.size - a.t.size),
    );
  }
  let bestTotal = -1;
  let winner: Row[] = [];
  for (const [index, order] of orders.entries()) {
    rows = [];
    for (const [d, b] of busy) b.length = baseline.get(d)!;
    const fixed = order.flatMap((job) => (job.t.fixed ?? []).map((pin) => ({ job, pin })));
    const free = Array.from({ length: 7 }, (_, i) =>
      order
        .filter((job) => i < job.t.count - (job.t.fixed?.length ?? 0))
        .map((job) => ({ job, pin: null })),
    ).flat();
    for (const {
      job: { g, t, options },
      pin,
    } of [...fixed, ...free]) {
      let best: Row | undefined,
        score = -Infinity;
      const own = rows.filter((r) => r.groupId === g.id);
      for (const o of options) {
        if (pin ? pin.day !== o.day : t.fixed?.some((f) => f.day === o.day)) continue;
        if (own.some((r) => r.day === o.day)) continue;
        const usable = dates[o.day]!.filter((date) => {
          const key = date + o.start + o.end;
          if (!closed.has(key))
            closed.set(
              key,
              isClosed(periods, { date, location, startTime: o.start, endTime: o.end }, venues),
            );
          if (
            closed.get(key) ||
            absences.some(
              (a) =>
                a.userId === o.coachId &&
                a.startDate <= date &&
                date <= a.endDate &&
                a.startTime < o.end &&
                o.start < a.endTime,
            )
          )
            return false;
          if (
            place &&
            venueOverflow(
              venues,
              { groupId: t.id, location, startTime: o.start, endTime: o.end },
              busy.get(date)!,
              sizes,
            )
          )
            return false;
          const limit = coachLimit(criteria.get(o.coachId)!, o.start, o.end, busy.get(date)!);
          if (limit) {
            blocked.set(t.id, limit);
            return false;
          }
          if (policy) {
            const reason = supervisionIssue(
              policy,
              venues,
              { groupId: t.id, coachId: o.coachId, location, startTime: o.start, endTime: o.end },
              busy.get(date)!,
              sizes,
            );
            if (reason) {
              blocked.set(t.id, reason);
              return false;
            }
          }
          // Sweep the actual intervals. Two successive classes do not both occupy the pool at once.
          const events: [string, number][] = [];
          for (const b of busy.get(date)!) {
            if (b.startTime >= o.end || b.endTime <= o.start) continue;
            if (b.groupId === t.id || (!policy && b.coachId === o.coachId)) return false;
            if (
              !b.location ||
              b.location.trim().toLocaleLowerCase("fr") === location ||
              (place && venueChain(venues, b.location).some((v) => v.id === place.id))
            ) {
              const size = sizes.get(b.groupId) ?? 1;
              events.push(
                [b.startTime < o.start ? o.start : b.startTime, size],
                [b.endTime, -size],
              );
            }
          }
          let load = t.size;
          for (const [, n] of events.sort(([a, x], [b, y]) => (a === b ? x - y : a < b ? -1 : 1))) {
            load += n;
            if (load > p.capacity) return false;
          }
          return true;
        });
        if (!usable.length) continue;
        const rest = Math.min(
          3,
          ...own.map((r) => Math.min(Math.abs(o.day - r.day), 7 - Math.abs(o.day - r.day))),
        );
        const value =
          usable.length * 1000 +
          (preference(o) ? 200 : 0) +
          (o.coachId === g.team[0] ? 100 : 0) +
          rest * 20 -
          (index % 2 === 0 ? mins(o.start) : 1440 - mins(o.start)) / 100;
        if (value > score) {
          best = { ...o, dates: usable, skipped: dates[o.day]!.length - usable.length };
          score = value;
        }
      }
      if (!best) continue;
      rows.push(best);
      for (const d of best.dates)
        busy.get(d)!.push({ ...best, startTime: best.start, endTime: best.end, location });
    }
    const total = rows.reduce(
      (n, r) =>
        n +
        100000 +
        r.dates.length * 1000 +
        (preference(r) ? 2 : 0) +
        (byId.get(r.groupId)?.team[0] === r.coachId ? 1 : 0),
      0,
    );
    if (total > bestTotal) {
      bestTotal = total;
      winner = rows;
    }
  }
  rows = winner;
  for (const [d, b] of busy) b.length = baseline.get(d)!;
  let fixedMissing = 0;
  for (const t of p.teams)
    for (const f of t.fixed ?? []) {
      if (
        rows.some(
          (r) =>
            r.groupId === t.id && r.day === f.day && r.start === f.start && r.coachId === f.coachId,
        )
      )
        continue;
      fixedMissing++;
      warnings.push(
        byId.get(t.id)!.name +
          " · Créneau fixe de " +
          f.start +
          " non placé. Vérifie l’équipe, les horaires et les conflits.",
      );
    }
  const scheduled = rows.length;
  const minutesOf = (r: Row) => (mins(r.end) - mins(r.start)) * r.dates.length;
  const offered = rows.reduce((n, r) => n + minutesOf(r), 0);
  const metrics = {
    requested: p.teams.reduce((n, t) => n + t.count, 0),
    scheduled,
    dates: rows.reduce((n, r) => n + r.dates.length, 0),
    skipped: rows.reduce((n, r) => n + r.skipped, 0),
    preferred: rows.filter(preference).length,
    preferences: rows.filter((r) => criteria.get(r.coachId)?.preferred?.length).length,
    occupancy: offered
      ? Math.round(
          (100 * rows.reduce((n, r) => n + minutesOf(r) * (sizes.get(r.groupId) ?? 1), 0)) /
            (offered * p.capacity),
        )
      : 0,
    ...forecastCost(db, rows, busy),
  };

  for (const { g, t } of jobs) {
    const n = rows.filter((r) => r.groupId === g.id).length;
    if (n < t.count)
      warnings.push(
        g.name +
          " · " +
          n +
          "/" +
          t.count +
          " créneaux trouvés. " +
          (blocked.get(t.id) ?? "Vérifie les disponibilités, les horaires et la capacité."),
      );
  }
  // A withdrawal may free exactly the original dates. A stale confirmation must not republish them.
  const batches = db
    .select({ total: count(), removed: count(publications.withdrawnAt) })
    .from(publications)
    .where(eq(publications.seasonId, p.seasonId))
    .get();
  const token = digest([
    p,
    rows,
    warnings,
    retiring?.token,
    batches,
    venues,
    policy,
    metrics,
    declared,
  ]);
  return { rows, warnings, token, withdrawal: retiring, fixedMissing, metrics };
}
export function registerPlanner(app: FastifyInstance, db: Db) {
  registerPlanLibrary(app, db);
  app.get("/planner", async () => context(db));
  const limit = app.rateLimit({
    max: 20,
    timeWindow: "1 minute",
    keyGenerator: (req) => req.user!.id,
  });
  app.post("/planner/preview", { preHandler: limit }, async (req) =>
    calculate(
      db,
      planInput.parse(req.body),
      z.object({ replace: idSchema.optional() }).parse(req.query).replace,
    ),
  );
  app.post("/planner/publish", { preHandler: limit }, async (req) => {
    const { proposal, token, replace, title } = z
      .object({
        proposal: planInput,
        replace: idSchema.optional(),
        title: planTitle.optional(),
        token: z.string().length(64),
      })
      .parse(req.body);
    return db.transaction((tx) => {
      const result = calculate(db, proposal, replace);
      if (result.fixedMissing)
        throw new AppError("CONFLICT", "Corrige les créneaux fixes non placés.");
      if (result.token !== token || !result.rows.length)
        throw new AppError("CONFLICT", "Le planning a changé. Relance le calcul.");
      const now = new Date().toISOString();
      if (result.withdrawal) removePlan(tx, result.withdrawal, req.user!.id);
      const publicationId = uuidv7();
      tx.insert(publications)
        .values({
          id: publicationId,
          seasonId: proposal.seasonId,
          title: title ?? [proposal.location, proposal.from, proposal.to].join(" · "),
          author: req.user!.displayName,
          publishedAt: now,
          created: result.rows.reduce((n, r) => n + r.dates.length, 0),
        })
        .run();
      let created = 0;
      for (const row of result.rows)
        for (const date of row.dates) {
          const session = tx
            .insert(sessions)
            .values({
              id: uuidv7(),
              groupId: row.groupId,
              coachId: row.coachId,
              seasonId: proposal.seasonId,
              date,
              startTime: row.start,
              endTime: row.end,
              location: proposal.location,
              createdBy: req.user!.id,
              coachAssignedBy: req.user!.id,
              coachAssignedAt: now,
              createdAt: now,
              updatedAt: now,
            })
            .returning()
            .get()!;
          tx.insert(planMembers)
            .values({ sessionId: session.id, publicationId, snapshot: digest(session) })
            .run();
          created++;
        }
      audit(tx, req.user!.id, "plan.publish", "publication", publicationId, {
        seasonId: proposal.seasonId,
        created,
        from: proposal.from,
        to: proposal.to,
        location: proposal.location,
      });
      return { created };
    });
  });
}
