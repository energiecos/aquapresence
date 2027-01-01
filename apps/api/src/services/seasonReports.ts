import { addDays, idSchema, summaryKey, type ReportOptions } from "@aquapresence/shared";
import { eq, desc, lte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { seasons, reportBudgets, reportJobs, reportSettings } from "../db/schema.js";
import { AppError } from "../errors.js";
import { visibleGroups } from "./access.js";
import { audit } from "./audit.js";
import { CSV_TYPE, contentDisposition } from "./exports.js";
import { parisNow } from "./sessionFactory.js";
import { summarize, summaryCsv, summaryPdf } from "./seasonSummary.js";

function options(db: Db, admin: boolean): ReportOptions {
  const today = parisNow().date;
  const list = db
    .select()
    .from(seasons)
    .where(lte(seasons.startDate, today))
    .orderBy(desc(seasons.startDate))
    .all();
  const budgets = admin
    ? new Map(
        db
          .select()
          .from(reportBudgets)
          .all()
          .map((b) => [b.seasonId, b.cents]),
      )
    : undefined;
  const { id, seasonId, period, attempt, generated, error } = reportJobs;
  return {
    today,
    seasons: list.map((s) => ({
      id: s.id,
      label: s.label,
      start: s.startDate,
      end: s.endDate,
      closed: s.status === "closed",
      ...(budgets && { budget: budgets.get(s.id) ?? null }),
    })),
    ...(admin && { enabled: enabled(db) }),
    jobs: admin
      ? db
          .select({ id, seasonId, period, attempt, generated, error })
          .from(reportJobs)
          .orderBy(desc(attempt))
          .all()
      : [],
  };
}
const enabled = (db: Db) => db.select().from(reportSettings).get()?.enabled === true;
const busy = new WeakSet<Db>();
export async function generate(
  db: Db,
  seasonId: string,
  period: string,
  automatic = false,
  today = parisNow().date,
) {
  const id = seasonId + "_" + period;
  const last = db
    .select({ generated: reportJobs.generated, error: reportJobs.error })
    .from(reportJobs)
    .where(eq(reportJobs.id, id))
    .get();
  if (automatic && last?.generated && !last.error) return;
  if (busy.has(db))
    throw new AppError("CONFLICT", "Un bilan est déjà en cours. Réessayer dans un instant.");
  busy.add(db);
  try {
    const attempt = new Date().toISOString();
    const base = { id, seasonId, period, attempt };
    let pdf: string;
    try {
      const r = summarize(db, { seasonId, period }, { office: true }, today);
      pdf = (await summaryPdf(r)).toString("base64");
    } catch (e) {
      if (!automatic && e instanceof AppError) throw e;
      const error = "Calcul impossible. Vérifier les relevés et les dates, puis relancer.";
      db.insert(reportJobs)
        .values({ ...base, error })
        .onConflictDoUpdate({ target: reportJobs.id, set: { attempt, error } })
        .run();
      return;
    }
    const result = { pdf, generated: attempt, error: null };
    db.insert(reportJobs)
      .values({ ...base, ...result })
      .onConflictDoUpdate({ target: reportJobs.id, set: { attempt, ...result } })
      .run();
  } finally {
    busy.delete(db);
  }
}
export async function scheduledReports(db: Db, today = parisNow().date) {
  if (!enabled(db)) return;
  const prev = addDays(today.slice(0, 7) + "-01", -1);
  const list = db.select().from(seasons).orderBy(desc(seasons.endDate)).all();
  for (const s of list.filter(
    (s) => s.startDate <= prev && s.endDate >= prev.slice(0, 7) + "-01",
  )) {
    if (enabled(db)) await generate(db, s.id, prev.slice(0, 7), true, today);
  }
  const closed = list.find((s) => s.status === "closed" && s.endDate < today);
  if (closed && enabled(db)) await generate(db, closed.id, "season", true, today);
}
export function startReportSchedule(db: Db) {
  let running: Promise<void> | undefined;
  function tick() {
    if (!running)
      running = scheduledReports(db)
        .catch(() => console.error("Échec du planificateur de bilans."))
        .finally(() => {
          running = undefined;
        });
  }
  const first = setTimeout(tick, 30000).unref(),
    timer = setInterval(tick, 3600000).unref();
  return async () => {
    clearTimeout(first);
    clearInterval(timer);
    await running;
  };
}
const settings = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("budget"),
    seasonId: idSchema,
    cents: z.int().min(0).max(999999999).nullable(),
  }),
  z.object({ action: z.literal("schedule"), enabled: z.boolean() }),
  summaryKey.omit({ compare: true }).extend({ action: z.literal("generate") }),
]);
export function registerSeasonReports(app: FastifyInstance) {
  const db = app.db;
  const limit = {
    preHandler: app.rateLimit({
      max: 30,
      timeWindow: "1 minute",
      keyGenerator: (req) => req.user!.id,
    }),
  };
  app.get("/reports/options", async (req) => options(db, req.user!.role === "admin"));
  app.get("/reports/summary", limit, async (req, reply) => {
    const key = summaryKey.extend({ format: z.enum(["pdf", "csv"]).optional() }).parse(req.query);
    const r = summarize(db, key, {
      groupIds: visibleGroups(db, req.user!),
      office: req.user!.role === "admin",
    });
    if (!key.format) return r;
    const pdf = key.format === "pdf";
    return reply
      .header("Content-Type", pdf ? "application/pdf" : CSV_TYPE)
      .header(
        "Content-Disposition",
        contentDisposition(
          "bilan-" + r.periods[0]!.from + "-" + r.periods[0]!.to + "." + key.format,
        ),
      )
      .send(pdf ? await summaryPdf(r) : summaryCsv(r));
  });
  app.get("/reports/archive", limit, async (req, reply) => {
    if (req.user!.role !== "admin") throw new AppError("FORBIDDEN");
    const { id } = z.object({ id: z.string().max(100) }).parse(req.query);
    const job = db.select().from(reportJobs).where(eq(reportJobs.id, id)).get();
    if (!job?.pdf) throw new AppError("NOT_FOUND");
    return reply
      .header("Content-Type", "application/pdf")
      .header("Content-Disposition", contentDisposition("bilan-" + job.period + ".pdf"))
      .send(Buffer.from(job.pdf, "base64"));
  });
  app.post("/reports/settings", limit, async (req) => {
    if (req.user!.role !== "admin") throw new AppError("FORBIDDEN");
    const cmd = settings.parse(req.body);
    if (cmd.action === "generate") {
      const season = db.select().from(seasons).where(eq(seasons.id, cmd.seasonId)).get();
      if (!season) throw new AppError("NOT_FOUND");
      const today = parisNow().date;
      if (
        cmd.period === "season"
          ? season.status !== "closed" || season.endDate >= today
          : cmd.period >= today.slice(0, 7)
      )
        throw new AppError(
          "VALIDATION_ERROR",
          "Attendre la fin du mois ou la clôture de la saison pour archiver.",
        );
      await generate(db, cmd.seasonId, cmd.period);
    }
    db.transaction((tx) => {
      if (cmd.action === "schedule") {
        tx.insert(reportSettings)
          .values({ id: 1, enabled: cmd.enabled })
          .onConflictDoUpdate({ target: reportSettings.id, set: { enabled: cmd.enabled } })
          .run();
      } else if (cmd.action === "budget") {
        if (!tx.select().from(seasons).where(eq(seasons.id, cmd.seasonId)).get())
          throw new AppError("NOT_FOUND");
        if (cmd.cents === null)
          tx.delete(reportBudgets).where(eq(reportBudgets.seasonId, cmd.seasonId)).run();
        else
          tx.insert(reportBudgets)
            .values({ seasonId: cmd.seasonId, cents: cmd.cents })
            .onConflictDoUpdate({ target: reportBudgets.seasonId, set: { cents: cmd.cents } })
            .run();
      }
      audit(
        tx,
        req.user!.id,
        "reports." + cmd.action,
        "report",
        cmd.action === "schedule" ? "club" : cmd.seasonId,
        cmd,
      );
    });
    return options(db, true);
  });
}
