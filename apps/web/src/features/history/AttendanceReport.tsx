import { summarize, type Week } from "./compute";
import { RateChart } from "./RateChart";

export const pct = (rate: number | null) => (rate === null ? "—" : Math.round(rate * 100) + " %");

export function AttendanceReport({
  weeks,
  threshold,
  individual,
}: {
  weeks: Week[];
  threshold: number;
  individual: boolean; // the collective rate is already said above
}) {
  const { rate, sessions } = summarize(weeks);
  if (!sessions)
    return (
      <p className="text-muted">Aucun appel enregistré sur cette période pour cette sélection.</p>
    );
  const sum = (field: "marks" | "present" | "retard" | "absent" | "excuse") =>
    weeks.reduce((n, w) => n + w[field], 0);
  const total = sum("marks");
  const present = sum("present"),
    retard = sum("retard"),
    absent = sum("absent"),
    excuse = sum("excuse");
  const missing = total - present - retard - absent - excuse;
  const columns = [
    { label: "À l’heure", value: present, color: "bg-brand" },
    { label: "Retards", value: retard, color: "bg-teal-500" },
    { label: "Absences", value: absent, color: "bg-danger" },
    { label: "Excusés", value: excuse, color: "bg-amber-500" },
    ...(missing ? [{ label: "Sans pointage", value: missing, color: "bg-muted" }] : []),
  ];
  return (
    <>
      <div className="space-y-4">
        <div className="space-y-3">
          {individual && (
            <p className="flex flex-wrap items-baseline gap-x-3">
              <strong className="text-3xl tabular-nums">{pct(rate)}</strong>
              <span className="font-semibold">
                {sessions} séance{sessions > 1 ? "s" : ""} avec appel
              </span>
            </p>
          )}
          <p className="text-sm text-muted">
            {present + retard} / {total} {individual ? "séances du groupe actuel" : "pointages"} ·
            Retards inclus dans les présences.
          </p>
          <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full">
            {columns.map(({ label, value, color }) => (
              <div key={label} className={color} style={{ width: (100 * value) / total + "%" }} />
            ))}
          </div>
          <ul className="grid grid-cols-2 gap-2 text-sm">
            {columns.map(({ label, value, color }) => (
              <li key={label} className="flex items-center gap-2">
                <span className={"size-2.5 shrink-0 rounded-full " + color} />
                {label} <strong>{value}</strong>
              </li>
            ))}
          </ul>
          {missing > 0 && (
            <p className="text-sm text-muted">
              Les appels sans pointage individuel entrent dans le calcul du taux. Vérifie la date
              d’arrivée dans le groupe.
            </p>
          )}
        </div>
        {weeks.length > 1 ? (
          <figure>
            <RateChart weeks={weeks} threshold={threshold} />
            <figcaption className="text-center text-xs text-muted">
              Semaines avec appel · Seuil en pointillés à {threshold} %
            </figcaption>
          </figure>
        ) : (
          <p className="text-sm text-muted">La courbe apparaît dès deux semaines avec appel.</p>
        )}
      </div>
      <details>
        <summary className="cursor-pointer py-2 font-semibold">Détail par semaine</summary>
        <table className="w-full text-right text-xs sm:text-sm tabular-nums">
          <thead>
            <tr className="text-muted">
              <th scope="col" className="text-left">
                Semaine
              </th>
              <th scope="col">Séances</th>
              <th scope="col">Présences¹</th>
              <th scope="col">Taux</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.key} className="border-t border-line">
                <th scope="row" className="py-2 text-left">
                  {w.key.replace("-W", " · S")}
                </th>
                <td>{w.sessions}</td>
                <td>
                  {w.attended} / {w.marks}
                </td>
                <td>{pct(w.rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-muted">¹ Retards compris.</p>
      </details>
    </>
  );
}
