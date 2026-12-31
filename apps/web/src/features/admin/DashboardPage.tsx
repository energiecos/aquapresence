import { CommunicationSummary, Compose } from "../communications/CommunicationsPage";
import { dayFr, addDays, overviewSchema, toParisDate, type Overview } from "@aquapresence/shared";
import { useState } from "react";
import { Link } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { AssignSheet, type AssignTarget } from "./AssignSheet";
import { dayLabel, pct } from "./lib";
import { useAdminQuery } from "./query";
import { Async } from "./ui";

const action = "inline-flex min-h-12 items-center font-semibold text-brand";
type Missing = Overview["missingRollCalls"]["items"][number];

export function DashboardPage() {
  const today = toParisDate(new Date().toISOString());
  const [reminding, setReminding] = useState<Missing>();
  const [sent, setSent] = useState("");
  const q = useAdminQuery(["overview"], "/overview", overviewSchema);
  const [target, setTarget] = useState<AssignTarget | null>(null);
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold text-brand">
        <Link
          to="/admin/versions"
          className="inline-flex min-h-11 items-center underline underline-offset-4"
        >
          Nouveautés et versions
        </Link>
        <Link
          to="/admin/sauvegardes"
          className="inline-flex min-h-11 items-center underline underline-offset-4"
        >
          Sauvegardes et restauration
        </Link>
      </div>
      <CommunicationSummary />
      <Async q={q}>
        {(o) =>
          !o.season ? (
            <Card className="space-y-2">
              <p className="font-semibold">Aucune saison active.</p>
              <Link to="/admin/saisons" className="font-semibold text-brand underline">
                Créer une saison
              </Link>
            </Card>
          ) : (
            <div className="grid items-start gap-5 md:grid-cols-2">
              <h2 className="text-2xl font-bold md:col-span-2">Saison {o.season.label}</h2>

              {!!o.trials && (
                <Card className="md:col-span-2">
                  <Link className={action} to="/essais">
                    Nageurs à l’essai à valider : {o.trials}
                  </Link>
                </Card>
              )}
              {!!o.incompleteFiles && (
                <Card className="md:col-span-2">
                  <Link className={action} to="/admin/dossiers?afficher=incomplets">
                    Dossiers administratifs incomplets : {o.incompleteFiles}
                  </Link>
                </Card>
              )}
              {!!o.incompatible?.length && (
                <Card className="md:col-span-2">
                  <details>
                    <summary className="cursor-pointer font-bold text-danger">
                      Affectations à corriger ({o.incompatible.length})
                    </summary>
                    <p className="text-sm">
                      Responsable inactif ou absent de l’équipe. Corrige le créneau ou la séance
                      avant le prochain appel.
                    </p>
                    <ul>
                      {o.incompatible.map((item) => (
                        <li key={item.id} className="py-2">
                          <Link className="underline" to={"/admin/groupes?equipe=" + item.groupId}>
                            {item.groupName}
                          </Link>{" "}
                          · {item.when} · {item.coachName}
                        </li>
                      ))}
                    </ul>
                  </details>
                </Card>
              )}
              <Card className="space-y-3">
                <h2 className="text-lg font-bold">Séances sans responsable (7 jours)</h2>
                {!o.freeSessions.length && (
                  <p className="font-medium text-ok">Toutes les séances ont un responsable.</p>
                )}
                <ul className="space-y-2">
                  {o.freeSessions.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => setTarget({ ...f, coachId: null, coachLocked: f.locked })}
                        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl bg-warn/10 px-4 py-2 text-left text-warn hover:bg-warn/15 active:opacity-80"
                      >
                        <span>
                          <span className="block font-semibold">
                            {dayLabel(f.date)} · {f.startTime}–{f.endTime}
                          </span>
                          <span className="block">{f.groupName}</span>
                        </span>
                        {f.locked && <Badge tone="warn">Réservée admin</Badge>}
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>

              <Card className="space-y-3">
                <h2 className="text-lg font-bold">
                  Appels à vérifier ({o.missingRollCalls.count})
                </h2>
                {!o.missingRollCalls.count && <p className="font-medium text-ok">Aucun.</p>}
                <ul className="divide-y divide-line/60">
                  {o.missingRollCalls.items.map((m) => (
                    <li key={m.id} className="py-2">
                      <div className="flex justify-between gap-3">
                        <span>
                          {dayLabel(m.date)} · {m.startTime} · {m.groupName}
                          <span className="block text-warn">{m.state}</span>
                        </span>
                        <span className="text-right text-muted">
                          {m.coachName ?? "Sans responsable"}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-5">
                        {/* Older calls are not on the device; a coach can no longer write after 7 days. */}
                        {m.date >= addDays(today, -30) ? (
                          <Link className={action} to={`/appel/${m.id}`}>
                            Ouvrir l’appel
                          </Link>
                        ) : (
                          <Link className={action} to={`/admin/planning?semaine=${m.date}`}>
                            Voir cette semaine
                          </Link>
                        )}
                        {m.coachName && m.date >= addDays(today, -7) && (
                          <Button
                            variant="ghost"
                            className="px-0"
                            aria-label={`Relancer l’équipe ${m.groupName}, ${dayLabel(m.date)}`}
                            onClick={() => {
                              setSent("");
                              setReminding(m);
                            }}
                          >
                            Relancer
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {sent && (
                  <p role="status" className="font-medium text-ok">
                    {sent}
                  </p>
                )}
                {o.missingRollCalls.count > o.missingRollCalls.items.length && (
                  <p className="text-sm text-muted">
                    Les {o.missingRollCalls.items.length} plus récents sont affichés.
                  </p>
                )}
              </Card>

              <Card className="space-y-3">
                <h2 className="text-lg font-bold">Taux de présence</h2>
                <p className="text-sm text-muted">Appels terminés avec pointages.</p>
                <p className="text-4xl font-bold">{pct(o.presence.rate)}</p>
                <ul className="divide-y divide-line/60">
                  {o.presence.byGroup.map((g) => (
                    <li key={g.groupId} className="flex justify-between gap-3 py-2">
                      <span>{g.groupName}</span>
                      <div className="inline-flex items-center gap-2">
                        <span className="hidden h-2 w-24 overflow-hidden rounded-full bg-soft xl:block">
                          <span
                            className="block h-full bg-brand"
                            style={{ width: pct(g.rate).replace(" ", "") }}
                          />
                        </span>
                        <span className="min-w-12 text-right font-semibold">{pct(g.rate)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>

              <Card className="space-y-3">
                <h2 className="text-lg font-bold">Séances encadrées</h2>
                <ul className="divide-y divide-line/60">
                  {o.coaches.map((c) => (
                    <li key={c.coachId} className="flex justify-between gap-3 py-2">
                      <span>{c.displayName}</span>
                      <span className="text-muted">
                        {c.sessions} séance(s) · {c.rollCallsDone} appel(s) fait(s)
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          )
        }
      </Async>
      <AssignSheet target={target} onClose={() => setTarget(null)} />
      {reminding && (
        <Compose
          view="groupes"
          teams={[]}
          session={reminding}
          initial={`L’appel du ${dayFr(reminding.date)} à ${reminding.startTime} reste à terminer. Merci de le compléter.`}
          onClose={() => setReminding(undefined)}
          onSent={() => {
            setReminding(undefined);
            setSent("Relance envoyée à l’équipe du groupe.");
          }}
        />
      )}
    </>
  );
}
