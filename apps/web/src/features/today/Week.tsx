import { addDays, weekRange } from "@aquapresence/shared";
import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router";
import { db } from "../../db/dexie";
import type { TodaySession } from "../../db/repository";
import { Card } from "../../components/ui/Card";
import { Icon } from "../../components/ui/Icon";

const dayFormat = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
export const dayName = (d: string) => dayFormat.format(new Date(d + "T12:00:00Z"));
export function Week({
  current,
  date,
  onChange,
}: {
  current: string;
  date: string;
  onChange: (day: string) => void;
}) {
  const { from, to } = weekRange(current);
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
      className="mb-6 grid grid-cols-7 gap-1 rounded-2xl border border-line/60 bg-surface p-1.5 sm:gap-2 sm:p-2"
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

export function Summary({ sessions, admin }: { sessions: TodaySession[]; admin: boolean }) {
  const done = sessions.filter((s) => s.status === "done").length;
  const pct = sessions.length ? done / sessions.length : 0;
  const count = (key: "swimmerCount" | "presentCount") =>
    sessions.reduce((sum, s) => sum + s[key], 0);
  return (
    <aside className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-1">
      <Card className="space-y-4">
        <h2 className="text-lg font-bold">Suivi des appels</h2>
        <div className="flex items-center gap-5">
          <div className="relative grid size-20 shrink-0 place-items-center">
            <svg
              className="absolute inset-0 size-full -rotate-90"
              viewBox="0 0 42 42"
              fill="none"
              strokeWidth="4"
              aria-hidden="true"
            >
              <circle cx="21" cy="21" r="18" stroke="var(--soft)" />
              <circle
                cx="21"
                cy="21"
                r="18"
                stroke="var(--brand)"
                pathLength="100"
                strokeDasharray={`${pct * 100} 100`}
              />
            </svg>
            <b>{Math.round(pct * 100)} %</b>
          </div>
          <div>
            <p className="text-2xl font-bold">
              {done} sur {sessions.length}
            </p>
            <p className="text-sm text-muted">Appels terminés</p>
          </div>
        </div>
        <dl className="space-y-2 border-t border-line/60 pt-4 text-sm">
          {(
            [
              ["Inscrits aux séances", count("swimmerCount")],
              ["Présences relevées", count("presentCount")],
              ["Sans responsable", sessions.filter((s) => !s.coachId).length],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="flex justify-between gap-2">
              <dt className="text-muted">{label}</dt>
              <dd className="font-bold">{n}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card>
        <h2 className="mb-2 text-lg font-bold">Accès rapides</h2>
        {(admin
          ? ([
              ["/admin/planning", "Planning", "schedule"],
              ["/admin/groupes?import=1", "Importer des membres", "upload"],
              ["/admin/entraineurs", "Gérer les comptes", "admin"],
            ] as const)
          : ([
              ["/groupes", "Groupes du club", "groups"],
              ["/historique", "Consulter l’historique", "history"],
              ["/exports", "Exporter les présences", "download"],
            ] as const)
        ).map(([url, label, icon]) => (
          <Link
            to={url}
            key={url}
            className="flex min-h-12 items-center gap-3 border-b border-line/50 text-sm font-semibold last:border-b-0 hover:text-brand"
          >
            <Icon name={icon} className="size-5 text-brand" />
            {label}
            <Icon name="arrow" className="ml-auto size-4 text-muted" />
          </Link>
        ))}
      </Card>
    </aside>
  );
}
