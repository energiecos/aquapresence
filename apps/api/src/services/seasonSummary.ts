import { dayFr, addDays, sheetData, summaryKey, type SeasonSummary } from "@aquapresence/shared";
import { and, eq, inArray, lte, gte, sql } from "drizzle-orm";
import type { Db } from "../db/index.js";
import {
  seasons,
  sessions,
  swimmers,
  enrollments,
  attendance,
  timesheets,
  reportBudgets,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { stats, provisionalCount } from "./stats.js";
import { report } from "./payroll.js";
import { makeReport } from "./pdfReport.js";
import { renderCsv } from "./exports.js";
import { parisNow } from "./sessionFactory.js";

type Season = typeof seasons.$inferSelect;
const days = (a: string, b: string) => 1 + (Date.parse(b) - Date.parse(a)) / 86400000;
const min = (...ds: string[]) => ds.sort()[0]!;
const max = (...ds: string[]) => ds.sort().at(-1)!;
const endOfMonth = (d: string) =>
  addDays(addDays(d.slice(0, 7) + "-01", 32).slice(0, 7) + "-01", -1);
const time = (minutes: number) =>
  Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0");
const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",") + " €";
const invalid = () =>
  new AppError("VALIDATION_ERROR", "Aucune période écoulée comparable pour ces saisons.");
function financials(db: Db, s: Season, from: string, to: string, rows: [string, string][]) {
  const data = report(db, { seasonId: s.id, from, to });
  let minutes = 0,
    cost = 0,
    missing = 0;
  for (const { done } of data.coaches) {
    minutes += done.minutes;
    cost += done.cents;
    missing += done.missingMinutes;
  }
  const budget = db.select().from(reportBudgets).where(eq(reportBudgets.seasonId, s.id)).get();
  const allocation = budget
    ? Math.round((budget.cents * days(from, to)) / days(s.startDate, s.endDate))
    : null;
  const sheets = db
    .select()
    .from(timesheets)
    .where(and(gte(timesheets.month, from.slice(0, 7)), lte(timesheets.month, to.slice(0, 7))))
    .all();
  let approved = 0,
    validatedCost = 0,
    validatedMinutes = 0,
    excluded = 0;
  for (const r of sheets) {
    const sheet = sheetData.parse(JSON.parse(r.payload));
    if (!["approved", "locked", "paid"].includes(sheet.state)) continue;
    if (r.month + "-01" < from || endOfMonth(r.month) > to) {
      excluded++;
      continue;
    }
    approved++;
    validatedCost += sheet.cents;
    validatedMinutes += sheet.minutes;
  }
  rows.push(
    ["Heures en séance · estimation", time(minutes)],
    ["Coût estimé des séances", money(cost)],
    ["Temps sans tarif", time(missing)],
    ["Séances sans responsable", String(data.unassigned)],
    ["Budget au prorata des jours", allocation === null ? "Non renseigné" : money(allocation)],
    [
      "Coût estimé moins budget",
      allocation === null || missing || data.unassigned ? "Indisponible" : money(cost - allocation),
    ],
    ["Relevés validés · mois entiers", String(approved)],
    ["Heures validées avec corrections", approved ? time(validatedMinutes) : "—"],
    ["Coût validé avec corrections", approved ? money(validatedCost) : "—"],
    ["Relevés exclus · mois partiels", String(excluded)],
  );
}

/** `office`: with the costs. Never deduced from `groupIds`: the « club » right has no limit either. */
type Scope = { groupIds?: string[]; office: boolean };

