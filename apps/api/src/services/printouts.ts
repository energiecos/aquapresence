// Paper versions: the roll call of one session, the week for the notice board.
import {
  dayFr,
  ATTENDANCE_STATUSES,
  addDays,
  formatDateTimeFr,
  isAway,
  isoWeekday,
  laneText,
  weekRange,
  type AttendanceStatus,
} from "@aquapresence/shared";
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Db } from "../db/index.js";
import { attendance, enrollments, groups, swimmers, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { loadSessionForWrite, requireVisible } from "./access.js";
import { activeOn } from "./attendance.js";
import type { AuthUser } from "./auth.js";
import { fileSafe } from "./exports.js";
import { planning } from "./overview.js";
import { laneReader } from "./lanes.js";
import { newPdf } from "./pdfReport.js";

const ink = rgb(0, 0, 0),
  grey = rgb(0.35, 0.35, 0.35),
  line = rgb(0.6, 0.6, 0.6);
const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const dayName = (d: string) => DAYS[isoWeekday(d) - 1]!;
const editedOn = () => "Édité le " + formatDateTimeFr(new Date().toISOString());

/** Cuts a cleaned text into at most `max` lines of `width`; the last one ends with « … » if needed. */
function wrap(text: string, font: PDFFont, size: number, width: number, max: number) {
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
  const out: string[] = [];
  let rest = text.trim();
  while (rest && out.length < max) {
    if (fits(rest)) return [...out, rest];
    const last = out.length === max - 1;
    let n = rest.length;
    while (n > 1 && !fits(rest.slice(0, n) + (last ? "…" : ""))) n--;
    const space = rest.lastIndexOf(" ", n);
    if (!last && space > 0) n = space;
    out.push(rest.slice(0, n).trimEnd() + (last ? "…" : ""));
    rest = rest.slice(n).trimStart();
  }
  return out;
}

const COLUMNS: Record<AttendanceStatus, string> = {
  present: "Présent",
  absent: "Absent",
  excuse: "Excusé",
  retard: "Retard",
};

/** Never prints comments (possible health details) nor birth dates. */
export async function rollCallPdf(db: Db, user: AuthUser, sessionId: string) {
  const s = loadSessionForWrite(db, sessionId);
  requireVisible(db, user, s.groupId);
  const group = db.select().from(groups).where(eq(groups.id, s.groupId)).get();
  if (!group) throw new AppError("NOT_FOUND");
  const coach =
    s.coachId && db.select().from(users).where(eq(users.id, s.coachId)).get()?.displayName;
  // Same people as the call on screen: the group on that day, plus whoever already has a mark.
  const people = db
    .select({
      firstName: swimmers.firstName,
      lastName: swimmers.lastName,
      away: swimmers.away,
      status: attendance.status,
    })
    .from(swimmers)
    .leftJoin(enrollments, eq(enrollments.swimmerId, swimmers.id))
    .leftJoin(
      attendance,
      and(eq(attendance.sessionId, s.id), eq(attendance.swimmerId, swimmers.id)),
    )
    .where(
      or(
        isNotNull(attendance.swimmerId),
        and(
          eq(swimmers.groupId, s.groupId),
          eq(swimmers.archived, false),
          isNull(swimmers.deletedAt),
          activeOn(s.date, s.seasonId),
        ),
      ),
    )
    .all()
    .sort(
      (a, b) =>
        a.lastName.localeCompare(b.lastName, "fr") || a.firstName.localeCompare(b.firstName, "fr"),
    );

  const lanes = laneText(laneReader(db)(s), s);
  const { doc, body, bold, clean } = await newPdf("Feuille d’appel");
  const left = 40,
    right = 555,
    row = 21,
    columns = right - 4 * 56; // four boxes on the right
  let page!: PDFPage, y!: number;
  const text = (t: string, x: number, size: number, font = body, color = ink) =>
    page.drawText(t, { x, y, size, font, color });
  const newPage = () => {
    page = doc.addPage([595, 842]);
    y = 796;
    text(wrap(clean(group.name), bold, 18, right - left, 1)[0] ?? "", left, 18, bold);
    y -= 19;
    text(`${dayName(s.date)} ${dayFr(s.date)} · ${s.startTime} - ${s.endTime}`, left, 11);
    y -= 15;
    const where = [s.location, lanes, "Responsable : " + (coach || "à désigner")];
    for (const t of wrap(clean(where.filter(Boolean).join(" · ")), body, 11, right - left, 3)) {
      text(t, left, 11, body, grey);
      y -= 14;
    }
    y -= 10;
    text("Nageur", left, 10, bold);
    ATTENDANCE_STATUSES.forEach((k, i) => text(COLUMNS[k], columns + i * 56 + 8, 10, bold));
    y -= 6;
    page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: ink });
    y -= 15;
  };
  newPage();
  // Three empty rows for a newcomer or a trial.
  for (const p of [...people, null, null, null]) {
    if (y < 62) newPage();
    if (p)
      text(
        wrap(clean(`${p.lastName} ${p.firstName}`), body, 11, columns - left - 8, 1)[0] ?? "",
        left,
        11,
      );
    const status = p?.status ?? (p && isAway(p, s.date) ? "excuse" : undefined);
    ATTENDANCE_STATUSES.forEach((k, i) => {
      const x = columns + i * 56 + 20;
      page.drawRectangle({ x, y: y - 2, width: 12, height: 12, borderColor: ink, borderWidth: 1 });
      if (status === k) text("X", x + 2.5, 10, bold);
    });
    page.drawLine({
      start: { x: left, y: y - 6 },
      end: { x: right, y: y - 6 },
      thickness: 0.5,
      color: line,
    });
    y -= row;
  }
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const foot = `${people.length} nageur${people.length > 1 ? "s" : ""} · ${editedOn()} · À détruire une fois l’appel reporté dans l’application`;
    p.drawText(clean(foot), { x: left, y: 28, size: 8, font: body, color: grey });
    p.drawText(`${i + 1} / ${pages.length}`, { x: 530, y: 28, size: 8, font: body, color: grey });
  });
  return {
    name: `appel-${fileSafe(group.name)}-${s.date}.pdf`,
    body: Buffer.from(await doc.save()),
  };
}

