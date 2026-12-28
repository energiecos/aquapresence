import type { Attendance, Group, Session, Swimmer } from "@aquapresence/shared";
import { describe, expect, it } from "vitest";
import { computeHistory, personalWeeks, summarize, type HistoryTables } from "./compute";
import { rangeOf, step, type Period } from "./period";

const group = (id: string): Group =>
  ({ id, name: id.toUpperCase(), color: "#000", archived: false }) as Group;
const swimmer = (id: string, groupId: string, archived = false): Swimmer =>
  ({ id, groupId, firstName: id, lastName: id, archived }) as Swimmer;
const session = (id: string, date: string, groupId: string, coachId: string | null, extra = {}) =>
  ({
    id,
    date,
    groupId,
    coachId,
    startTime: "18:00",
    status: "done",
    deletedAt: null,
    ...extra,
  }) as Session;
const mark = (sessionId: string, swimmerId: string, status: Attendance["status"]) =>
  ({ sessionId, swimmerId, status }) as Attendance;

// Mon 2026-12-07 (W50) and Mon 2026-12-14 (W51)
const tables: HistoryTables = {
  groups: [group("g1"), group("g2")],
  coaches: [{ id: "c1", displayName: "Camille Durand" }],
  swimmers: [
    swimmer("a", "g1"),
    swimmer("b", "g1"),
    swimmer("old", "g1", true),
    swimmer("z", "g2"),
  ],
  sessions: [
    session("s1", "2026-12-07", "g1", "c1"),
    session("s2", "2026-12-14", "g1", null),
    session("s3", "2026-12-14", "g2", "c1", { status: "planned" }), // not called
    session("s4", "2026-12-14", "g1", "c1", { status: "cancelled" }),
    session("s5", "2026-12-15", "g1", "c1", { deletedAt: "2026-12-15T00:00:00Z" }),
  ],
  attendance: [
    mark("s1", "a", "present"),
    mark("s1", "b", "retard"),
    mark("s2", "a", "absent"),
    mark("s2", "b", "excuse"),
    mark("s4", "a", "present"),
  ],
};
const range = { from: "2026-12-01", to: "2026-12-31" };

