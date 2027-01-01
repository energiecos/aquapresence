// History numbers computed from the local tables (J-30 → J+7). Same definitions as the server's
// services/stats.ts so a period gives the same figures wherever it is read: non-cancelled, non-deleted
// sessions; only completed ones (≥ 1 mark) count; rate = (present + retard) / …
import {
  isoWeekKey,
  registeredOn,
  type Attendance,
  type Group,
  type Session,
  type StatBucket,
  type Swimmer,
  type SwimmerStat,
} from "@aquapresence/shared";

type HistoryFilter = { from: string; to: string; groupId?: string; coachId?: string };
export type HistoryTables = {
  sessions: Session[];
  attendance: Attendance[];
  swimmers: Swimmer[];
  groups: Group[];
  coaches: { id: string; displayName: string }[];
};

/** One week of the chart; `attended` = present + retard. Built locally or from GET /stats?granularity=week. */
export type Week = {
  key: string;
  sessions: number;
  marks: number;
  attended: number;
  present: number;
  retard: number;
  absent: number;
  excuse: number;
  rate: number | null;
};

export const weekOf = (b: StatBucket): Week => ({
  key: b.key,
  sessions: b.sessions,
  marks: b.marks,
  attended: b.present + b.retard,
  present: b.present,
  retard: b.retard,
  absent: b.absent,
  excuse: b.excuse,
  rate: rateOf(b.present + b.retard, b.marks),
});

export type SessionRow = {
  id: string;
  date: string;
  startTime: string;
  groupId: string;
  groupName: string;
  groupColor: string;
  coachId: string | null;
  coachName: string | null;
  present: number; // present + retard
  endTime: string;
  status: Session["status"];
  marked: number; // swimmers called (the roll call marks everyone, absent included)
  rate: number | null; // null: roll call not done
};

export type History = {
  rows: SessionRow[]; // every live session of the period, by date
  matrix: {
    sessions: SessionRow[];
    swimmers: Swimmer[];
    status: Map<string, Attendance["status"]>;
    periods: Map<string, Swimmer>;
    groupNames: Map<string, string>;
  };
  swimmers: SwimmerStat[];
  weeks: Week[];
};

const rateOf = (present: number, total: number) => (total ? present / total : null);
export const cellKey = (swimmerId: string, sessionId: string) => `${swimmerId}|${sessionId}`;
const byName = (a: Swimmer, b: Swimmer) =>
  a.lastName.localeCompare(b.lastName, "fr") || a.firstName.localeCompare(b.firstName, "fr");

