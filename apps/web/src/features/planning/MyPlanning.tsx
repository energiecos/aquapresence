import { addDays, callLabel, toParisDate } from "@aquapresence/shared";
import { useLiveQuery } from "dexie-react-hooks";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Card } from "../../components/ui/Card";
import { Icon } from "../../components/ui/Icon";
import { todaySessions } from "../../db/repository";
import { useAuth } from "../auth/AuthContext";
import { PageHeader } from "../layout/PageHeader";
import { dayName } from "../today/Week";

/** The next days from the device: it also works offline. */
export function MyPlanning({ views }: { views?: ReactNode }) {
  const { user } = useAuth();
  const today = toParisDate(new Date().toISOString());
  const [all, setAll] = useState(false);
  const days = useLiveQuery(
    async () =>
      Promise.all(
        Array.from({ length: 8 }, async (_, i) => {
          const date = addDays(today, i);
          const { mine, others, available } = await todaySessions(user!, date);
          return {
            date,
            rows: [...mine, ...(all ? [...others, ...available].filter((s) => s.inTeam) : [])].sort(
              (a, b) => a.startTime.localeCompare(b.startTime),
            ),
          };
        }),
      ),
    [today, user?.id, user?.role, all],
  );
  return (
    <section className="max-w-3xl space-y-4">
      <PageHeader />
      <div className="flex flex-wrap items-center gap-2">
        {views}
        <button type="button" className="chip" aria-pressed={all} onClick={() => setAll(!all)}>
          Toutes celles de mes groupes
        </button>
        <Link to="/remplacements" className="chip text-brand!">
          Demander un remplacement
        </Link>
      </div>
      <p className="text-sm text-muted">
        Aujourd’hui et les sept prochains jours, selon la dernière synchronisation.
      </p>
      {days && !days.some((d) => d.rows.length) && (
        <Card className="text-muted">Aucune séance prévue pour cette sélection.</Card>
      )}
      {days
        ?.filter((d) => d.rows.length)
        .map((d) => (
          <section key={d.date} className="space-y-2">
            <h2 className="font-bold first-letter:uppercase">
              {dayName(d.date)}
              {d.date === today && " · aujourd’hui"}
            </h2>
            <ul className="list">
              {d.rows.map((s) => (
                <li key={s.id}>
                  <Link className="line" to={"/appel/" + s.id}>
                    <strong className="w-11 shrink-0">{s.startTime}</strong>
                    <span
                      className="h-9 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: s.groupColor }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold wrap-anywhere">{s.groupName}</span>
                      <span className="block text-sm text-muted">
                        {[
                          `jusqu’à ${s.endTime}`,
                          s.location,
                          s.lanes,
                          s.coachId !== user?.id && (s.coachName ?? "Sans responsable"),
                          s.coachLocked && "Verrouillée",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="text-sm font-semibold text-muted">
                      {callLabel(s, s.markedCount)}
                    </span>
                    <Icon name="arrow" className="size-4 shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </section>
  );
}
