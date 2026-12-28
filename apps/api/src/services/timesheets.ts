import { documentLimit } from "../plugins/auth.js";
import { createHash } from "node:crypto";
import { and, eq, gte, lte, isNull } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  canAccess,
  uuidv7,
  sheetCommand,
  sheetKey,
  sheetData,
  type SheetData,
  type SheetEntry,
} from "@aquapresence/shared";
import type { DbLike } from "../db/index.js";
import { coachRates, timesheets, users, sessions, groups, slots } from "../db/schema.js";
import { AppError } from "../errors.js";
import { assertPayrollOpen, priceDay } from "./payroll.js";
import { audit } from "./audit.js";
import { parisNow } from "./sessionFactory.js";
import { sheetPdf } from "./pdfReport.js";

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const conflict = (message = "Le relevé a changé. Recharge les heures avant de continuer.") =>
  new AppError("CONFLICT", message);
const invalid = (message: string) => new AppError("VALIDATION_ERROR", message);
const empty = () => ({ minutes: 0, cents: 0, missingMinutes: 0 });
type Key = { coachId: string; month: string };

function access(req: FastifyRequest, coachId: string) {
  const user = req.user!;
  const manager = canAccess(user, "payroll") && (user.role === "admin" || user.id !== coachId);
  if (user.id !== coachId && !manager) throw new AppError("FORBIDDEN");
  return manager;
}

