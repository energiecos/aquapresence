import {
  addDays,
  calendarYearRange,
  monthRange,
  seasonOf,
  weekRange,
  type DateRange,
} from "@aquapresence/shared";

export const PERIOD_KINDS = [
  { id: "day", label: "Séance (un jour)" },
  { id: "week", label: "Semaine" },
  { id: "fortnight", label: "Quinzaine" },
  { id: "month", label: "Mois" },
  { id: "bimonth", label: "Deux mois" },
  { id: "quarter", label: "Trimestre" },
  { id: "halfyear", label: "Semestre" },
  { id: "season", label: "Saison" },
  { id: "year", label: "Année civile" },
  { id: "custom", label: "Personnalisé" },
] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number]["id"];

export type Period = { kind: PeriodKind; ref: string; custom: DateRange };

/** The days a period covers; `ref` is any day inside it (custom ignores it). */
export function rangeOf({ kind, ref, custom }: Period): DateRange {
  switch (kind) {
    case "day":
      return { from: ref, to: ref };
    case "week":
      return weekRange(ref);
    case "fortnight": {
      const month = monthRange(ref);
      return Number(ref.slice(-2)) <= 15
        ? { from: month.from, to: addDays(month.from, 14) }
        : { from: addDays(month.from, 15), to: month.to };
    }
    case "bimonth":
    case "quarter":
    case "halfyear": {
      const span = { bimonth: 2, quarter: 3, halfyear: 6 }[kind];
      const start = 1 + span * Math.floor((Number(ref.slice(5, 7)) - 1) / span);
      const first = (m: number) => ref.slice(0, 5) + String(m).padStart(2, "0") + "-01";
      return { from: first(start), to: monthRange(first(start + span - 1)).to };
    }
    case "month":
      return monthRange(ref);
    case "season": {
      const { from, to } = seasonOf(ref);
      return { from, to };
    }
    case "year":
      return calendarYearRange(Number(ref.slice(0, 4)));
    case "custom":
      return custom;
  }
}

/** The previous (-1) or next (+1) period of the same kind. */
export function step(p: Period, dir: -1 | 1): Period {
  const r = rangeOf(p);
  return { ...p, ref: dir < 0 ? addDays(r.from, -1) : addDays(r.to, 1) };
}