function collect(db: Db, s: Season, from: string, to: string, { groupIds, office }: Scope) {
  const f = { from, to, seasonId: s.id, groupIds };
  const totals = stats(db, f, "month").reduce(
    (r, b) => ({
      calls: r.calls + b.sessions,
      marks: r.marks + b.marks,
      present: r.present + b.present + b.retard,
    }),
    { calls: 0, marks: 0, present: 0 },
  );
  // Undated legacy records cannot establish historical enrolment without an actual mark.
  const members = db
    .select({
      person: sql<string>`coalesce(${enrollments.personId},${swimmers.id})`,
      dated: enrollments.swimmerId,
    })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(
      and(
        groupIds ? inArray(swimmers.groupId, groupIds) : undefined,
        sql`((${enrollments.seasonId}=${s.id} AND ${enrollments.startDate}<=${to} AND ${enrollments.endDate}>=${from}) OR (${enrollments.swimmerId} IS NULL AND EXISTS (SELECT 1 FROM ${attendance} a JOIN ${sessions} se ON se.id=a.session_id WHERE a.swimmer_id=${swimmers.id} AND se.group_id=${swimmers.groupId} AND se.season_id=${s.id} AND se.deleted_at IS NULL AND se.status='done' AND se.date BETWEEN ${from} AND ${to})))`,
      ),
    )
    .all();
  const values: [string, string][] = [
    ["Effectif documenté", String(new Set(members.map((m) => m.person)).size)],
    ["Dont fiches sans dates pointées", String(members.filter((m) => !m.dated).length)],
    ["Appels terminés avec pointage", String(totals.calls)],
    ["Appels partiels exclus", String(provisionalCount(db, f))],
    ["Présences et retards", totals.present + " / " + totals.marks],
    [
      "Taux de présence",
      totals.marks
        ? ((100 * totals.present) / totals.marks).toFixed(1).replace(".", ",") + " %"
        : "—",
    ],
  ];
  if (office) financials(db, s, from, to, values);
  return { title: s.label, from, to, values };
}

export function summarize(
  db: Db,
  input: unknown,
  scope: Scope,
  today = parisNow().date,
): SeasonSummary {
  const key = summaryKey.parse(input);
  const find = (id: string) => {
    const season = db.select().from(seasons).where(eq(seasons.id, id)).get();
    if (!season) throw new AppError("NOT_FOUND", "Saison introuvable.");
    return season;
  };
  const s = find(key.seasonId);
  const annual = key.period === "season";
  const from = annual ? s.startDate : max(s.startDate, key.period + "-01");
  const to = min(today, s.endDate, annual ? s.endDate : endOfMonth(key.period));
  if (from > to) throw invalid();
  const periods = [];
  if (key.compare) {
    const old = find(key.compare);
    if (old.endDate >= s.startDate) throw invalid();
    // Match elapsed days from the start of each season and clamp both sides to equal length.
    const a = addDays(old.startDate, days(s.startDate, from) - 1);
    const length = Math.min(days(a, old.endDate), days(from, to));
    if (length <= 0) throw invalid();
    periods.push(
      collect(db, s, from, addDays(from, length - 1), scope),
      collect(db, old, a, addDays(a, length - 1), scope),
    );
  } else periods.push(collect(db, s, from, to, scope));
  return {
    at: new Date().toISOString(),
    scope: scope.office
      ? "Club · administration"
      : scope.groupIds
        ? "Mes groupes actuels"
        : "Tout le club",
    periods,
  };
}
export function summaryPdf(r: SeasonSummary) {
  return makeReport(
    "Bilan d’activité",
    r.scope +
      " · Calcul du " +
      new Date(r.at).toLocaleString("fr-FR", { timeZone: "Europe/Paris" }) +
      " (Paris)",
    r.periods.flatMap((p) => [
      { text: p.title + " · " + dayFr(p.from) + " au " + dayFr(p.to), strong: true },
      ...p.values.map(([k, v]) => ({ text: k + "     " + v })),
    ]),
  );
}
export function summaryCsv(r: SeasonSummary) {
  return renderCsv({
    name: "Bilan",
    header: ["Calcul UTC", "Périmètre", "Saison", "Du", "Au", "Indicateur", "Valeur"],
    rows: r.periods.flatMap((p) =>
      p.values.map(([k, v]) => [r.at, r.scope, p.title, p.from, p.to, k, v]),
    ),
  });
}
