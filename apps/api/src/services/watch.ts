import {
  assessAttendance,
  followInput,
  watchDefaults,
  watchRules,
  uuidv7,
  idSchema,
  isClosed,
  type WatchBoard,
  type AttendanceStatus,
} from "@aquapresence/shared";
import { and, eq, inArray, isNull, lte, gte, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { DbLike } from "../db/index.js";
import {
  groups,
  watchSettings,
  watchContacts,
  swimmers,
  seasons,
  enrollments,
  sessions,
  attendance,
  closures,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { requireTeam, visibleGroups } from "./access.js";
import { readDirectory } from "./venues.js";
import { parisNow } from "./sessionFactory.js";
import { audit } from "./audit.js";
import type { AuthUser } from "./auth.js";

const conflict = () =>
  new AppError("CONFLICT", "La liste de suivi a changé. Recharge les alertes.");
export function settings(db: DbLike) {
  const row = db.select().from(watchSettings).get();
  return {
    rules: row ? watchRules.parse(JSON.parse(row.payload)) : watchDefaults,
    revision: row?.revision ?? null,
  };
}
function board(db: DbLike, user: AuthUser): WatchBoard {
  const { date: today, time } = parisNow();
  const s = db.select().from(seasons).where(eq(seasons.status, "active")).get();
  const { rules, revision } = settings(db);
  const items: WatchBoard["items"] = [];
  const result = { today, season: s?.label ?? null, rules, revision, items };
  const visible = visibleGroups(db, user);
  if (!s || visible?.length === 0) return result;
  const day = today < s.endDate ? today : s.endDate;
  const members = db
    .select({
      id: swimmers.id,
      groupId: groups.id,
      first: swimmers.firstName,
      last: swimmers.lastName,
      group: groups.name,
      start: enrollments.startDate,
      end: enrollments.endDate,
    })
    .from(swimmers)
    .innerJoin(groups, eq(swimmers.groupId, groups.id))
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .where(
      and(
        eq(groups.archived, false),
        eq(swimmers.archived, false),
        isNull(swimmers.deletedAt),
        visible ? inArray(groups.id, visible) : undefined,
        sql`(${enrollments.swimmerId} IS NULL OR (${enrollments.seasonId}=${s.id} AND ${day} BETWEEN ${enrollments.startDate} AND ${enrollments.endDate}))`,
      ),
    )
    .orderBy(groups.priority, groups.name, swimmers.lastName, swimmers.firstName)
    .all();
  const events = db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.seasonId, s.id),
        eq(sessions.status, "done"),
        eq(sessions.facilityClosed, false),
        isNull(sessions.deletedAt),
        lte(sessions.date, day),
        gte(sessions.date, s.startDate),
        visible ? inArray(sessions.groupId, visible) : undefined,
      ),
    )
    .orderBy(sessions.date, sessions.startTime, sessions.id)
    .all();
  const periods = db.select().from(closures).all(),
    venues = readDirectory(db).venues;
  const allowed = new Map(
    events
      .filter((e) => (e.date < today || e.endTime <= time) && !isClosed(periods, e, venues))
      .map((e) => [e.id, e]),
  );
  const marks = db
    .select({
      event: attendance.sessionId,
      member: attendance.swimmerId,
      status: attendance.status,
    })
    .from(attendance)
    .innerJoin(sessions, eq(sessions.id, attendance.sessionId))
    .where(
      and(
        eq(sessions.seasonId, s.id),
        eq(sessions.status, "done"),
        visible ? inArray(sessions.groupId, visible) : undefined,
      ),
    )
    .all();
  const logs = new Map<string, Map<string, AttendanceStatus>>();
  for (const m of marks) {
    if (!allowed.has(m.event)) continue;
    const row = logs.get(m.event) ?? new Map<string, AttendanceStatus>();
    row.set(m.member, m.status);
    logs.set(m.event, row);
  }
  const contacts = new Map(
    db
      .select()
      .from(watchContacts)
      .where(
        and(
          eq(watchContacts.seasonId, s.id),
          visible ? inArray(watchContacts.groupId, visible) : undefined,
        ),
      )
      .all()
      .map((r) => [r.swimmerId + "/" + r.groupId, r]),
  );
  const byGroup = new Map<string, typeof events>();
  for (const e of allowed.values()) {
    const list = byGroup.get(e.groupId) ?? [];
    list.push(e);
    byGroup.set(e.groupId, list);
  }
  for (const m of members) {
    const history = (byGroup.get(m.groupId) ?? []).flatMap((e) => {
      const status = logs.get(e.id)?.get(m.id);
      return !status || (m.start && m.start > e.date) || (m.end && m.end < e.date)
        ? []
        : [{ status, id: e.id, date: e.date }];
    });
    const { reasons, rate, absence } = assessAttendance(history, rules);
    const contact = contacts.get(m.id + "/" + m.groupId);
    if ((!reasons.length || !absence) && !contact) continue;
    const recovered = !reasons.length || !absence;
    const reopen = !recovered && contact?.state === "closed" && contact.lastAbsence !== absence?.id;
    const state = reopen ? "pending" : (contact?.state ?? "pending");
    const nextDate = reopen || state === "closed" ? null : (contact?.nextDate ?? null);
    items.push({
      swimmerId: m.id,
      seasonId: s.id,
      groupId: m.groupId,
      group: m.group,
      name: m.first + " " + m.last,
      rate,
      reasons,
      revision: contact?.revision ?? null,
      lastAbsence: absence?.id ?? contact!.lastAbsence,
      lastDate: absence?.date ?? history.at(-1)?.date ?? contact!.updatedAt.slice(0, 10),
      state,
      contacted: contact?.contacted ?? null,
      nextDate,
      due: !!nextDate && nextDate <= today && !recovered,
      recovered,
    });
  }
  items.sort((a, b) => Number(b.due) - Number(a.due));
  return result;
}
export function registerWatch(app: FastifyInstance) {
  const db = app.db;
  app.get("/watch", async (req) => board(db, req.user!));
  app.post("/watch/settings", async (req) => {
    if (req.user!.role !== "admin") throw new AppError("FORBIDDEN");
    const data = z.object({ revision: idSchema.nullable(), rules: watchRules }).parse(req.body);
    return db.transaction(
      (tx) => {
        if (settings(tx).revision !== data.revision) throw conflict();
        const row = { id: 1, revision: uuidv7(), payload: JSON.stringify(data.rules) };
        tx.insert(watchSettings)
          .values(row)
          .onConflictDoUpdate({ target: watchSettings.id, set: row })
          .run();
        audit(tx, req.user!.id, "watch.settings", "club", row.revision, data.rules);
        return board(tx, req.user!);
      },
      { behavior: "immediate" },
    );
  });
  app.post("/watch/contact", async (req) => {
    const input = followInput.parse(req.body);
    return db.transaction(
      (tx) => {
        const current = board(tx, req.user!);
        const item = current.items.find(
          (r) =>
            r.swimmerId === input.swimmerId &&
            r.groupId === input.groupId &&
            r.seasonId === input.seasonId,
        );
        if (!item) throw new AppError("NOT_FOUND");
        requireTeam(tx, req.user!, input.groupId); // the « club » right only reads
        if (item.revision !== input.revision || item.lastAbsence !== input.lastAbsence)
          throw conflict();
        if (
          ((input.state === "contacted" || input.state === "unanswered") && !input.contacted) ||
          (input.contacted && input.contacted > current.today) ||
          (input.nextDate && input.contacted && input.nextDate < input.contacted)
        )
          throw new AppError("VALIDATION_ERROR", "Vérifie les dates de contact et de relance.");
        const row = {
          ...input,
          revision: uuidv7(),
          nextDate: input.state === "closed" ? null : input.nextDate,
          updatedAt: new Date().toISOString(),
        };
        tx.insert(watchContacts)
          .values(row)
          .onConflictDoUpdate({
            target: [watchContacts.swimmerId, watchContacts.groupId, watchContacts.seasonId],
            set: row,
          })
          .run();
        audit(tx, req.user!.id, "watch.contact", "swimmer", row.swimmerId, {
          groupId: row.groupId,
          state: row.state,
        });
        return board(tx, req.user!);
      },
      { behavior: "immediate" },
    );
  });
}
