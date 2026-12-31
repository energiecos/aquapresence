import { describe, expect, it } from "vitest";
import { closedAllDay, closureProblem, createSeasonInput } from "./schemas";
import type { Venue } from "./venues";

describe("createSeasonInput (ACL2-7)", () => {
  it("accepts a sporting year and refuses a season longer than 400 days", () => {
    const season = (endDate: string) =>
      createSeasonInput.safeParse({ label: "S", startDate: "2026-09-01", endDate }).success;
    expect(season("2027-08-31")).toBe(true);
    expect(season("2027-10-06")).toBe(true);
    expect(season("2027-10-07")).toBe(false);
  });
});

describe("closures and one-off sessions", () => {
  const day = "2026-07-14";
  const closure = {
    startDate: day,
    endDate: day,
    startTime: "00:00",
    endTime: "24:00",
    location: "Piscine",
  };
  const session = { date: day, startTime: "10:00", endTime: "11:00", location: "Piscine" };
  const venue = (name: string, parent: string | null = null): Venue => ({
    id: name,
    name,
    kind: "site",
    parent,
    capacity: null,
    aliases: [],
    open: [{ day: 2, start: "08:00", end: "20:00" }],
  });

  it("asks for a real place while one is closed", () => {
    const problem = (o: object, known?: (string | null)[]) =>
      closureProblem([closure], { ...session, ...o }, [], known);
    expect(problem({})).toMatch(/fermé/);
    expect(problem({ location: null })).toMatch(/Précise le lieu/);
    expect(problem({ location: "piscine bis" }, ["Piscine", "Stade"])).toMatch(/lieu connu/);
    expect(problem({ location: "stade" }, ["Piscine", "Stade", null])).toBeNull();
    expect(problem({ location: "piscine bis" })).toBeNull(); // the office
    expect(problem({ location: null, date: "2026-07-15" })).toBeNull();
    expect(
      closureProblem([{ ...closure, endTime: "10:00" }], { ...session, location: null }, []),
    ).toBeNull();
  });

  it("knows a day without any open place", () => {
    const venues = [venue("Site"), venue("Piscine", "Site"), venue("Salle", "Site")];
    expect(closedAllDay([{ ...closure, location: "" }], day, [])).toBe(true);
    expect(closedAllDay([{ ...closure, location: "", endTime: "12:00" }], day, [])).toBe(false);
    expect(closedAllDay([{ ...closure, location: "" }], "2026-07-15", [])).toBe(false);
    expect(closedAllDay([closure], day, [])).toBe(false); // other places may exist
    expect(closedAllDay([closure], day, venues)).toBe(false);
    expect(closedAllDay([closure], day, venues.slice(0, 2))).toBe(true);
    expect(closedAllDay([{ ...closure, location: "Site" }], day, venues)).toBe(true);
    expect(closedAllDay([], day, venues)).toBe(false);
  });
});
