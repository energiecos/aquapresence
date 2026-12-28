import { Timesheet } from "../admin/Timesheet";
import { CoachIntake } from "./CoachIntake";
import { useLiveQuery } from "dexie-react-hooks";
import { addDays, callLabel, toParisDate } from "@aquapresence/shared";
import { Link } from "react-router";
import { useState } from "react";
import { todaySessions } from "../../db/repository";
import { Card } from "../../components/ui/Card";
import { useAuth } from "../auth/AuthContext";
export function CoachPlanning() {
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
            rows: (all ? [...mine, ...others, ...available] : mine).sort((a, b) =>
              a.startTime.localeCompare(b.startTime),
            ),
          };
        }),
      ),
    [today, user?.id, user?.role, all],
  );
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Mon planning</h1>
      <Link to="/messages?vue=remplacements" className="inline-flex py-2 font-semibold text-brand">
        Indisponibilités et remplacements ›
      </Link>
      <Timesheet />
      {user?.role === "coach" && <CoachIntake key={user.id} owner={user.id} />}
      <p className="text-muted">
        Aujourd’hui et les sept prochains jours, selon la dernière synchronisation.
      </p>
      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          className="size-5"
          checked={all}
          onChange={(e) => setAll(e.target.checked)}
        />
        Inclure les autres séances de mes groupes
      </label>
      {days && !days.some((d) => d.rows.length) && (
        <Card>Aucune séance prévue pour cette sélection.</Card>
      )}
      {days
        ?.filter((d) => d.rows.length)
        .map((d) => (
          <Card key={d.date}>
            <h2 className="font-bold capitalize">
              {new Date(d.date + "T12:00:00").toLocaleDateString("fr-FR", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </h2>
            {d.rows.map((s) => (
              <Link
                className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3"
                key={s.id}
                to={"/appel/" + s.id}
              >
                <span>
                  <strong className="text-brand">
                    {s.startTime} – {s.endTime}
                  </strong>{" "}
                  · {s.groupName}
                  <span className="block text-sm text-muted">
                    {[
                      s.location,
                      s.lanes,
                      s.coachName ?? "Sans responsable",
                      s.coachLocked ? "Verrouillée" : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="text-sm font-semibold">{callLabel(s, s.markedCount)} ›</span>
              </Link>
            ))}
          </Card>
        ))}
    </section>
  );
}