export function computeHistory(t: HistoryTables, f: HistoryFilter): History {
  const group = new Map(t.groups.map((g) => [g.id, g]));
  const coach = new Map(t.coaches.map((c) => [c.id, c.displayName]));
  const marks = new Map<string, Attendance[]>();
  for (const a of t.attendance) marks.set(a.sessionId, [...(marks.get(a.sessionId) ?? []), a]);

  const rows = t.sessions
    .filter(
      (s) =>
        !s.deletedAt &&
        s.status !== "cancelled" &&
        s.date >= f.from &&
        s.date <= f.to &&
        (!f.groupId || s.groupId === f.groupId) &&
        (!f.coachId || s.coachId === f.coachId),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
    .map((s): SessionRow => {
      const m = marks.get(s.id) ?? [];
      const present = m.filter((x) => x.status === "present" || x.status === "retard").length;
      return {
        id: s.id,
        date: s.date,
        startTime: s.startTime,
        groupId: s.groupId,
        groupName: group.get(s.groupId)?.name ?? "",
        groupColor: group.get(s.groupId)?.color ?? "#0a5bb5",
        coachId: s.coachId,
        coachName: s.coachId ? (coach.get(s.coachId) ?? null) : null,
        present,
        endTime: s.endTime,
        status: s.status,
        marked: m.length,
        rate: s.status === "done" ? rateOf(present, m.length) : null,
      };
    });
  const called = rows.filter((r) => r.marked > 0 && r.status === "done");
  const calledIds = new Set(called.map((r) => r.id));

  // Matrix: swimmers with at least one mark in the called sessions (renforts included).
  const status = new Map<string, Attendance["status"]>();
  const marked = new Set<string>();
  for (const a of t.attendance)
    if (calledIds.has(a.sessionId)) {
      status.set(cellKey(a.swimmerId, a.sessionId), a.status);
      marked.add(a.swimmerId);
    }
  const groupName = (s: Swimmer) => group.get(s.groupId)?.name ?? "";
  const matrixSwimmers = t.swimmers
    .filter((s) => marked.has(s.id))
    .sort((a, b) => groupName(a).localeCompare(groupName(b), "fr") || byName(a, b));

  const seasonsBySession = new Map(t.sessions.map((s) => [s.id, s.seasonId]));
  const swimmers = t.swimmers
    .filter(
      (s) =>
        !s.archived &&
        (!s.period ||
          marked.has(s.id) ||
          (s.period.startDate <= f.to && s.period.endDate >= f.from)) &&
        (!f.groupId || s.groupId === f.groupId),
    )
    .sort((a, b) => groupName(a).localeCompare(groupName(b), "fr") || byName(a, b))
    // Registered for some weekdays only: count where they were marked, like services/stats.ts.
    .map((s): SwimmerStat => {
      const n = { present: 0, absent: 0, excuse: 0, retard: 0 };
      let sessions = 0;
      for (const r of called)
        if (
          r.groupId === s.groupId &&
          ((!s.period?.days && registeredOn(s, r.date, seasonsBySession.get(r.id))) ||
            status.has(cellKey(s.id, r.id)))
        ) {
          sessions++;
          const st = status.get(cellKey(s.id, r.id));
          if (st) n[st]++;
        }

      return {
        swimmerId: s.id,
        firstName: s.firstName,
        lastName: s.lastName,
        groupId: s.groupId,
        groupName: groupName(s),
        sessions,
        ...n,
        rate: rateOf(n.present + n.retard, sessions),
      };
    });

  return {
    rows,
    matrix: {
      sessions: called,
      swimmers: matrixSwimmers,
      status,
      periods: new Map(t.swimmers.map((s) => [s.id, s])),
      groupNames: new Map(t.groups.map((g) => [g.id, g.name])),
    },
    swimmers,
    weeks: weeklyTotals(called, (row) => marks.get(row.id)!.map((m) => m.status)),
  };
}

function weeklyTotals(
  called: SessionRow[],
  statuses: (r: SessionRow) => (Attendance["status"] | undefined)[],
): Week[] {
  const perWeek = new Map<string, Week>();
  for (const r of called) {
    const key = isoWeekKey(r.date);
    const w = perWeek.get(key) ?? {
      key,
      sessions: 0,
      marks: 0,
      attended: 0,
      present: 0,
      absent: 0,
      retard: 0,
      excuse: 0,
      rate: null,
    };
    w.sessions++;
    for (const status of statuses(r)) {
      w.marks++;
      if (status) w[status]++;
    }
    w.attended = w.present + w.retard;
    w.rate = rateOf(w.attended, w.marks);
    perWeek.set(key, w);
  }
  return [...perWeek.values()];
}

export function personalWeeks(matrix: History["matrix"], swimmer: SwimmerStat) {
  const profile = matrix.periods.get(swimmer.swimmerId);
  return weeklyTotals(
    matrix.sessions.filter(
      (r) =>
        r.groupId === swimmer.groupId &&
        (!profile ||
          (!profile.period?.days && registeredOn(profile, r.date)) ||
          matrix.status.has(cellKey(swimmer.swimmerId, r.id))),
    ),
    (row) => [matrix.status.get(cellKey(swimmer.swimmerId, row.id))],
  );
}

/** Roll-called sessions and the overall rate of a list of weeks. */
export function summarize(weeks: Week[]) {
  const sum = (k: "sessions" | "marks" | "attended") => weeks.reduce((n, w) => n + w[k], 0);
  return { sessions: sum("sessions"), rate: rateOf(sum("attended"), sum("marks")) };
}

/** The rate of each group, from its swimmers: the same figures as the table below them. */
export function byGroup(swimmers: SwimmerStat[]) {
  const groups = new Map<string, { id: string; name: string; here: number; marks: number }>();
  for (const s of swimmers) {
    const g = groups.get(s.groupId) ?? { id: s.groupId, name: s.groupName, here: 0, marks: 0 };
    g.here += s.present + s.retard;
    g.marks += s.present + s.retard + s.absent + s.excuse;
    groups.set(s.groupId, g);
  }
  return [...groups.values()]
    .filter((g) => g.marks)
    .map(({ here, marks, ...g }) => ({ ...g, rate: here / marks }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true }));
}
