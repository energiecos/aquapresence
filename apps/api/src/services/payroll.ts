import { readDirectory } from "./venues.js";
import {
  addDays,
  idSchema,
  isBaseRate,
  isClosed,
  isoWeekday,
  payrollPeriod,
  rateInput,
  uuidv7,
  type CoachRate,
  type PayrollAmount,
  type PayrollReport,
  type RateInput,
} from "@aquapresence/shared";
import { and, eq, gte, lte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Db, DbLike } from "../db/index.js";
import { coachRates, closures, groups, seasons, sessions, slots, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";
import { contentDisposition, renderXlsx, XLSX_TYPE, type Table } from "./exports.js";
import { parisNow, slotAssignment, activeUserIds } from "./sessionFactory.js";
import { z } from "zod";

interface Work {
  startTime: string;
  endTime: string;
  done: boolean;
  group: string;
}

const minute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const empty = (): PayrollAmount => ({ minutes: 0, missingMinutes: 0, cents: 0 });

// Split at every change in attendance or hourly rate. Count each coach-minute only once,
// even for simultaneous groups. A recorded shift wins over a projected one.
export function priceDay(
  work: Work[],
  rates: CoachRate[],
  coach: PayrollReport["coaches"][number],
  date: string,
  detail?: Table,
) {
  const boundaries = new Set<string>();
  for (const span of [...work, ...rates]) {
    boundaries.add(span.startTime);
    boundaries.add(span.endTime);
  }
  const times = [...boundaries].sort();
  const base = rates.find(isBaseRate);
  for (let i = 1; i < times.length; i++) {
    const start = times[i - 1]!,
      end = times[i]!;
    const covers = (s: Work | CoachRate) => s.startTime <= start && s.endTime >= end;
    const shifts = work.filter(covers);
    if (!shifts.length) continue;
    const done = shifts.some((s) => s.done);
    const rate = rates.find((r) => !isBaseRate(r) && covers(r)) ?? base;
    const minutes = minute(end) - minute(start);
    const total = done ? coach.done : coach.remaining;
    total.minutes += minutes;
    // Accumulate cent-minutes and round only after summing the whole period.
    if (rate) total.cents += minutes * rate.cents;
    else total.missingMinutes += minutes;
    detail?.rows.push([
      coach.displayName,
      date,
      start,
      end,
      minutes,
      done ? "Réalisé" : "À venir",
      rate ? rate.cents / 100 : "Manquant",
      rate ? (minutes * rate.cents) / 6000 : null,
      [...new Set(shifts.filter((s) => s.done === done).map((s) => s.group))].join(", "),
    ]);
  }
}

// Value only the extra coach minutes in a proposal. Prior commitments take precedence.
export function forecastCost(
  db: Db,
  rows: { coachId: string; groupId: string; dates: string[]; start: string; end: string }[],
  existing: Map<
    string,
    { coachId: string | null; groupId: string; startTime: string; endTime: string }[]
  >,
) {
  const rates = db.select().from(coachRates).all();
  const byCoach = new Map<string, Map<string, Work[]>>();
  for (const row of rows) {
    const days = byCoach.get(row.coachId) ?? new Map<string, Work[]>();
    byCoach.set(row.coachId, days);
    for (const d of row.dates) {
      let shifts = days.get(d);
      if (!shifts) {
        shifts = (existing.get(d) ?? [])
          .filter((s) => s.coachId === row.coachId)
          .map((s) => ({
            group: s.groupId,
            startTime: s.startTime,
            endTime: s.endTime,
            done: true,
          }));
        days.set(d, shifts);
      }
      shifts.push({ group: row.groupId, startTime: row.start, endTime: row.end, done: false });
    }
  }
  const result = empty();
  for (const [id, days] of byCoach) {
    const coach = {
      id,
      displayName: "",
      active: true,
      done: empty(),
      remaining: empty(),
    };
    const own = rates.filter((r) => r.coachId === id);
    for (const [date, work] of days)
      priceDay(
        work,
        own.filter((r) => r.startDate <= date && date <= r.endDate),
        coach,
        date,
      );
    result.minutes += coach.remaining.minutes;
    result.missingMinutes += coach.remaining.missingMinutes;
    result.cents += Math.round(coach.remaining.cents / 60);
  }
  return result;
}

export function report(db: Db, query: unknown, detail?: Table): PayrollReport {
  const { seasonId, from, to } = payrollPeriod.parse(query);
  const season = db.select().from(seasons).where(eq(seasons.id, seasonId)).get();
  if (!season) throw new AppError("NOT_FOUND", "Saison introuvable.");
  if (from < season.startDate || to > season.endDate)
    throw new AppError("VALIDATION_ERROR", "La période doit être comprise dans la saison.");
  const rates = db
    .select()
    .from(coachRates)
    .where(
      and(lte(coachRates.startDate, season.endDate), gte(coachRates.endDate, season.startDate)),
    )
    .orderBy(coachRates.startDate, coachRates.startTime)
    .all();
  const coaches = db
    .select({
      id: users.id,
      displayName: users.displayName,
      active: users.active,
    })
    .from(users)
    .orderBy(users.displayName)
    .all()
    .map((c) => ({ ...c, done: empty(), remaining: empty() }));
  const activeIds = activeUserIds(db);
  const venues = readDirectory(db).venues;
  const closed = db
    .select()
    .from(closures)
    .where(and(lte(closures.startDate, to), gte(closures.endDate, from)))
    .all();
  const existing = db
    .select({ session: sessions, group: groups.name, archived: groups.archived })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(and(eq(sessions.seasonId, seasonId), gte(sessions.date, from), lte(sessions.date, to)))
    .all();
  const now = parisNow();
  const seasonClosed = season.status === "closed";
  const scheduled = new Set<string>();
  const days = new Map<string, Map<string, Work[]>>();
  let unassigned = 0,
    unfinished = 0;
  function add(
    s: {
      date: string;
      startTime: string;
      endTime: string;
      location: string | null;
      coachId: string | null;
    },
    group: string,
    done: boolean,
  ) {
    if (!done) {
      if (isClosed(closed, s, venues)) return;
      if (seasonClosed || s.date < now.date || (s.date === now.date && s.endTime <= now.time)) {
        unfinished++;
        return;
      }
    }
    if (!s.coachId) {
      unassigned++;
      return;
    }
    const calendar = days.get(s.coachId) ?? new Map<string, Work[]>();
    const work = calendar.get(s.date) ?? [];
    work.push({ startTime: s.startTime, endTime: s.endTime, group, done });
    calendar.set(s.date, work);
    days.set(s.coachId, calendar);
  }
  for (const { session: s, group, archived } of existing) {
    // A cancelled or deleted occurrence also overrides the weekly template.
    if (s.slotId) scheduled.add(s.slotId + "/" + s.date);
    if (s.deletedAt || s.status === "cancelled" || (archived && s.status !== "done")) continue;
    add(s, group, s.status === "done");
  }
  // Project without writing any sessions into the operational database.
  if (!seasonClosed && to >= now.date) {
    const templates = db
      .select({ slot: slots, group: groups.name, team: groups.coachIds })
      .from(slots)
      .innerJoin(groups, eq(slots.groupId, groups.id))
      .where(and(eq(groups.archived, false), eq(slots.active, true)))
      .all();
    const first = from > now.date ? from : now.date;
    const dayCount = (Date.parse(to) - Date.parse(first)) / 86_400_000;
    for (const { slot, group, team } of templates) {
      const { coachId } = slotAssignment(slot, activeIds, team);
      const offset = (slot.weekday - isoWeekday(first) + 7) % 7;
      for (let day = offset; day <= dayCount; day += 7) {
        const date = addDays(first, day);
        if (scheduled.has(slot.id + "/" + date) || (date === now.date && slot.endTime <= now.time))
          continue;
        add({ ...slot, date, coachId }, group, false);
      }
    }
  }
  for (const coach of coaches) {
    const ownRates = rates.filter((r) => r.coachId === coach.id);
    const calendar = days.get(coach.id);
    if (!calendar) continue;
    for (const date of [...calendar.keys()].sort()) {
      const applicable = ownRates.filter((r) => r.startDate <= date && date <= r.endDate);
      priceDay(calendar.get(date)!, applicable, coach, date, detail);
    }
    coach.done.cents = Math.round(coach.done.cents / 60);
    coach.remaining.cents = Math.round(coach.remaining.cents / 60);
  }
  return { coaches, rates, unassigned, unfinished };
}

/** ACL2-3: rates and timesheets of a closed season stay frozen. */
export function assertPayrollOpen(db: DbLike, startDate: string, endDate: string) {
  const closed = db
    .select({ id: seasons.id })
    .from(seasons)
    .where(
      and(
        eq(seasons.status, "closed"),
        lte(seasons.startDate, endDate),
        gte(seasons.endDate, startDate),
      ),
    )
    .get();
  if (closed) throw new AppError("SEASON_CLOSED");
}

function saveRate(db: Db, user: { id: string; role: string }, input: RateInput, id?: string) {
  const actor = user.id;
  if (user.role !== "admin" && actor === input.coachId) throw new AppError("FORBIDDEN");
  return db.transaction(
    (tx) => {
      if (!tx.select({ id: users.id }).from(users).where(eq(users.id, input.coachId)).get())
        throw new AppError("NOT_FOUND", "Compte introuvable.");
      const period = tx
        .select({ id: seasons.id })
        .from(seasons)
        .where(and(lte(seasons.startDate, input.startDate), gte(seasons.endDate, input.endDate)))
        .get();
      if (!period)
        throw new AppError("VALIDATION_ERROR", "Le taux doit être compris dans une même saison.");
      assertPayrollOpen(tx, input.startDate, input.endDate);
      if (id) {
        const old = tx
          .delete(coachRates)
          .where(and(eq(coachRates.id, id), eq(coachRates.coachId, input.coachId)))
          .returning()
          .get();
        if (!old) throw new AppError("CONFLICT", "Taux déjà modifié ou retiré. Actualise la page.");
        assertPayrollOpen(tx, old.startDate, old.endDate);
      }
      const others = tx
        .select()
        .from(coachRates)
        .where(
          and(
            eq(coachRates.coachId, input.coachId),
            lte(coachRates.startDate, input.endDate),
            gte(coachRates.endDate, input.startDate),
          ),
        )
        .all();
      if (
        others.some(
          (r) =>
            isBaseRate(r) === isBaseRate(input) &&
            r.startTime < input.endTime &&
            input.startTime < r.endTime,
        )
      )
        throw new AppError(
          "CONFLICT",
          "Deux taux de base ou deux plages spécifiques se chevauchent pour cet entraîneur.",
        );
      const rate = tx
        .insert(coachRates)
        .values({ ...input, id: uuidv7() })
        .returning()
        .get();
      audit(tx, actor, id ? "payroll.update" : "payroll.create", "rate", rate.id, {
        coachId: rate.coachId,
        previousId: id,
      });
      return { rate };
    },
    { behavior: "immediate" },
  );
}

const params = z.object({ id: idSchema });
export function registerPayroll(app: FastifyInstance, db: Db) {
  app.get("/payroll", async (req) => report(db, req.query));
  app.post("/payroll/rates", async (req) => saveRate(db, req.user!, rateInput.parse(req.body)));
  app.patch("/payroll/rates/:id", async (req) =>
    saveRate(db, req.user!, rateInput.parse(req.body), params.parse(req.params).id),
  );
  app.delete("/payroll/rates/:id", async (req) =>
    db.transaction((tx) => {
      const { id } = params.parse(req.params);
      const rate = tx.delete(coachRates).where(eq(coachRates.id, id)).returning().get();
      if (!rate) throw new AppError("NOT_FOUND", "Taux introuvable.");
      if (req.user!.role !== "admin" && req.user!.id === rate.coachId)
        throw new AppError("FORBIDDEN");
      assertPayrollOpen(tx, rate.startDate, rate.endDate);
      audit(tx, req.user!.id, "payroll.delete", "rate", id, { coachId: rate.coachId });
      return { deleted: true };
    }),
  );
  app.get(
    "/payroll.xlsx",
    {
      preHandler: app.rateLimit({
        max: 10,
        timeWindow: "1 minute",
        keyGenerator: (req) => req.user!.id,
      }),
    },
    async (req, reply) => {
      const period = payrollPeriod.parse(req.query);
      const detail: Table = {
        name: "Détail",
        header: [
          "Entraîneur",
          "Date",
          "Début",
          "Fin",
          "Minutes",
          "Type",
          "Taux €/h",
          "Montant € avant arrondi",
          "Groupes",
        ],
        rows: [],
      };
      const data = report(db, period, detail);
      const summary: Table = {
        name: "Synthèse",
        header: [
          "Entraîneur",
          "Début",
          "Fin",
          "Réalisé (h)",
          "Réalisé (€)",
          "À venir (h)",
          "À venir (€)",
          "Projection (€)",
          "Minutes sans taux",
        ],
        rows: data.coaches
          .filter((c) => c.done.minutes || c.remaining.minutes)
          .map((c) => [
            c.displayName,
            period.from,
            period.to,
            c.done.minutes / 60,
            c.done.cents / 100,
            c.remaining.minutes / 60,
            c.remaining.cents / 100,
            (c.done.cents + c.remaining.cents) / 100,
            c.done.missingMinutes + c.remaining.missingMinutes,
          ]),
      };
      const rates: Table = {
        name: "Taux saison",
        header: ["Entraîneur", "Du", "Au", "Début", "Fin", "Taux €/h"],
        rows: data.rates.map((r) => [
          data.coaches.find((c) => c.id === r.coachId)!.displayName,
          r.startDate,
          r.endDate,
          r.startTime,
          r.endTime,
          r.cents / 100,
        ]),
      };
      const checks: Table = {
        name: "Contrôles",
        header: ["Séances exclues", "Nombre"],
        rows: [
          ["Sans responsable", data.unassigned],
          ["Échues non terminées", data.unfinished],
        ],
      };
      const buffer = await renderXlsx([summary, detail, rates, checks]);
      return reply
        .header("Content-Type", XLSX_TYPE)
        .header(
          "Content-Disposition",
          contentDisposition("tresorerie_" + period.from + "_" + period.to + ".xlsx"),
        )
        .send(buffer);
    },
  );
}
