import { formatDateFr, validReportRange } from "@aquapresence/shared";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { PERIOD_KINDS, rangeOf, step, type Period, type PeriodKind } from "./period";

const fr = (d: string) => formatDateFr(`${d}T12:00:00Z`);

/** Period kind + previous/next arrows (or two dates for « Personnalisé »). Shared by Historique and Exports. */
export function PeriodPicker({ value, onChange }: { value: Period; onChange(p: Period): void }) {
  const range = rangeOf(value);
  const arrow =
    "inline-flex size-12 shrink-0 items-center justify-center rounded-xl border-2 border-line text-xl font-bold";
  return (
    <div className="space-y-3">
      <Select
        label="Période"
        value={value.kind}
        onChange={(e) => onChange({ ...value, kind: e.target.value as PeriodKind })}
      >
        {PERIOD_KINDS.map((k) => (
          <option key={k.id} value={k.id}>
            {k.label}
          </option>
        ))}
      </Select>
      {value.kind === "custom" ? (
        <div className="grid grid-cols-2 gap-3">
          {(["from", "to"] as const).map((k) => (
            <Input
              key={k}
              type="date"
              label={k === "from" ? "Du" : "Au"}
              value={value.custom[k]}
              error={
                k === "to" && !validReportRange(range)
                  ? "Vérifie les dates. La période est limitée à cinq ans."
                  : null
              }
              onChange={(e) =>
                e.target.value &&
                onChange({ ...value, custom: { ...value.custom, [k]: e.target.value } })
              }
            />
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={arrow}
            aria-label="Période précédente"
            onClick={() => onChange(step(value, -1))}
          >
            ‹
          </button>
          <div className="min-w-0 flex-1 text-center font-semibold">
            {range.from === range.to ? fr(range.from) : `${fr(range.from)} – ${fr(range.to)}`}
          </div>
          <button
            type="button"
            className={arrow}
            aria-label="Période suivante"
            onClick={() => onChange(step(value, 1))}
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}
