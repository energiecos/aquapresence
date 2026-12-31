import type { PlanningSession } from "@aquapresence/shared";
import { describe, expect, it } from "vitest";
import { dayLabel, pct, planningGrid, slotPatch, type SlotForm } from "./lib";

const session = (o: Partial<PlanningSession>) =>
  ({
    id: "s",
    groupId: "g1",
    groupName: "Poissons",
    groupColor: "#000000",
    date: "2026-12-14",
    status: "planned",
    coachId: null,
    ...o,
  }) as PlanningSession;

describe("planningGrid", () => {
  const days = ["2026-12-14", "2026-12-15"];
  const sessions = [
    session({ id: "a", coachId: "c1" }),
    session({ id: "b", date: "2026-12-15" }),
    session({ id: "c", groupId: "g2", groupName: "Anguilles", coachId: "c1" }),
    session({ id: "d", status: "cancelled", date: "2026-12-15" }),
    session({ id: "f", status: "cancelled", facilityClosed: true }), // closed place: hidden
    session({ id: "e", date: "2026-12-20" }), // outside the week
  ];

  it("puts sessions in their group row and day column, sorted by group name", () => {
    const rows = planningGrid(sessions, days, false);
    expect(rows.map((r) => r.name)).toEqual(["Anguilles", "Poissons"]);
    expect(rows[1]!.days.map((d) => d.map((s) => s.id))).toEqual([["a"], ["b", "d"]]);
  });

  it("'sans responsable' keeps only live sessions without coach and drops empty groups", () => {
    const rows = planningGrid(sessions, days, true);
    expect(rows.map((r) => r.name)).toEqual(["Poissons"]);
    expect(rows[0]!.days.flat().map((s) => s.id)).toEqual(["b"]);
  });
});

describe("slotPatch", () => {
  const from: SlotForm = {
    weekday: 2,
    startTime: "18:00",
    endTime: "19:00",
    location: "Bassin A",
    defaultCoachId: "c1",
    coachLocked: true,
    active: true,
  };

  it("sends only what changed (never the coach when only the time moved)", () => {
    expect(slotPatch(from, { ...from, startTime: "18:30" }, true)).toEqual({
      startTime: "18:30",
      applyToFuture: true,
    });
  });

  it("clears an emptied location / coach with null and trims", () => {
    expect(slotPatch(from, { ...from, location: "  ", defaultCoachId: "" }, false)).toEqual({
      location: null,
      defaultCoachId: null,
      applyToFuture: false,
    });
    expect(slotPatch(from, { ...from, location: " Bassin A " }, false)).toEqual({
      applyToFuture: false,
    });
  });
});

describe("labels", () => {
  it("formats days and rates", () => {
    expect(dayLabel("2026-12-17")).toBe("Jeu. 17/12");
    expect(pct(0.8137)).toBe("81 %");
    expect(pct(null)).toBe("—");
  });
});
