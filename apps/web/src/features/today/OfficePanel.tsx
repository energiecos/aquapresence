import { addDays, dayFr, overviewSchema, toParisDate, type Overview } from "@aquapresence/shared";
import { useState } from "react";
import { Link } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Icon } from "../../components/ui/Icon";
import { Sheet } from "../../components/ui/Sheet";
import { cn } from "../../lib/cn";
import { AssignSheet, type AssignTarget } from "../admin/AssignSheet";
import { dayLabel, pct } from "../admin/lib";
import { usePlaces } from "../admin/Places";
import { useAdminQuery } from "../admin/query";
import { Async } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";
import { Compose, usePending, useUnread } from "../communications/CommunicationsPage";
import { ToDo } from "./ToDo";

const action = "inline-flex min-h-11 items-center font-semibold text-brand";
type Missing = Overview["missingRollCalls"]["items"][number];

/** For whoever reads the whole club: what waits, and how the season goes. */
export function OfficePanel() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const today = toParisDate(new Date().toISOString());
  const q = useAdminQuery(["overview"], "/overview", overviewSchema);
  const places = usePlaces(isAdmin);
  const pending = usePending();
  const { waiting } = useUnread();
  const [open, setOpen] = useState<"free" | "missing" | "incompatible">();
  const [target, setTarget] = useState<AssignTarget | null>(null);
  const [reminding, setReminding] = useState<Missing>();
  const [sent, setSent] = useState("");
  const close = () => {
    setOpen(undefined);
    setSent("");
  };
  const ready =
    places.data?.groups.filter((g) => g.waiting && g.limit && g.peak < g.limit.maximum) ?? [];
  return (
    // One column: each part takes its own place among the sessions. Two columns: one block.
    <aside className={cn("xl:space-y-5", q.isSuccess ? "max-xl:contents" : "max-xl:order-last")}>
      <Async q={q}>
        {(o) => {
          const { count, items } = o.missingRollCalls;
          return (
            <>
              <ToDo
                empty="Rien à traiter."
                tasks={[
                  {
                    count: o.season ? 0 : 1,
                    label: "Aucune saison active",
                    hint: isAdmin ? "Crée la saison du club" : "Le bureau doit l’ouvrir",
                    urgent: true,
                    to: isAdmin ? "/admin/saisons" : "/planning",
                  },
                  {
                    count: o.freeSessions.length,
                    label: "Séances sans responsable",
                    hint: "Dans les 7 jours",
                    onOpen: () => setOpen("free"),
                  },
                  {
                    count: o.trials ?? 0,
                    label: "Nageurs à l’essai à valider",
                    to: "/essais",
                  },
                  {
                    count,
                    label: "Appels oubliés",
                    hint: "Séances passées à compléter",
                    urgent: true,
                    onOpen: () => setOpen("missing"),
                  },
                  {
                    count: o.incompatible?.length ?? 0,
                    label: "Affectations à corriger",
                    hint: "Responsable inactif ou hors de l’équipe",
                    urgent: true,
                    onOpen: () => setOpen("incompatible"),
                  },
                  {
                    count: pending ?? 0,
                    label: "Messages à traiter",
                    to: "/messages?etat=traiter",
                  },
                  {
                    count: waiting,
                    label: "Remplacements à examiner",
                    to: "/remplacements",
                  },
                  {
                    count: ready.length,
                    label: "Places libres avec une file d’attente",
                    hint: ready.map((g) => g.name).join(", "),
                    to: "/admin/inscriptions",
                  },
                  {
                    count: o.incompleteFiles ?? 0,
                    label: "Dossiers incomplets",
                    to: "/admin/dossiers",
                  },
                ]}
              />
              {o.presence.rate !== null && (
                <Link to="/historique" className="block max-xl:order-last">
                  <Card className="space-y-2">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-bold">Présence de la saison</span>
                      <strong className="text-xl">{pct(o.presence.rate)}</strong>
                    </span>
                    <span className="block h-1.5 overflow-hidden rounded-full bg-soft">
                      <span
                        className="block h-full bg-brand"
                        style={{ width: `${o.presence.rate * 100}%` }}
                      />
                    </span>
                    <span className="block text-sm text-muted">Détail par groupe dans Bilans</span>
                  </Card>
                </Link>
              )}
              <Sheet
                open={open === "free"}
                title="Séances sans responsable · 7 jours"
                onClose={close}
              >
                <ul className="list">
                  {!o.freeSessions.length && (
                    <li className="line text-ok">Toutes les séances ont un responsable.</li>
                  )}
                  {o.freeSessions.map((f) => (
                    <li key={f.id} className="line">
                      <span
                        className="h-9 w-1 shrink-0 rounded-full"
                        style={{ backgroundColor: f.groupColor }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{f.groupName}</span>
                        <span className="block text-sm text-muted">
                          {dayLabel(f.date)} · {f.startTime}–{f.endTime}
                        </span>
                      </span>
                      {f.locked && <Badge tone="warn">Réservée admin</Badge>}
                      {isAdmin && (
                        <Button
                          variant="secondary"
                          aria-label={`Affecter ${f.groupName}, ${dayLabel(f.date)} ${f.startTime}`}
                          onClick={() => setTarget({ ...f, coachId: null, coachLocked: f.locked })}
                        >
                          Affecter
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </Sheet>
              <Sheet open={open === "missing"} title="Appels oubliés" onClose={close}>
                {sent && (
                  <p role="status" className="mb-3 font-medium text-ok">
                    {sent}
                  </p>
                )}
                <ul className="list">
                  {items.map((m) => (
                    <li key={m.id} className="px-4 py-2">
                      <p className="flex justify-between gap-3">
                        <span>
                          <strong>{m.groupName}</strong>
                          <span className="block text-sm text-muted">
                            {dayLabel(m.date)} · {m.startTime} · {m.coachName ?? "Sans responsable"}
                          </span>
                        </span>
                        <span className="text-sm font-semibold text-warn">{m.state}</span>
                      </p>
                      <p className="flex flex-wrap gap-x-5">
                        {/* Older calls are not on the device; a coach can no longer write after 7 days. */}
                        {m.date >= addDays(today, -30) ? (
                          <Link className={action} to={`/appel/${m.id}`}>
                            Ouvrir l’appel
                          </Link>
                        ) : (
                          <Link className={action} to={`/planning?semaine=${m.date}`}>
                            Voir cette semaine
                          </Link>
                        )}
                        {isAdmin && m.coachName && m.date >= addDays(today, -7) && (
                          <button
                            type="button"
                            className={action}
                            aria-label={`Relancer l’équipe ${m.groupName}, ${dayLabel(m.date)}`}
                            onClick={() => {
                              setSent("");
                              setReminding(m);
                            }}
                          >
                            Relancer
                          </button>
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
                {count > items.length && (
                  <p className="mt-2 text-sm text-muted">
                    Les {items.length} plus récents sont affichés.
                  </p>
                )}
              </Sheet>
              <Sheet open={open === "incompatible"} title="Affectations à corriger" onClose={close}>
                <p className="mb-3 text-sm text-muted">
                  Le responsable du créneau ou de la séance est inactif ou absent de l’équipe.
                  Corrige-le avant le prochain appel.
                </p>
                <ul className="list">
                  {o.incompatible?.map((item) => (
                    <li key={item.id}>
                      <Link className="line" to={"/groupes/" + item.groupId}>
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold">{item.groupName}</span>
                          <span className="block text-sm text-muted">
                            {item.when} · {item.coachName}
                          </span>
                        </span>
                        <Icon name="arrow" className="size-4 shrink-0 text-muted" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Sheet>
            </>
          );
        }}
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
    </aside>
  );
}
