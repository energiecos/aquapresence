import { addDays, weekRange } from "@aquapresence/shared";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/dexie";

const dayFormat = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
/** « vendredi 1er janvier 2027 »: the browser writes « 1 janvier ». */
export const dayName = (d: string) =>
  dayFormat.format(new Date(d + "T12:00:00Z")).replace(" 1 ", " 1er ");
/** « vendredi 1er janvier » */
export const shortDay = (d: string) => dayName(d).replace(/ \d{4}$/, "");

export function Week({
  current,
  date,
  week = current,
  onChange,
}: {
  current: string; // today
  date: string;
  week?: string; // any day of the week shown
  onChange: (day: string) => void;
}) {
  const { from, to } = weekRange(week);
  const filled = useLiveQuery(
    async () =>
      new Set(
        (await db.sessions.where("date").between(from, to, true, true).toArray())
          .filter((s) => !s.deletedAt && s.status !== "cancelled")
          .map((s) => s.date),
      ),
    [from, to],
  );
  return (
    <div
      role="group"
      aria-label="Séances de la semaine"
      className="grid grid-cols-7 gap-1 rounded-2xl border border-line/60 bg-surface p-1.5 sm:gap-2 sm:p-2"
    >
      {Array.from({ length: 7 }, (_, i) => {
        const d = addDays(from, i);
        return (
          <button
            key={d}
            type="button"
            onClick={() => onChange(d)}
            aria-label={dayName(d)}
            aria-current={d === current ? "date" : undefined}
            aria-pressed={d === date}
            className={
              "flex min-h-[4.25rem] flex-col items-center justify-center gap-0.5 rounded-xl " +
              (d === date
                ? "bg-brand text-on-brand"
                : d === current
                  ? "bg-soft text-brand"
                  : "text-muted hover:bg-soft")
            }
          >
            <span className="text-xs font-medium capitalize">{dayName(d).slice(0, 3)}</span>
            <span className="text-lg font-bold">{Number(d.slice(-2))}</span>
            <span
              className={
                "size-1 rounded-full " + (filled?.has(d) ? "bg-current" : "bg-transparent")
              }
            />
          </button>
        );
      })}
    </div>
  );
}
