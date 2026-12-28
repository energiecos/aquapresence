import { describe, expect, it } from "vitest";
import {
  addDays,
  calendarYearRange,
  formatDateFr,
  formatDateTimeFr,
  isoWeek,
  isoWeekKey,
  isoWeekday,
  monthRange,
  parseDateFr,
  parisToUtcIso,
  seasonOf,
  toParisDate,
  toParisTime,
  weekRange,
} from "./dates.js";

describe("season (1 Sept → 31 Aug)", () => {
  it("31 Aug closes the season, 1 Sept opens the next one", () => {
    expect(seasonOf("2026-08-31")).toEqual({
      label: "2025-2026",
      from: "2025-09-01",
      to: "2026-08-31",
    });
    expect(seasonOf("2026-09-01")).toEqual({
      label: "2026-2027",
      from: "2026-09-01",
      to: "2027-08-31",
    });
  });
  it("a January date belongs to the season that started the previous September", () => {
    expect(seasonOf("2027-01-15").label).toBe("2026-2027");
    expect(seasonOf("2026-12-31").label).toBe("2026-2027");
  });
});

describe("ISO week", () => {
  it("week 53 exists in 2026 and spills over 1 Jan 2027", () => {
    expect(isoWeek("2026-12-31")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2027-01-01")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2027-01-03")).toEqual({ year: 2026, week: 53 });
    expect(isoWeekKey("2027-01-04")).toBe("2027-W01");
  });
  it("early January can belong to the previous ISO year; late December to the next", () => {
    expect(isoWeek("2021-01-01")).toEqual({ year: 2020, week: 53 });
    expect(isoWeek("2024-12-30")).toEqual({ year: 2025, week: 1 });
  });
  it("weekday is 1 (Mon) … 7 (Sun) and weekRange spans Monday → Sunday", () => {
    expect(isoWeekday("2026-12-17")).toBe(4); // Thursday
    expect(isoWeekday("2026-12-20")).toBe(7);
    expect(weekRange("2026-12-31")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  });
});

describe("month and year ranges", () => {
  it("month ends handle leap years", () => {
    expect(monthRange("2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthRange("2027-02-10").to).toBe("2027-02-28");
    expect(monthRange("2026-12-05").to).toBe("2026-12-31");
  });
  it("addDays crosses month and year boundaries; calendar year range", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(calendarYearRange(2027)).toEqual({ from: "2027-01-01", to: "2027-12-31" });
  });
});

describe("Europe/Paris conversions and DST", () => {
  it("winter = UTC+1, summer = UTC+2", () => {
    expect(parisToUtcIso("2026-01-15", "18:30")).toBe("2026-01-15T17:30:00.000Z");
    expect(parisToUtcIso("2026-07-15", "18:30")).toBe("2026-07-15T16:30:00.000Z");
  });
  it("spring forward (Sun 29 Mar 2026): the offset changes during the day", () => {
    expect(parisToUtcIso("2026-03-28", "12:00")).toBe("2026-03-28T11:00:00.000Z");
    expect(parisToUtcIso("2026-03-29", "12:00")).toBe("2026-03-29T10:00:00.000Z");
    expect(parisToUtcIso("2026-03-29", "01:30")).toBe("2026-03-29T00:30:00.000Z");
    expect(parisToUtcIso("2026-03-29", "03:30")).toBe("2026-03-29T01:30:00.000Z");
  });
  it("fall back (Sun 25 Oct 2026)", () => {
    expect(parisToUtcIso("2026-10-24", "12:00")).toBe("2026-10-24T10:00:00.000Z");
    expect(parisToUtcIso("2026-10-25", "12:00")).toBe("2026-10-25T11:00:00.000Z");
  });
  it("UTC late evening is already the next Paris day", () => {
    expect(toParisDate("2026-03-28T23:30:00Z")).toBe("2026-03-29"); // 00:30 CET
    expect(toParisDate("2026-03-29T21:30:00Z")).toBe("2026-03-29"); // 23:30 CEST
    expect(toParisDate("2026-03-29T22:30:00Z")).toBe("2026-03-30"); // 00:30 CEST
    expect(toParisTime("2026-07-15T16:30:00Z")).toBe("18:30");
  });
  it("round-trips Paris wall time through UTC", () => {
    for (const [d, h] of [
      ["2026-03-29", "09:15"],
      ["2026-10-25", "09:15"],
      ["2027-01-01", "00:00"],
    ] as const) {
      const iso = parisToUtcIso(d, h);
      expect([toParisDate(iso), toParisTime(iso)]).toEqual([d, h]);
    }
  });
});

describe("fr-FR formatting", () => {
  it("formats Paris dates as JJ/MM/AAAA", () => {
    expect(formatDateFr("2026-12-31T23:30:00Z")).toBe("01/01/2027");
    expect(formatDateTimeFr("2026-07-15T16:30:00Z")).toBe("15/07/2026 18:30");
  });
  it("parses JJ/MM/AAAA and rejects invalid dates", () => {
    expect(parseDateFr("05/09/2026")).toBe("2026-09-05");
    expect(parseDateFr("31/02/2026")).toBeNull();
    expect(parseDateFr("01/13/2026")).toBeNull();
    expect(parseDateFr("2026-09-05")).toBeNull();
  });
});
