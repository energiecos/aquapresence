// xlsx / csv exports (SPEC §10). One set of tables, rendered either way; numbers come from services/stats.ts.
import { dayFr, callLabel, type ExportsQuery } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import type { Db } from "../db/index.js";
import { attendance, groups, sessions, swimmers, users } from "../db/schema.js";
import { coachStats, groupStats, liveIn, rate, swimmerStats, type StatFilter } from "./stats.js";

type Cell = string | number | null;

export interface Table {
  name: string;
  header: string[];
  rows: Cell[][];
  /** Column indexes holding a 0–1 rate: "83,3" in csv, a real percentage in xlsx. */
  percent?: number[];
  /** Matrix: P/A/E/R cells, frozen name columns, conditional colours. */
  matrix?: boolean;
}

const LETTER = { present: "P", absent: "A", excuse: "E", retard: "R" } as const;
const LABEL = { present: "Présent", absent: "Absent", excuse: "Excusé", retard: "Retard" } as const;

/** "YYYY-MM-DD" → "JJ/MM/AAAA" (a calendar day: no timezone to convert). */
const initials = (name: string | null) =>
  name
    ? name
        .split(/[\s-]+/)
        .filter(Boolean)
        .map((w) => w[0]!.toUpperCase())
        .slice(0, 3)
        .join("")
    : "–";

