import { payrollResponse, seasonsResponseSchema, type Season } from "@aquapresence/shared";
import { Link } from "react-router";
import { Card } from "../../components/ui/Card";
import { money } from "../admin/PayrollPage";
import { useAdminQuery } from "../admin/query";
import { Async } from "../admin/ui";
import { ToDo } from "./ToDo";

const PAGE = "/admin/tresorerie";

/** For the treasurer: their figures as soon as the application opens. */
export function BudgetPanel() {
  const q = useAdminQuery(["seasons"], "/seasons", seasonsResponseSchema);
  return (
    <Async q={q}>
      {({ seasons }) => {
        const season = seasons.find((s) => s.status === "active");
        return season ? (
          <Budget season={season} />
        ) : (
          <Card className="text-muted">Aucune saison active : pas encore de budget.</Card>
        );
      }}
    </Async>
  );
}

function Budget({ season }: { season: Season }) {
  const query = new URLSearchParams({
    seasonId: season.id,
    from: season.startDate,
    to: season.endDate,
  }).toString();
  const q = useAdminQuery(["payroll", query], "/payroll?" + query, payrollResponse);
  return (
    <Async q={q}>
      {({ coaches, unassigned, unfinished }) => {
        const sum = (key: "done" | "remaining") => coaches.reduce((n, c) => n + c[key].cents, 0);
        return (
          <div className="space-y-5">
            <Card className="space-y-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-bold">Heures et budget</h2>
                <span className="text-sm text-muted">Saison {season.label}</span>
              </div>
              <dl className="grid grid-cols-2 gap-3">
                {(
                  [
                    ["Réalisé", sum("done")],
                    ["À venir", sum("remaining")],
                  ] as const
                ).map(([label, cents]) => (
                  <div key={label}>
                    <dt className="text-sm text-muted">{label}</dt>
                    <dd className="text-2xl font-bold tabular-nums">{money(cents)}</dd>
                  </div>
                ))}
              </dl>
              <Link
                to={PAGE}
                className="action flex min-h-12 items-center justify-center rounded-[.65rem] border border-line font-semibold"
              >
                Ouvrir le détail
              </Link>
            </Card>
            <ToDo
              empty="Rien à traiter."
              tasks={[
                {
                  count: coaches.filter((c) => c.done.missingMinutes + c.remaining.missingMinutes)
                    .length,
                  label: "Entraîneurs sans tarif",
                  hint: "Le budget est incomplet",
                  to: PAGE,
                },
                {
                  count: unfinished,
                  label: "Séances échues à vérifier",
                  hint: "Exclues du calcul",
                  to: PAGE,
                },
                {
                  count: unassigned,
                  label: "Séances sans responsable",
                  hint: "Exclues du calcul",
                  to: PAGE,
                },
              ]}
            />
          </div>
        );
      }}
    </Async>
  );
}
