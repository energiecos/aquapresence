import { callLabel, formatDateFr, type Attendance, type SwimmerStat } from "@aquapresence/shared";
import { Link } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { cn } from "../../lib/cn";
import { cellKey, type History, type SessionRow } from "./compute";

const fr = (d: string) => formatDateFr(`${d}T12:00:00Z`);
const pct = (rate: number | null) => (rate === null ? "—" : `${Math.round(rate * 100)} %`);
const initials = (name: string | null) =>
  name
    ? name
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toLocaleUpperCase("fr")
    : "–";

const LETTER: Record<Attendance["status"], string> = {
  present: "P",
  absent: "A",
  excuse: "E",
  retard: "R",
};
const TONE: Record<Attendance["status"], string> = {
  present: "bg-ok/15 text-ok",
  absent: "bg-danger/15 text-danger",
  excuse: "bg-warn/15 text-warn",
  retard: "bg-brand/15 text-brand",
};

const Legend = () => (
  <p className="text-sm text-muted">P présent · A absent · E excusé · R retard</p>
);

export function SessionList({ rows, today }: { rows: SessionRow[]; today: string }) {
  const past = rows.filter((r) => r.date <= today).reverse(); // most recent first
  if (!past.length) return <Card className="text-muted">Aucune séance sur cette période.</Card>;
  return (
    <ul className="list">
      {past.map((r) => {
        const state = callLabel(r, r.marked);
        return (
          <li key={r.id}>
            <Link to={`/appel/${r.id}`} className="line">
              <time className="w-12 shrink-0 font-bold" title={fr(r.date)}>
                {fr(r.date).slice(0, 5)}
              </time>
              <span
                className="h-9 w-1 shrink-0 rounded-full"
                style={{ backgroundColor: r.groupColor }}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold wrap-anywhere">{r.groupName}</span>
                <span className="block text-sm text-muted">
                  {r.startTime} · {r.coachName ?? "Sans responsable"}
                </span>
              </span>
              {state !== "Terminée" && <Badge tone="warn">{state}</Badge>}
              {!!r.marked && (
                <span className="shrink-0 text-right font-bold">
                  {r.present} sur {r.marked}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function Matrix({ matrix, showGroup }: { matrix: History["matrix"]; showGroup: boolean }) {
  const { sessions, swimmers, status } = matrix;
  if (!sessions.length) return <Card className="text-muted">Aucun appel sur cette période.</Card>;
  const head = "sticky top-0 z-10 bg-surface px-1 py-1 text-center text-xs font-semibold";
  return (
    <div className="space-y-2">
      <Legend />
      <div className="max-h-[70vh] overflow-auto rounded-xl border border-line/60 bg-surface">
        <table className="border-separate border-spacing-0">
          <thead>
            <tr>
              <th scope="col" className={cn(head, "left-0 z-20 min-w-36 text-left")}>
                Nageur
              </th>
              {sessions.map((s) => (
                <th
                  key={s.id}
                  scope="col"
                  className={cn(head, "min-w-11 border-t-4")}
                  style={{ borderTopColor: s.groupColor }}
                  title={`${s.groupName} · ${fr(s.date)} · ${s.coachName ?? "Sans responsable"}`}
                >
                  {fr(s.date).slice(0, 5)}
                  <div className="text-muted">{initials(s.coachName)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {swimmers.map((w) => (
              <tr key={w.id}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 max-w-40 truncate border-t border-line/40 bg-surface px-2 py-1 text-left text-sm font-semibold"
                >
                  {w.lastName} {w.firstName}
                  {showGroup && (
                    <div className="text-xs font-normal text-muted">
                      {matrix.groupNames.get(w.groupId)}
                    </div>
                  )}
                </th>
                {sessions.map((s) => {
                  const st = status.get(cellKey(w.id, s.id));
                  return (
                    <td key={s.id} className="border-t border-line/40 p-0.5 text-center">
                      {st && (
                        <span
                          className={cn(
                            "flex h-9 items-center justify-center rounded font-bold",
                            TONE[st],
                          )}
                          role="img"
                          aria-label={st}
                        >
                          {LETTER[st]}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SwimmerTable({
  swimmers,
  threshold,
  showGroup,
}: {
  swimmers: SwimmerStat[];
  threshold: number;
  showGroup: boolean;
}) {
  if (!swimmers.length) return <Card className="text-muted">Aucun nageur.</Card>;
  const cell = "px-1.5 py-2 text-center";
  return (
    <div className="space-y-2">
      <Legend />
      <div className="overflow-x-auto rounded-xl border border-line/60 bg-surface">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-muted">
              <th scope="col" className="px-2 py-2 text-left">
                Nageur
              </th>
              {(["P", "A", "E", "R"] as const).map((l) => (
                <th key={l} scope="col" className={cell}>
                  {l}
                </th>
              ))}
              <th scope="col" className={cell}>
                Taux
              </th>
            </tr>
          </thead>
          <tbody>
            {swimmers.map((s) => {
              const low = s.rate !== null && s.rate < threshold / 100;
              return (
                <tr key={s.swimmerId} className="border-t border-line/40">
                  <th scope="row" className="px-2 py-2 text-left font-semibold">
                    {s.lastName} {s.firstName}
                    {showGroup && (
                      <div className="text-xs font-normal text-muted">{s.groupName}</div>
                    )}
                  </th>
                  <td className={cell}>{s.present}</td>
                  <td className={cell}>{s.absent}</td>
                  <td className={cell}>{s.excuse}</td>
                  <td className={cell}>{s.retard}</td>
                  <td className={cn(cell, "font-bold", low && "text-danger")}>
                    {pct(s.rate)}
                    {low && (
                      <div>
                        <Badge tone="danger">Sous le seuil</Badge>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