describe("computeHistory", () => {
  const h = computeHistory(tables, range);

  it("ignores cancelled and deleted sessions; rate is (present + retard) / marked", () => {
    expect(h.rows.map((r) => r.id)).toEqual(["s1", "s2", "s3"]);
    expect(h.rows[0]).toMatchObject({
      present: 2,
      marked: 2,
      rate: 1,
      coachName: "Camille Durand",
    });
    expect(h.rows[1]).toMatchObject({ present: 0, marked: 2, rate: 0, coachName: null });
    expect(h.rows[2]).toMatchObject({ marked: 0, rate: null });
  });

  it("builds weekly points from called sessions only", () => {
    expect(h.weeks.map((w) => [w.key, w.rate])).toEqual([
      ["2026-W50", 1],
      ["2026-W51", 0],
    ]);
    expect(summarize(h.weeks)).toEqual({ sessions: 2, rate: 0.5 });
  });

  it("per swimmer: denominator = called sessions of the CURRENT group; archived swimmers left out", () => {
    const by = Object.fromEntries(h.swimmers.map((s) => [s.swimmerId, s]));
    expect(Object.keys(by).sort()).toEqual(["a", "b", "z"]);
    expect(by.a).toMatchObject({ sessions: 2, present: 1, absent: 1, rate: 0.5 });
    expect(by.b).toMatchObject({ sessions: 2, retard: 1, excuse: 1, rate: 0.5 });
    expect(by.z).toMatchObject({ sessions: 0, rate: null }); // its only session was never called
  });

  it("matrix: called sessions as columns, swimmers with a mark as rows", () => {
    expect(h.matrix.sessions.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(h.matrix.swimmers.map((s) => s.id)).toEqual(["a", "b"]);
    expect(h.matrix.status.get("a|s2")).toBe("absent");
  });

  it("shows individual weekly rates and status counts only for the current group", () => {
    expect(
      personalWeeks(
        h.matrix,
        h.swimmers.find((s) => s.swimmerId === "b")!,
      ),
    ).toMatchObject([
      { key: "2026-W50", rate: 1, retard: 1, marks: 1 },
      { key: "2026-W51", rate: 0, excuse: 1, marks: 1 },
    ]);
    expect(
      personalWeeks(
        h.matrix,
        h.swimmers.find((s) => s.swimmerId === "z")!,
      ),
    ).toEqual([]);
    expect(h.weeks[0]).toMatchObject({ present: 1, retard: 1, marks: 2 });
  });

  it("filters by group and coach", () => {
    expect(computeHistory(tables, { ...range, coachId: "c1" }).rows.map((r) => r.id)).toEqual([
      "s1",
      "s3",
    ]);
    expect(
      computeHistory(tables, { ...range, groupId: "g2" }).swimmers.map((s) => s.swimmerId),
    ).toEqual(["z"]);
    expect(computeHistory(tables, { from: "2026-12-14", to: "2026-12-14" }).rows).toHaveLength(2);
  });
});

describe("period", () => {
  const p = (kind: Period["kind"], ref: string): Period => ({ kind, ref, custom: range });
  it("ranges", () => {
    expect(rangeOf(p("fortnight", "2028-02-15"))).toEqual({ from: "2028-02-01", to: "2028-02-15" });
    expect(rangeOf(step(p("fortnight", "2028-02-15"), 1))).toEqual({
      from: "2028-02-16",
      to: "2028-02-29",
    });
    expect(rangeOf(p("bimonth", "2028-02-29"))).toEqual({ from: "2028-01-01", to: "2028-02-29" });
    expect(rangeOf(p("quarter", "2026-11-16"))).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(rangeOf(step(p("halfyear", "2026-12-17"), 1))).toEqual({
      from: "2027-01-01",
      to: "2027-06-30",
    });
    expect(rangeOf(p("week", "2026-12-17"))).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(rangeOf(p("month", "2026-12-17"))).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(rangeOf(p("season", "2026-12-17"))).toEqual({ from: "2026-09-01", to: "2027-08-31" });
    expect(rangeOf(p("year", "2026-12-17"))).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(rangeOf(p("day", "2026-12-17"))).toEqual({ from: "2026-12-17", to: "2026-12-17" });
  });
  it("steps to the adjacent period of the same kind", () => {
    expect(rangeOf(step(p("month", "2026-12-17"), -1))).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(rangeOf(step(p("month", "2026-12-17"), 1))).toEqual({
      from: "2027-01-01",
      to: "2027-01-31",
    });
    expect(rangeOf(step(p("week", "2026-12-17"), -1)).from).toBe("2026-12-07");
    expect(rangeOf(step(p("season", "2026-12-17"), 1)).from).toBe("2027-09-01");
  });
});

it("keeps provisional marks visible without counting them in any rate", () => {
  const t = {
    ...tables,
    sessions: tables.sessions.map((s) =>
      s.id === "s1" ? { ...s, status: "planned" as const } : s,
    ),
  };
  const h = computeHistory(t, { from: "2026-12-01", to: "2026-12-31" });
  expect(h.rows.find((r) => r.id === "s1")).toMatchObject({ rate: null, status: "planned" });
  expect(h.matrix.sessions.map((s) => s.id)).toEqual(["s2"]);
  expect(h.weeks).toHaveLength(1);
  expect(h.swimmers.find((s) => s.swimmerId === "a")?.sessions).toBe(1);
});

it("excludes earlier calls from both local attendance denominators for a late arrival", () => {
  const late = {
    ...swimmer("late", "g1"),
    period: { seasonId: "season", startDate: "2026-12-14", endDate: "2026-12-14" },
  };
  const report = computeHistory(
    {
      ...tables,
      swimmers: [...tables.swimmers, late],
      attendance: [...tables.attendance, mark("s2", "late", "present")],
    },
    range,
  );
  const row = report.swimmers.find((s) => s.swimmerId === late.id)!;
  expect(row).toMatchObject({ sessions: 1, present: 1, rate: 1 });
  expect(personalWeeks(report.matrix, row)).toHaveLength(1);
});
