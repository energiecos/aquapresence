import { formatDateFr, monthRange, validReportRange, type DateRange } from "@aquapresence/shared";
import { Icon } from "../../components/ui/Icon";
import { PERIOD_KINDS, rangeOf, step, type Period, type PeriodKind } from "./period";

const fr = (d: string) => formatDateFr(`${d}T12:00:00Z`);
/** Whole months are said as months: it must fit beside the list on a phone. */
const label = ({ from, to }: DateRange) => {
  const days = from.slice(0, 7) === to.slice(0, 7) ? [to] : [from, to];
  if (from.endsWith("-01") && to === monthRange(to).to)
    return days.map((d) => fr(d).slice(3)).join(" – ");
  return from === to ? fr(from) : `${fr(from).slice(0, 5)} – ${fr(to)}`;
};

/** Period kind, then its previous/next arrows (or two dates for « Personnalisé »). In a row of chips. */
export function PeriodPicker({ value, onChange }: { value: Period; onChange(p: Period): void }) {
  const range = rangeOf(value);
  const arrow = (dir: -1 | 1, label: string) => (
    <button
      type="button"
      className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-soft"
      aria-label={label}
      onClick={() => onChange(step(value, dir))}
    >
      <Icon name={dir < 0 ? "back" : "arrow"} className="size-4" />
    </button>
  );
  return (
    <>
      <select
        aria-label="Période"
        className="chip"
        value={value.kind}
        onChange={(e) => onChange({ ...value, kind: e.target.value as PeriodKind })}
      >
        {PERIOD_KINDS.map((k) => (
          <option key={k.id} value={k.id}>
            {k.label}
          </option>
        ))}
      </select>
      {value.kind === "custom" ? (
        <span className="flex flex-wrap items-center gap-2">
          {(["from", "to"] as const).map((k) => (
            <input
              key={k}
              type="date"
              className="chip"
              aria-label={k === "from" ? "Du" : "Au"}
              value={value.custom[k]}
              onChange={(e) =>
                e.target.value &&
                onChange({ ...value, custom: { ...value.custom, [k]: e.target.value } })
              }
            />
          ))}
          {!validReportRange(range) && (
            <span role="alert" className="text-sm font-medium text-danger">
              Vérifie les dates. La période est limitée à cinq ans.
            </span>
          )}
        </span>
      ) : (
        <span className="flex shrink-0 items-center text-sm font-semibold">
          {arrow(-1, "Période précédente")}
          {label(range)}
          {arrow(1, "Période suivante")}
        </span>
      )}
    </>
  );
}
