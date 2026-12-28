import { describe, expect, it } from "vitest";
import { isoWeekday } from "./dates.js";
import { closureIdeas, publicHolidays, SCHOOL_ZONES } from "./holidays.js";

const day = (year: number, name: string) =>
  publicHolidays(year).find((h) => h.reason.endsWith(name))?.startDate;

describe("closure ideas", () => {
  it("computes the moving public holidays", () => {
    expect(day(2024, "Lundi de Pâques")).toBe("2024-04-01");
    expect(day(2024, "Ascension")).toBe("2024-05-09");
    expect(day(2027, "Lundi de Pâques")).toBe("2027-03-29");
    expect(day(2027, "Ascension")).toBe("2027-05-06");
    expect(day(2027, "Lundi de Pentecôte")).toBe("2027-05-17");
    expect(day(2028, "Ascension")).toBe("2028-05-25");
    expect(day(2038, "Lundi de Pâques")).toBe("2038-04-26"); // latest possible Easter
    expect(publicHolidays(2027)).toHaveLength(11);
  });

  it("gives each zone its own breaks, the day before classes resume included", () => {
    const winter = (z: "A" | "B" | "C") =>
      closureIdeas("2027-01-10", z).find((i) => i.reason === "Vacances d’hiver");
    expect(winter("A")).toMatchObject({ startDate: "2027-02-13", endDate: "2027-02-28" });
    expect(winter("B")).toMatchObject({ startDate: "2027-02-20", endDate: "2027-03-07" });
    expect(winter("C")).toMatchObject({ startDate: "2027-02-06", endDate: "2027-02-21" });
    expect(closureIdeas("2027-01-10", "").every((i) => i.reason.startsWith("Jour férié"))).toBe(
      true,
    );
    // Every two-week break starts on a Saturday and lasts at least 16 days.
    for (const from of ["2026-12-22", "2027-09-01"])
      for (const z of SCHOOL_ZONES)
        for (const i of closureIdeas(from, z).filter((x) => x.reason.startsWith("Vacances"))) {
          expect(isoWeekday(i.startDate), i.reason).toBe(6);
          expect((Date.parse(i.endDate) - Date.parse(i.startDate)) / 864e5).toBeGreaterThan(14);
        }
  });

  it("keeps a running break, drops the past and what is already closed for the whole club", () => {
    const names = (closures?: Parameters<typeof closureIdeas>[2]) =>
      closureIdeas("2026-12-22", "B", closures).map((i) => i.reason);
    expect(names().slice(0, 3)).toEqual([
      "Vacances de Noël",
      "Jour férié · Noël",
      "Jour férié · Jour de l’an",
    ]);
    const all = {
      startDate: "2026-12-19",
      endDate: "2027-01-03",
      startTime: "00:00",
      endTime: "24:00",
      location: "",
    };
    expect(names([all])[0]).toBe("Vacances d’hiver");
    expect(names([{ ...all, location: "Bassin A" }])[0]).toBe("Vacances de Noël");
    expect(names([{ ...all, endTime: "12:00" }])[0]).toBe("Vacances de Noël");
  });
});
