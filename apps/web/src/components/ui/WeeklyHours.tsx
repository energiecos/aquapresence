import type { Proposal } from "@aquapresence/shared";
import { Button } from "./Button";
const days = ["", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const field = "mt-1 block w-full min-w-0 rounded-xl bg-surface border border-line p-2 min-h-11";
export function Windows({
  items,
  change,
}: {
  items: Proposal["open"];
  change: (next: Proposal["open"]) => void;
}) {
  return (
    <div className="space-y-2">
      {items.map((w, i) => {
        const patch = (p: Partial<typeof w>) =>
          change(items.map((a, j) => (j === i ? { ...a, ...p } : a)));
        return (
          <div key={i} className="grid items-end gap-2 grid-cols-2 sm:grid-cols-4">
            <label>
              Jour
              <select
                className={field}
                value={w.day}
                onChange={(e) => patch({ day: +e.target.value })}
              >
                {days.slice(1).map((d, j) => (
                  <option key={d} value={j + 1}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Début
              <input
                type="time"
                required
                className={field}
                value={w.start}
                onChange={(e) => patch({ start: e.target.value })}
              />
            </label>
            <label>
              Fin
              <input
                type="time"
                required
                className={field}
                value={w.end}
                onChange={(e) => patch({ end: e.target.value })}
              />
            </label>
            <Button variant="ghost" onClick={() => change(items.filter((_, j) => j !== i))}>
              Retirer
            </Button>
          </div>
        );
      })}
      <Button
        variant="secondary"
        disabled={items.length >= 28}
        onClick={() =>
          change([
            ...items,
            {
              day: ((items.at(-1)?.day ?? 0) % 7) + 1,
              start: items.at(-1)?.start ?? "17:00",
              end: items.at(-1)?.end ?? "21:00",
            },
          ])
        }
      >
        + Ajouter une plage
      </Button>
    </div>
  );
}
