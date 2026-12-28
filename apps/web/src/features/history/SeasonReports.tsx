import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  dayFr,
  addDays,
  reportOptions,
  seasonSummary,
  type ReportOptions,
} from "@aquapresence/shared";
import { Card } from "../../components/ui/Card";
import { Select } from "../../components/ui/Select";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { api, apiFile } from "../../lib/api";
import { saveBlob } from "../../lib/download";
import { Async, ErrorNote, CheckRow } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";

const when = (d: string) => new Date(d).toLocaleString("fr-FR", { timeZone: "Europe/Paris" });
export function SeasonReports({ teamKey }: { teamKey: string }) {
  const { user } = useAuth();
  const [open, show] = useState(false);
  const [id, choose] = useState("");
  const q = useQuery({
    queryKey: ["reportOptions", user?.id, user?.role],
    enabled: !!user && open,
    queryFn: ({ signal }) =>
      api("/api/reports/options", { signal, schema: reportOptions, syncOwner: user?.id }),
    retry: false,
    networkMode: "always",
    gcTime: 0,
  });
  return (
    <div className="mb-4 space-y-3">
      <Button variant="secondary" aria-expanded={open} onClick={() => show(!open)}>
        Bilans de saison et PDF
      </Button>
      {open && (
        <Async q={q}>
          {(b) => {
            const season = b.seasons.find((s) => s.id === id) ?? b.seasons[0];
            return season ? (
              <Card className="space-y-4">
                <Select
                  label="Saison du bilan"
                  value={season.id}
                  onChange={(e) => choose(e.target.value)}
                >
                  {b.seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </Select>
                <Details teamKey={teamKey} key={season.id} b={b} season={season} />
              </Card>
            ) : (
              <p>Aucune saison commencée.</p>
            );
          }}
        </Async>
      )}
    </div>
  );
}
function Details({
  teamKey,
  b,
  season: s,
}: {
  teamKey: string;
  b: ReportOptions;
  season: ReportOptions["seasons"][number];
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [period, pick] = useState("season"),
    [compare, versus] = useState("");
  const [amount, change] = useState<string | null>(null);
  const months: string[] = [];
  for (
    let d = s.start.slice(0, 7) + "-01";
    d <= s.end && d <= b.today;
    d = addDays(d, 32).slice(0, 7) + "-01"
  )
    months.push(d.slice(0, 7));
  const url =
    "/api/reports/summary?" +
    new URLSearchParams({ period, seasonId: s.id, ...(compare && { compare }) });
  const q = useQuery({
    queryKey: ["reports", user?.id, user?.role, teamKey, url],
    queryFn: ({ signal }) => api(url, { signal, schema: seasonSummary, syncOwner: user?.id }),
    networkMode: "always",
    retry: false,
    gcTime: 0,
  });
  const write = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: (body: object) =>
      api("/api/reports/settings", { body, schema: reportOptions, syncOwner: user?.id }),
    onSuccess: (r) => {
      qc.setQueryData(["reportOptions", user?.id, user?.role], r);
      change(null);
      void qc.invalidateQueries({ queryKey: ["reports"] });
    },
  });
  const download = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: async (link: string) => {
      const file = await apiFile(link, { syncOwner: user?.id });
      saveBlob(file.blob, file.name);
    },
  });
  const jobs = b.jobs.filter((j) => j.seasonId === s.id);
  const archive = (p: string) => write.mutate({ action: "generate", period: p, seasonId: s.id });
  return (
    <>
      <div className="grid gap-3 md:grid-cols-2">
        <Select label="Période du bilan" value={period} onChange={(e) => pick(e.target.value)}>
          <option value="season">Saison jusqu’à ce jour</option>
          {months.map((m) => (
            <option key={m} value={m}>
              {new Date(m + "-01T12:00Z").toLocaleDateString("fr-FR", {
                month: "long",
                year: "numeric",
                timeZone: "Europe/Paris",
              })}
            </option>
          ))}
        </Select>
        <Select label="Comparer avec" value={compare} onChange={(e) => versus(e.target.value)}>
          <option value="">Sans comparaison</option>
          {b.seasons
            .filter((old) => old.end < s.start)
            .map((old) => (
              <option key={old.id} value={old.id}>
                {old.label}
              </option>
            ))}
        </Select>
      </div>
      {compare && (
        <p>Les deux périodes couvrent le même nombre de jours, à partir du même jour de saison.</p>
      )}
      <Async q={q}>
        {(r) => (
          <>
            <p className="text-sm text-muted">
              {r.scope} · Calcul du {when(r.at)} (Paris)
            </p>
            <div className={compare ? "grid gap-4 lg:grid-cols-2" : ""}>
              {r.periods.map((p) => (
                <section key={p.from} className="min-w-0 space-y-2">
                  <h3 className="font-bold">
                    {p.title} · {dayFr(p.from)} au {dayFr(p.to)}
                  </h3>
                  <dl>
                    {p.values.map(([k, v]) => (
                      <div
                        key={k}
                        className="flex flex-wrap justify-between gap-x-3 border-b border-current/10 py-2 text-sm"
                      >
                        <dt>{k}</dt>
                        <dd className="font-semibold tabular-nums">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
            <p className="text-sm text-muted">
              Une personne liée à plusieurs groupes compte une fois. Les fiches sans dates exigent
              un pointage. Le taux inclut les excuses au dénominateur.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => download.mutate(url + "&format=pdf")}
                disabled={download.isPending}
              >
                Télécharger le bilan PDF
              </Button>
              <Button
                variant="secondary"
                onClick={() => download.mutate(url + "&format=csv")}
                disabled={download.isPending}
              >
                Exporter le bilan CSV
              </Button>
              <Button variant="ghost" onClick={() => void q.refetch()}>
                Recalculer
              </Button>
            </div>
          </>
        )}
      </Async>
      <ErrorNote error={download.error} />
      {b.enabled !== undefined && (
        <fieldset disabled={write.isPending} className="min-w-0 space-y-3">
          <h3 className="font-bold">Budget et archives du club</h3>
          <p className="text-sm">
            Les estimations incluent les séances terminées au tarif actuel. Les relevés validés des
            mois civils complets incluent les corrections et les heures exceptionnelles. Ces deux
            coûts ne s’additionnent pas.
          </p>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (amount !== null)
                write.mutate({
                  action: "budget",
                  seasonId: s.id,
                  cents: amount === "" ? null : Math.round(Number(amount) * 100),
                });
            }}
          >
            <Input
              label="Budget de la saison (€)"
              type="number"
              step="0.01"
              min="0"
              max="9999999.99"
              value={amount ?? (s.budget == null ? "" : String(s.budget / 100))}
              onChange={(e) => change(e.target.value)}
            />
            <Button type="submit" disabled={amount === null}>
              Enregistrer le budget
            </Button>
          </form>
          <CheckRow
            label="Archiver automatiquement les PDF du club"
            checked={b.enabled}
            onChange={(enabled) => write.mutate({ action: "schedule", enabled })}
          />
          <p className="text-sm text-muted">
            Chaque heure, le serveur vérifie le dernier mois écoulé et la dernière saison clôturée.
            Les archives portent sur une seule saison, hors comparaison. Une régénération réussie
            remplace le PDF précédent.
          </p>
          {(period === "season" ? s.closed && s.end < b.today : period < b.today.slice(0, 7)) &&
            !jobs.some((j) => j.period === period) && (
              <Button variant="secondary" onClick={() => archive(period)}>
                Archiver cette période
              </Button>
            )}
          <ErrorNote error={write.error} />
          {write.isSuccess && <p role="status">Suivi des bilans actualisé.</p>}
          {jobs.map((j) => (
            <div className="space-y-2" key={j.id}>
              <p className="font-medium">
                {j.period === "season" ? "Saison entière" : j.period} ·{" "}
                {j.generated ? "PDF du " + when(j.generated) : "Aucun PDF"}
              </p>
              {j.error && (
                <p role="alert" className="text-danger">
                  {when(j.attempt)} · {j.error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {j.generated && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      download.mutate("/api/reports/archive?id=" + encodeURIComponent(j.id))
                    }
                  >
                    Télécharger l’archive
                  </Button>
                )}
                <Button variant="ghost" onClick={() => archive(j.period)}>
                  Régénérer
                </Button>
              </div>
            </div>
          ))}
        </fieldset>
      )}
    </>
  );
}
