import { requiresMfa, toUser } from "./auth.js";
import { createHash, randomBytes } from "node:crypto";
import { addDays, isoWeekday, isClosed, parisToUtcIso } from "@aquapresence/shared";
import { and, eq, gte, lte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { calendarFeeds, users, slots, groups, sessions, seasons, closures } from "../db/schema.js";
import { AppError } from "../errors.js";
import { requireAuth } from "../plugins/auth.js";
import { audit } from "./audit.js";
import { readDirectory } from "./venues.js";
import { activeUserIds, slotAssignment, parisNow } from "./sessionFactory.js";

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const utc = (iso: string) =>
  new Date(iso)
    .toISOString()
    .replaceAll(/[-:]/g, "")
    .replace(".000Z", "Z")
    .replace(/\.\d+Z$/, "Z");
const escapeText = (s: string) =>
  s
    .replaceAll("\\", "\\\\")
    .replace(/\r\n?|\n/g, "\\n")
    .replace(/[,;]/g, (x) => "\\" + x)
    .replace(/\p{Cc}/gu, " ");
function fold(s: string) {
  let line = "",
    bytes = 0;
  for (const c of s) {
    const n = Buffer.byteLength(c);
    if (bytes + n > 75) {
      line += "\r\n ";
      bytes = 1;
    }
    line += c;
    bytes += n;
  }
  return line;
}
type Owner = { id: string; role: string };
type Entry = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string | null;
  cancelled: boolean;
  done?: boolean;
  closed?: boolean;
  name: string;
  updatedAt: string;
};
export function calendarEvents(db: Db, user: Owner, today = parisNow().date, horizon = 90) {
  const result: Entry[] = [];
  const from = addDays(today, -7),
    to = addDays(today, horizon);
  const directory = readDirectory(db).venues,
    periods = db.select().from(closures).all();
  const team = db
    .select()
    .from(groups)
    .all()
    .filter((g) => user.role === "admin" || g.coachIds.includes(user.id));
  const visible = new Map(team.map((g) => [g.id, g]));
  const actual = db
    .select()
    .from(sessions)
    .where(and(gte(sessions.date, from), lte(sessions.date, to)))
    .all();
  const known = new Set<string>();
  const active = db.select().from(seasons).where(eq(seasons.status, "active")).all();
  for (const s of actual) {
    const id = s.slotId ? s.slotId + "-" + s.date : s.id;
    known.add(id);
    const group = visible.get(s.groupId);
    if (!group || s.coachId !== user.id) continue;
    const closed = s.facilityClosed || (s.status !== "done" && isClosed(periods, s, directory));
    result.push({
      id,
      done: s.status === "done",
      closed: !s.deletedAt && closed,
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      location: s.location,
      name: group.name,
      updatedAt: s.updatedAt,
      cancelled:
        !!s.deletedAt ||
        s.status === "cancelled" ||
        closed ||
        (s.status !== "done" && group.archived),
    });
  }
  const ids = activeUserIds(db);
  for (const slot of db.select().from(slots).where(eq(slots.active, true)).all()) {
    const group = visible.get(slot.groupId);
    if (!group || group.archived || slotAssignment(slot, ids, group.coachIds).coachId !== user.id)
      continue;
    for (
      let date = addDays(today, (slot.weekday - isoWeekday(today) + 7) % 7);
      date <= to;
      date = addDays(date, 7)
    ) {
      const id = slot.id + "-" + date;
      if (known.has(id) || !active.some((s) => s.startDate <= date && date <= s.endDate)) continue;
      const closed = isClosed(periods, { ...slot, date }, directory);
      result.push({
        id,
        closed,
        date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        location: slot.location,
        name: group.name,
        updatedAt: slot.updatedAt,
        cancelled: closed,
      });
    }
  }
  return result.sort((a, b) =>
    (a.date + a.startTime + a.id).localeCompare(b.date + b.startTime + b.id),
  );
}
export function renderCalendar(events: Entry[], now = new Date()) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AquaPresence//Planning personnel//FR",
    "CALSCALE:GREGORIAN",
    "X-WR-CALNAME:AquaPresence",
    "X-WR-TIMEZONE:Europe/Paris",
  ];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + digest(e.id) + "@aquapresence.local",
      "DTSTAMP:" + utc(now.toISOString()),
      "LAST-MODIFIED:" + utc(e.updatedAt),
      "DTSTART:" + utc(parisToUtcIso(e.date, e.startTime)),
      "DTEND:" + utc(parisToUtcIso(e.date, e.endTime)),
      "CLASS:PRIVATE",
      "SUMMARY:" + escapeText(e.cancelled ? "Séance annulée" : "Entraînement · " + e.name),
      "STATUS:" + (e.cancelled ? "CANCELLED" : "CONFIRMED"),
    );
    if (!e.cancelled && e.location) lines.push("LOCATION:" + escapeText(e.location));
    lines.push("END:VEVENT");
  }
  return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
}
export function registerPersonalCalendar(app: FastifyInstance) {
  const db = app.db;
  const limit = app.rateLimit({ max: 60, timeWindow: "1 minute" });
  const fresh = () =>
    gte(calendarFeeds.created, new Date(Date.now() - 365 * 86400000).toISOString());
  const guard = { preHandler: [requireAuth, limit] };
  app.get("/calendar", guard, async (req) => {
    const row = db
      .select({ created: calendarFeeds.created })
      .from(calendarFeeds)
      .where(and(eq(calendarFeeds.userId, req.user!.id), fresh()))
      .get();
    return { created: row?.created ?? null };
  });
  app.post("/calendar", guard, async (req) => {
    const userId = req.user!.id;
    const { action } = z.object({ action: z.enum(["subscribe", "revoke"]) }).parse(req.body);
    const token = action === "subscribe" ? randomBytes(32).toString("base64url") : null;
    const created = new Date().toISOString();
    db.transaction((tx) => {
      tx.delete(calendarFeeds).where(eq(calendarFeeds.userId, userId)).run();
      if (token)
        tx.insert(calendarFeeds)
          .values({ userId, hash: digest(token), created })
          .run();
      audit(tx, userId, "calendar." + action, "user", userId);
    });
    return { created: token ? created : null, token };
  });
  app.get("/calendar.ics", guard, async (req, reply) => {
    return reply
      .header("Content-Type", "text/calendar; charset=utf-8")
      .header("Content-Disposition", 'attachment; filename="planning.ics"')
      .send(renderCalendar(calendarEvents(db, req.user!).filter((e) => !e.cancelled)));
  });
  app.get("/calendar/feed/:token", { preHandler: limit }, async (req, reply) => {
    const { token } = req.params as { token: string };
    if (!/^[A-Za-z0-9_-]{43}\.ics$/.test(token)) throw new AppError("NOT_FOUND");
    const user = db
      .select({ account: users })
      .from(calendarFeeds)
      .innerJoin(users, eq(users.id, calendarFeeds.userId))
      .where(
        and(
          fresh(),
          eq(calendarFeeds.hash, digest(token.slice(0, -4))),
          eq(users.active, true),
          eq(users.mustChangePassword, false),
        ),
      )
      .get();
    if (!user || requiresMfa(db, toUser(user.account, db))) throw new AppError("NOT_FOUND");
    return reply
      .header("Content-Type", "text/calendar; charset=utf-8")
      .send(renderCalendar(calendarEvents(db, user.account)));
  });
}
