// Closure ideas for the office: nothing closes until someone saves the closure.
import { addDays } from "./dates.js";

export const SCHOOL_ZONES = ["A", "B", "C"] as const;
export type SchoolZone = (typeof SCHOOL_ZONES)[number];
export type ClosureIdea = { reason: string; startDate: string; endDate: string };

/** Easter Sunday, Gregorian calendar (Meeus/Jones/Butcher). */
function easter(y: number) {
  const a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451),
    n = h + l - 7 * m + 114;
  const two = (v: number) => String(v).padStart(2, "0");
  return `${y}-${two(Math.floor(n / 31))}-${two((n % 31) + 1)}`;
}

/** The 11 French public holidays. shortcut: no Alsace-Moselle nor overseas days, add them if a club asks. */
export function publicHolidays(year: number): ClosureIdea[] {
  const sunday = easter(year);
  const days: [string, string][] = [
    [`${year}-01-01`, "Jour de l’an"],
    [addDays(sunday, 1), "Lundi de Pâques"],
    [`${year}-05-01`, "Fête du Travail"],
    [`${year}-05-08`, "Victoire 1945"],
    [addDays(sunday, 39), "Ascension"],
    [addDays(sunday, 50), "Lundi de Pentecôte"],
    [`${year}-07-14`, "Fête nationale"],
    [`${year}-08-15`, "Assomption"],
    [`${year}-11-01`, "Toussaint"],
    [`${year}-11-11`, "Armistice 1918"],
    [`${year}-12-25`, "Noël"],
  ];
  return days.map(([date, name]) => ({
    reason: "Jour férié · " + name,
    startDate: date,
    endDate: date,
  }));
}

// Mainland, without Corsica. First day off and day classes resume, as published by the ministry:
// arrêtés of 22/10/2025 (2026-2027) and 21/07/2026 (2027-2028).
// shortcut: known up to May 2028, add the next school year once its arrêté is published.
const BREAKS: [name: string, zones: string, from: string, resume: string][] = [
  ["Vacances de Noël", "ABC", "2026-12-19", "2027-01-04"],
  ["Vacances d’hiver", "A", "2027-02-13", "2027-03-01"],
  ["Vacances d’hiver", "B", "2027-02-20", "2027-03-08"],
  ["Vacances d’hiver", "C", "2027-02-06", "2027-02-22"],
  ["Vacances de printemps", "A", "2027-04-10", "2027-04-26"],
  ["Vacances de printemps", "B", "2027-04-17", "2027-05-03"],
  ["Vacances de printemps", "C", "2027-04-03", "2027-04-19"],
  ["Pont de l’Ascension", "ABC", "2027-05-07", "2027-05-08"],
  ["Vacances d’été", "ABC", "2027-07-03", "2027-09-02"],
  ["Vacances de la Toussaint", "ABC", "2027-10-23", "2027-11-08"],
  ["Vacances de Noël", "ABC", "2027-12-18", "2028-01-03"],
  ["Vacances d’hiver", "A", "2028-02-19", "2028-03-06"],
  ["Vacances d’hiver", "B", "2028-02-05", "2028-02-21"],
  ["Vacances d’hiver", "C", "2028-02-12", "2028-02-28"],
  ["Vacances de printemps", "A", "2028-04-22", "2028-05-09"],
  ["Vacances de printemps", "B", "2028-04-08", "2028-04-24"],
  ["Vacances de printemps", "C", "2028-04-15", "2028-05-02"],
  ["Pont de l’Ascension", "ABC", "2028-05-26", "2028-05-28"],
];
/** School breaks are unknown after this day. */
export const SCHOOL_CALENDAR_END = "2028-05-28";

/** Coming year, soonest first, without what a club-wide all-day closure already covers. */
export function closureIdeas(
  today: string,
  zone: SchoolZone | "",
  closures: readonly (Omit<ClosureIdea, "reason"> & {
    location: string;
    startTime: string;
    endTime: string;
  })[] = [],
): ClosureIdea[] {
  const year = Number(today.slice(0, 4));
  return [
    ...publicHolidays(year),
    ...publicHolidays(year + 1),
    ...BREAKS.filter(([, zones]) => zone && zones.includes(zone)).map(
      ([reason, , startDate, resume]) => ({ reason, startDate, endDate: addDays(resume, -1) }),
    ),
  ]
    .filter(
      (i) =>
        i.endDate >= today &&
        i.startDate <= addDays(today, 365) &&
        !closures.some(
          (c) =>
            !c.location &&
            c.startTime === "00:00" &&
            c.endTime === "24:00" &&
            c.startDate <= i.startDate &&
            i.endDate <= c.endDate,
        ),
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}