export function buildTables(db: Db, f: StatFilter, includeMatrix = true) {
  const marks = db
    .select({
      sessionId: sessions.id,
      callStatus: sessions.status,
      date: sessions.date,
      startTime: sessions.startTime,
      endTime: sessions.endTime,
      groupId: sessions.groupId,
      groupName: groups.name,
      coachName: users.displayName,
      swimmerId: swimmers.id,
      firstName: swimmers.firstName,
      lastName: swimmers.lastName,
      status: attendance.status,
      comment: attendance.comment,
    })
    .from(attendance)
    .innerJoin(sessions, eq(sessions.id, attendance.sessionId))
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(swimmers, eq(swimmers.id, attendance.swimmerId))
    .leftJoin(users, eq(users.id, sessions.coachId))
    .where(liveIn(f))
    .orderBy(
      sessions.date,
      sessions.startTime,
      groups.name,
      sessions.id,
      swimmers.lastName,
      swimmers.firstName,
    )
    .all();

  const preview = marks.some((m) => m.callStatus !== "done");
  const provisionalLabel = (m: (typeof marks)[number]) =>
    callLabel({ ...m, status: m.callStatus }, 1);
  const detail: Table = {
    name: "Détail",
    header: [
      "Date",
      "Horaire",
      "Groupe",
      "Entraîneur responsable",
      "Nom",
      "Prénom",
      "Statut",
      "Commentaire",
      ...(preview ? ["État de l’appel"] : []),
    ],
    rows: marks.map((m) => [
      dayFr(m.date),
      `${m.startTime}–${m.endTime}`,
      m.groupName,
      m.coachName,
      m.lastName,
      m.firstName,
      LABEL[m.status],
      m.comment,
      ...(preview ? [provisionalLabel(m)] : []),
    ]),
  };

  // Matrix: one column per roll-called session (date order), one row per swimmer.
  const columns = includeMatrix ? [...new Map(marks.map((m) => [m.sessionId, m])).values()] : [];
  const columnGroups = new Set(columns.map((c) => c.groupId));
  const marked = new Map(marks.map((m) => [m.swimmerId, m.groupName]));
  const letters = new Map(
    (includeMatrix ? marks : []).map((m) => [`${m.sessionId}|${m.swimmerId}`, LETTER[m.status]]),
  );
  const people = !includeMatrix
    ? []
    : db
        .select({
          id: swimmers.id,
          groupId: swimmers.groupId,
          groupName: groups.name,
          firstName: swimmers.firstName,
          lastName: swimmers.lastName,
          archived: swimmers.archived,
        })
        .from(swimmers)
        .innerJoin(groups, eq(groups.id, swimmers.groupId))
        .orderBy(groups.name, swimmers.lastName, swimmers.firstName)
        .all()
        .filter((s) => marked.has(s.id) || (!s.archived && columnGroups.has(s.groupId)));
  const matrix: Table = {
    name: "Matrice",
    matrix: true,
    header: [
      "Groupe",
      "Nom",
      "Prénom",
      ...columns.map((c) =>
        [
          dayFr(c.date),
          `${c.startTime} ${c.groupName}`,
          initials(c.coachName),
          ...(c.callStatus === "done" ? [] : [provisionalLabel(c)]),
        ].join("\n"),
      ),
    ],
    rows: people.map((p) => [
      f.groupIds && !f.groupIds.includes(p.groupId) ? marked.get(p.id)! : p.groupName,
      p.lastName,
      p.firstName,
      ...columns.map((c) => letters.get(`${c.sessionId}|${p.id}`) ?? null),
    ]),
  };

  const byGroup = groupStats(db, f);
  const total = byGroup.reduce(
    (t, g) => ({
      sessions: t.sessions + g.sessions,
      rollCalls: t.rollCalls + g.rollCalls,
      marks: t.marks + g.marks,
      present: t.present + g.present,
      absent: t.absent + g.absent,
      excuse: t.excuse + g.excuse,
      retard: t.retard + g.retard,
    }),
    { sessions: 0, rollCalls: 0, marks: 0, present: 0, absent: 0, excuse: 0, retard: 0 },
  );
  const summaryRow = (label: string, g: typeof total) => [
    label,
    g.sessions,
    g.rollCalls,
    g.marks,
    g.present,
    g.absent,
    g.excuse,
    g.retard,
    rate(g.present, g.retard, g.marks),
  ];
  const summary: Table = {
    name: "Synthèse",
    header: [
      "Groupe",
      "Séances",
      preview ? "Appels terminés (hors provisoires)" : "Appels faits",
      "Marques",
      "Présent",
      "Absent",
      "Excusé",
      "Retard",
      "Taux de présence",
    ],
    percent: [8],
    rows: byGroup.length
      ? [...byGroup.map((g) => summaryRow(g.groupName, g)), summaryRow("Total", total)]
      : [],
  };

  const bySwimmer: Table = {
    name: "Par nageur",
    header: [
      "Groupe",
      "Nom",
      "Prénom",
      "Séances",
      "Présent",
      "Absent",
      "Excusé",
      "Retard",
      "Taux de présence",
    ],
    percent: [8],
    rows: swimmerStats(db, f).map((s) => [
      s.groupName,
      s.lastName,
      s.firstName,
      s.sessions,
      s.present,
      s.absent,
      s.excuse,
      s.retard,
      s.rate,
    ]),
  };

  const byCoach: Table = {
    name: "Par entraîneur",
    header: ["Entraîneur", "Séances encadrées", "Appels faits", "Appels non faits", "Groupes"],
    rows: coachStats(db, f).map((c) => [
      c.displayName,
      c.sessions,
      c.rollCallsDone,
      c.rollCallsMissing,
      c.groups.map((g) => g.name).join(", "),
    ]),
  };

  return { summary, bySwimmer, byCoach, matrix, detail };
}

// --- csv ---