function source(db: DbLike, key: Key) {
  const { coachId, month } = key;
  const person = db
    .select({ name: users.displayName })
    .from(users)
    .where(eq(users.id, coachId))
    .get();
  if (!person) throw new AppError("NOT_FOUND");
  const records = db
    .select({
      id: sessions.id,
      label: groups.name,
      date: sessions.date,
      start: sessions.startTime,
      end: sessions.endTime,
      slotStart: slots.startTime,
      slotEnd: slots.endTime,
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .leftJoin(slots, eq(slots.id, sessions.slotId))
    .where(
      and(
        eq(sessions.coachId, coachId),
        isNull(sessions.deletedAt),
        eq(sessions.status, "done"),
        gte(sessions.date, month + "-01"),
        lte(sessions.date, month + "-31"),
      ),
    )
    .orderBy(sessions.date, sessions.startTime, sessions.id)
    .all();
  const rates = db
    .select()
    .from(coachRates)
    .where(
      and(
        eq(coachRates.coachId, coachId),
        gte(coachRates.endDate, month + "-01"),
        lte(coachRates.startDate, month + "-31"),
      ),
    )
    .orderBy(coachRates.id)
    .all();
  return { person, records, rates, digest: hash([person, records, rates]) };
}
function price(s: SheetData, rates: ReturnType<typeof source>["rates"]) {
  const coach = {
    id: s.coachId,
    displayName: s.coach,
    active: true,
    done: empty(),
    remaining: empty(),
  };
  const days = new Map<string, SheetEntry[]>();
  for (const e of s.entries)
    if (!e.skip) {
      const list = days.get(e.date) ?? [];
      list.push(e);
      days.set(e.date, list);
    }
  for (const [date, items] of days)
    priceDay(
      items.map((e) => ({ group: e.label, startTime: e.start, endTime: e.end, done: true })),
      rates.filter((r) => r.startDate <= date && date <= r.endDate),
      coach,
      date,
    );
  return { ...coach.done, cents: Math.round(coach.done.cents / 60) };
}
function read(db: DbLike, key: Key, manager: boolean) {
  const { month, coachId } = key;
  const now = parisNow();
  const row = db
    .select()
    .from(timesheets)
    .where(and(eq(timesheets.coachId, coachId), eq(timesheets.month, month)))
    .get();
  const saved = row ? sheetData.parse(JSON.parse(row.payload)) : null;
  if (
    saved &&
    (saved.coachId !== coachId || saved.month !== month || saved.revision !== row?.revision)
  )
    throw conflict();
  const frozen = saved && ["approved", "locked", "paid"].includes(saved.state);
  const raw = frozen ? null : source(db, key);
  const sheet: SheetData = saved ?? {
    coachId,
    month,
    coach: raw!.person.name,
    state: "draft",
    source: raw!.digest,
    revision: null,
    entries: [],
    at: "",
    review: "",
    approvedAt: null,
    lockedAt: null,
    paidOn: null,
    reference: "",
    ...empty(),
  };
  const changed = !!saved && !!raw && sheet.source !== raw.digest;
  if (sheet.state === "draft" && raw) {
    const old = new Map(sheet.entries.map((e) => [e.sessionId, e]));
    const entries = raw.records.map((r) => {
      const before = old.get(r.id);
      const corrected =
        before && (before.start !== before.originalStart || before.end !== before.originalEnd);
      return {
        sessionId: r.id,
        label: r.label,
        date: r.date,
        originalStart: r.slotStart,
        originalEnd: r.slotEnd,
        start: corrected ? before.start : r.start,
        end: corrected ? before.end : r.end,
        reason: before?.reason ?? "",
        skip: before?.skip ?? false,
      };
    });
    sheet.entries = [...entries, ...sheet.entries.filter((e) => !e.sessionId)];
    sheet.coach = raw.person.name;
    sheet.source = raw.digest;
    Object.assign(sheet, price(sheet, raw.rates));
  }
  return { sheet, token: hash([sheet, raw?.digest]), manager, changed, today: now.date };
}

function verifyEntries(entries: SheetEntry[], s: SheetData) {
  const now = parisNow();
  const original = new Map(s.entries.filter((e) => e.sessionId).map((e) => [e.sessionId, e]));
  for (const e of entries) {
    if (
      e.date.slice(0, 7) !== s.month ||
      (!e.skip && (e.date > now.date || (e.date === now.date && e.end > now.time)))
    )
      throw invalid("Déclare uniquement des heures terminées du mois sélectionné.");
    if (e.sessionId) {
      const base = original.get(e.sessionId);
      if (
        !base ||
        e.date !== base.date ||
        e.label !== base.label ||
        e.originalStart !== base.originalStart ||
        e.originalEnd !== base.originalEnd
      )
        throw conflict();
      original.delete(e.sessionId);
    } else if (e.skip || e.originalStart || e.originalEnd)
      throw invalid("Ligne exceptionnelle incorrecte.");
    if ((e.skip || e.start !== e.originalStart || e.end !== e.originalEnd) && !e.reason)
      throw invalid("Précise le motif de chaque correction ou intervention exceptionnelle.");
  }
  if (original.size)
    throw invalid("Pour retirer une séance du calcul, indique un motif et coche son exclusion.");
  return [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start),
  );
}
export function registerTimesheets(app: FastifyInstance) {
  const db = app.db;
  app.get("/timesheet", async (req) => {
    const key = sheetKey.parse(req.query);
    return read(db, key, access(req, key.coachId));
  });
  app.get("/timesheet.pdf", documentLimit(app), async (req, reply) => {
    const key = sheetKey.parse(req.query);
    const { sheet } = read(db, key, access(req, key.coachId));
    return reply
      .type("application/pdf")
      .header("Cache-Control", "private, no-store")
      .header("Content-Disposition", 'attachment; filename="releve-' + key.month + '.pdf"')
      .send(await sheetPdf(sheet));
  });
  app.post("/timesheet", async (req) => {
    const cmd = sheetCommand.parse(req.body);
    const manager = access(req, cmd.coachId);
    const key = { coachId: cmd.coachId, month: cmd.month };
    const writing = cmd.action === "save" || cmd.action === "submit";
    if (!manager && !writing) throw new AppError("FORBIDDEN");
    // ACL2-1: a payroll delegate reviews others' sheets but never fills them in.
    if (writing && req.user!.role !== "admin" && req.user!.id !== cmd.coachId)
      throw new AppError("FORBIDDEN");
    return db.transaction(
      (tx) => {
        const { sheet: s, changed, token, today } = read(tx, key, manager);
        if (cmd.token !== token) throw conflict();
        const at = new Date().toISOString();
        if (writing) {
          if (s.state !== "draft" || !cmd.entries) throw conflict();
          // The office may still settle a sheet sent before closing; its content stays frozen.
          assertPayrollOpen(tx, key.month + "-01", key.month + "-31");
          s.entries = verifyEntries(cmd.entries, s);
          Object.assign(s, price(s, source(tx, key).rates));
          if (cmd.action === "submit") {
            if (!s.minutes) throw invalid("Le relevé ne comporte aucune heure.");
            s.state = "submitted";
          }
        } else if (cmd.action === "return") {
          if (s.state !== "submitted") throw conflict();
          if (!cmd.reason) throw invalid("Le motif de retour est obligatoire.");
          s.state = "draft";
          s.review = cmd.reason;
        } else if (cmd.action === "approve") {
          if (s.state !== "submitted") throw conflict();
          if (changed)
            throw conflict("Les tarifs ou séances ont changé. Renvoie le relevé pour recalcul.");
          if (s.missingMinutes)
            throw conflict("Renseigne les tarifs manquants et renvoie le relevé pour recalcul.");
          const ids = new Set(
            s.entries.filter((e) => !e.skip && e.sessionId).map((e) => e.sessionId),
          );
          for (const row of tx
            .select({ payload: timesheets.payload })
            .from(timesheets)
            .where(eq(timesheets.month, key.month))
            .all()) {
            const other = sheetData.parse(JSON.parse(row.payload));
            if (
              ["approved", "locked", "paid"].includes(other.state) &&
              other.entries.some((e) => !e.skip && e.sessionId && ids.has(e.sessionId))
            )
              throw conflict(
                "Une séance figure déjà sur un relevé approuvé. Vérifie l’affectation avant de l’exclure.",
              );
          }
          s.state = "approved";
          s.approvedAt = at;
        } else if (cmd.action === "lock") {
          if (s.state !== "approved") throw conflict();
          s.state = "locked";
          s.lockedAt = at;
        } else if (cmd.action === "paid") {
          if (s.state !== "locked") throw conflict();
          if (!cmd.reference || !cmd.paidOn || cmd.paidOn > today)
            throw invalid("Indique la référence et la date réelle du règlement.");
          s.state = "paid";
          s.reference = cmd.reference;
          s.paidOn = cmd.paidOn;
        }
        s.at = at;
        s.revision = uuidv7();
        const values = {
          ...key,
          revision: s.revision,
          payload: JSON.stringify(sheetData.parse(s)),
        };
        tx.insert(timesheets)
          .values(values)
          .onConflictDoUpdate({ target: [timesheets.coachId, timesheets.month], set: values })
          .run();
        audit(tx, req.user!.id, "timesheet." + cmd.action, "user", key.coachId, {
          month: key.month,
          revision: s.revision,
          state: s.state,
        });
        return read(tx, key, manager);
      },
      { behavior: "immediate" },
    );
  });
}