export async function weekPdf(db: Db, user: AuthUser, date: string) {
  const { from, to } = weekRange(date);
  // As on screen: a session suspended by a closure is not in the planning.
  const sessions = planning(db, user, { from, to }).filter((s) => !s.facilityClosed);
  const { doc, body, bold, clean } = await newPdf("Planning de la semaine");
  const left = 28,
    width = 112,
    pad = 5,
    top = 516,
    bottom = 40;
  const pages: PDFPage[] = [];
  const pageAt = (n: number) => {
    if (pages[n]) return pages[n];
    const p = doc.addPage([842, 595]);
    pages.push(p);
    p.drawText(`Planning du ${dayFr(from)} au ${dayFr(to)}`, {
      x: left,
      y: 556,
      size: 17,
      font: bold,
    });
    for (let i = 0; i < 7; i++) {
      const day = addDays(from, i);
      const x = left + i * width;
      p.drawText(`${dayName(day)} ${dayFr(day).slice(0, 5)}`, {
        x: x + pad,
        y: top + 10,
        size: 10,
        font: bold,
      });
      p.drawRectangle({
        x,
        y: bottom,
        width,
        height: top - bottom + 26,
        borderColor: line,
        borderWidth: 0.7,
      });
    }
    p.drawLine({
      start: { x: left, y: top + 3 },
      end: { x: left + 7 * width, y: top + 3 },
      thickness: 1,
      color: ink,
    });
    return p;
  };
  pageAt(0);
  for (let i = 0; i < 7; i++) {
    let n = 0,
      y = top - 10;
    for (const s of sessions.filter((x) => x.date === addDays(from, i))) {
      const off = s.status === "cancelled";
      const part = (t: string, font: PDFFont, size: number, max: number, color = ink) =>
        wrap(clean(t), font, size, width - 2 * pad, max).map((t) => ({ t, font, size, color }));
      const lines = [
        ...part(`${s.startTime} - ${s.endTime}`, bold, 10, 1, off ? grey : ink),
        ...part(s.groupName, bold, 9, 2, off ? grey : ink),
        ...(off
          ? part("ANNULÉE", bold, 9, 1)
          : [
              ...part(s.location ?? "", body, 8, 2, grey),
              ...part(laneText(s.laneUse, s), bold, 8, 20),
              ...part(s.coachName ?? "Sans responsable", body, 8, 1),
            ]),
      ];
      const height = lines.reduce((h, l) => h + l.size + 2.5, 0) + 9;
      if (y - height < bottom) {
        n++;
        y = top - 10;
      }
      const p = pageAt(n);
      for (const l of lines) {
        p.drawText(l.t, {
          x: left + i * width + pad,
          y,
          size: l.size,
          font: l.font,
          color: l.color,
        });
        y -= l.size + 2.5;
      }
      p.drawLine({
        start: { x: left + i * width + pad, y: y + 4 },
        end: { x: left + (i + 1) * width - pad, y: y + 4 },
        thickness: 0.4,
        color: line,
      });
      y -= 9;
    }
  }
  pages.forEach((p, i) => {
    const foot = sessions.length
      ? `${editedOn()} · Le planning de l’application fait foi`
      : `${editedOn()} · Aucune séance cette semaine`;
    p.drawText(clean(foot), { x: left, y: 22, size: 8, font: body, color: grey });
    p.drawText(`${i + 1} / ${pages.length}`, { x: 790, y: 22, size: 8, font: body, color: grey });
  });
  return { name: `planning-${from}.pdf`, body: Buffer.from(await doc.save()) };
}