/** A text cell starting like a formula is neutralised (spreadsheet formula injection). */
const csvText = (s: string) => {
  const safe = /^(?:[\t\r\n]|[\s\uFEFF]*[=+\-@＝＋－＠])/.test(s) ? `'${s}` : s;
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** UTF-8 with BOM, `;` separator, CRLF, rates as "83,3" (Excel FR). */
export function renderCsv(t: Table): Buffer {
  const pct = new Set(t.percent);
  const cell = (c: Cell, i: number) =>
    c === null
      ? ""
      : typeof c === "number"
        ? pct.has(i)
          ? (c * 100).toFixed(1).replace(".", ",")
          : String(c)
        : csvText(c);
  const header = t.header.map((h, i) =>
    csvText(`${h.replace(/\n/g, " ")}${pct.has(i) ? " (%)" : ""}`),
  );
  const lines = [header, ...t.rows.map((r) => r.map(cell))].map((l) => l.join(";"));
  return Buffer.from(`\uFEFF${lines.join("\r\n")}\r\n`, "utf8");
}

// --- xlsx ---

const FILLS = { P: "FFC6EFCE", A: "FFFFC7CE", E: "FFFFEB9C", R: "FFFFD9A8" } as const;

export async function renderXlsx(tables: Table[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const t of tables) {
    const ws = wb.addWorksheet(t.name);
    const head = ws.addRow(t.header);
    head.font = { bold: true };
    head.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9E7F5" } };
    if (t.matrix) head.height = 48;
    for (const r of t.rows) {
      const row = ws.addRow(r);
      t.percent?.forEach((i) => (row.getCell(i + 1).numFmt = "0.0%"));
      if (t.matrix) row.eachCell((c, n) => n > 3 && (c.alignment = { horizontal: "center" }));
    }
    t.header.forEach((h, i) => {
      const longest = Math.max(
        ...h.split("\n").map((l) => l.length),
        t.rows.reduce((max, r) => Math.max(max, String(r[i] ?? "").length), 0),
      );
      ws.getColumn(i + 1).width = t.matrix && i >= 3 ? 14 : Math.min(40, longest + 2);
    });
    ws.views = [{ state: "frozen", ySplit: 1, ...(t.matrix ? { xSplit: 3 } : {}) }];
    if (t.matrix && t.header.length > 3) {
      const ref = `D2:${ws.getColumn(t.header.length).letter}${Math.max(t.rows.length + 1, 2)}`;
      ws.addConditionalFormatting({
        ref,
        rules: (Object.keys(FILLS) as (keyof typeof FILLS)[]).map((letter, i) => ({
          type: "cellIs" as const,
          operator: "equal" as const,
          formulae: [`"${letter}"`],
          priority: i + 1,
          style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: FILLS[letter] } } },
        })),
      });
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// --- file names ---

/** Readable file-name part: keeps letters (accents included), drops separators and control chars. */
export const fileSafe = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[\p{C}\\/:*?"<>|\s]+/gu, "_")
    .replace(/^[._]+/, "")
    .slice(0, 60) || "_";

/** ASCII `filename` fallback + RFC 5987 `filename*` (UTF-8, percent-encoded). */
export function contentDisposition(name: string): string {
  const ascii = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\x20-\x7e]|["\\%;]/g, "_");
  const star = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${star}`;
}

/** One group → its name; else one coach → their name; else "club". */
function scopeName(db: Db, f: StatFilter): string {
  if (f.groupIds?.length === 1) {
    const g = db.select({ n: groups.name }).from(groups).where(eq(groups.id, f.groupIds[0]!)).get();
    if (g) return fileSafe(g.n);
  } else if (!f.groupIds?.length && f.coachIds?.length === 1) {
    const u = db
      .select({ n: users.displayName })
      .from(users)
      .where(eq(users.id, f.coachIds[0]!))
      .get();
    if (u) return fileSafe(u.n);
  }
  return "club";
}

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const CSV_TYPE = "text/csv; charset=utf-8";

export async function buildExport(db: Db, q: ExportsQuery) {
  const f: StatFilter = { from: q.from, to: q.to, groupIds: q.groupIds, coachIds: q.coachIds };
  const t = buildTables(db, f, q.format === "xlsx" || q.layout === "matrix");
  const base = `presences_${scopeName(db, f)}_${q.from}_${q.to}`;
  if (q.format === "xlsx") {
    const body = await renderXlsx([t.summary, t.bySwimmer, t.byCoach, t.matrix, t.detail]);
    return { name: `${base}.xlsx`, type: XLSX_TYPE, body };
  }
  return { name: `${base}.csv`, type: CSV_TYPE, body: renderCsv(t[q.layout]) };
}
