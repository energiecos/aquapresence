import type { Candidate, Places as Data } from "@aquapresence/shared";
import { formatDateFr } from "@aquapresence/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { api } from "../../lib/api";
import { useAdminWrite } from "./query";
import { Async, ErrorNote } from "./ui";

type Team = Data["groups"][number];
const available = (g: Team) => g.limit && g.peak < g.limit.maximum;
export function usePlaces() {
  return useQuery({
    queryKey: ["admin", "places"],
    queryFn: () => api<Data>("/api/admin/places"),
    refetchInterval: 60000,
    retry: false,
    gcTime: 0,
  });
}
export function Places({ back }: { back: () => void }) {
  const query = usePlaces();
  const [chosen, select] = useState("");
  const [message, tell] = useState("");
  return (
    <div className="space-y-4">
      <Button variant="secondary" onClick={back}>
        Retour aux groupes
      </Button>
      <h2 className="text-xl font-bold">Places, attente et essais</h2>
      <p className="text-sm text-muted">
        L’effectif inclut les essais réservés. Le maximum prévu tient compte des inscriptions datées
        et des réservations à venir. Une place libérée ne déclenche aucune inscription automatique.
      </p>
      {message && (
        <p role="status" className="font-semibold">
          {message}
        </p>
      )}
      <Async q={query}>
        {(data) => (
          <>
            {!data.groups.length && <p>Crée ou réactive un groupe pour gérer les places.</p>}
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.groups.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    className="block h-full w-full text-left rounded-xl border border-line bg-surface p-4 space-y-2"
                    onClick={() => {
                      tell("");
                      select(g.id);
                    }}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <strong className="wrap-anywhere">{g.name}</strong>
                      <b>
                        {g.count}
                        {g.limit && " / " + g.limit.maximum}
                      </b>
                    </span>
                    {g.limit ? (
                      <progress
                        className="w-full accent-brand"
                        value={g.count}
                        max={g.limit.maximum}
                      />
                    ) : (
                      <span className="block text-muted">Sans plafond</span>
                    )}
                    <span className="block text-sm">
                      Maximum prévu {g.peak} · {g.waiting} en attente
                    </span>
                    <span className="block text-sm">
                      {g.trials} essais enregistrés · {g.converted} convertis
                    </span>
                    {g.limit && g.count < g.limit.minimum && (
                      <span className="block text-warn font-semibold">
                        Sous le minimum de {g.limit.minimum}
                      </span>
                    )}
                    {g.waiting > 0 && available(g) && (
                      <span className="block text-brand font-semibold">
                        Place disponible · voir la file
                      </span>
                    )}
                    <span className="block text-brand font-semibold">Gérer les places</span>
                  </button>
                </li>
              ))}
            </ul>
            {data.groups
              .filter((g) => g.id === chosen)
              .map((g) => (
                <Manage key={g.id} data={data} team={g} close={() => select("")} tell={tell} />
              ))}
          </>
        )}
      </Async>
    </div>
  );
}
function Manage({
  data,
  team: g,
  close,
  tell,
}: {
  data: Data;
  team: Team;
  close: () => void;
  tell: (s: string) => void;
}) {
  const write = useAdminWrite("POST");
  const [status, say] = useState("");
  const send = (path: string, body: object, success: string, finish?: () => void) => {
    say("");
    write.mutate(
      { path: "/places/" + path, body },
      {
        onSuccess: () => {
          finish?.();
          say(success);
          tell(success);
        },
      },
    );
  };
  const rows = data.queue.filter((c) => c.groupId === g.id);
  return (
    <Sheet
      open
      title={g.name}
      onClose={() => {
        if (!write.isPending) close();
      }}
    >
      <fieldset className="space-y-4 min-w-0" disabled={write.isPending}>
        <p>
          {g.count} aujourd’hui · maximum prévu {g.peak}
          {g.limit ? " · plafond " + g.limit.maximum : " · sans plafond"}
        </p>
        <details>
          <summary className="font-semibold cursor-pointer min-h-11">Régler la capacité</summary>
          <form
            key={JSON.stringify(g.limit)}
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              send(
                "limit",
                {
                  groupId: g.id,
                  previous: g.limit,
                  rule: {
                    groupId: g.id,
                    minimum: Number(f.get("min")),
                    maximum: Number(f.get("max")),
                  },
                },
                "Capacité enregistrée.",
              );
            }}
          >
            <Input
              type="number"
              label="Minimum souhaité"
              name="min"
              required
              min={0}
              max={2000}
              defaultValue={g.limit?.minimum ?? 0}
            />
            <Input
              type="number"
              label="Maximum autorisé"
              name="max"
              required
              min={1}
              max={2000}
              defaultValue={g.limit?.maximum ?? Math.max(1, g.peak)}
            />
            <Button type="submit">Enregistrer la capacité</Button>
            {g.limit && (
              <Button
                variant="ghost"
                onClick={() =>
                  send("limit", { groupId: g.id, previous: g.limit, rule: null }, "Plafond retiré.")
                }
              >
                Retirer le plafond
              </Button>
            )}
          </form>
        </details>
        <details>
          <summary className="font-semibold cursor-pointer min-h-11">Nouvelle demande</summary>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget,
                f = new FormData(form);
              send(
                "wait",
                {
                  groupId: g.id,
                  firstName: f.get("first"),
                  lastName: f.get("last"),
                  birthYear: f.get("year") ? Number(f.get("year")) : null,
                },
                "Demande ajoutée à la file.",
                () => form.reset(),
              );
            }}
          >
            <Input label="Nom" name="last" required maxLength={100} />
            <Input label="Prénom" name="first" required maxLength={100} />
            <Input
              label="Année de naissance (facultative)"
              name="year"
              type="number"
              min={1930}
              max={+data.today.slice(0, 4)}
            />
            <Button type="submit">Ajouter à la file</Button>
          </form>
        </details>
        <div className="sticky top-0 z-10 bg-surface">
          {status && (
            <p role="status" className="py-2 font-semibold">
              {status}
            </p>
          )}
          <ErrorNote error={write.error} />
        </div>
        <h3 className="font-bold">Demandes ({rows.length})</h3>
        {rows.map((r, i) => (
          <Request
            key={r.revision}
            data={data}
            row={r}
            rank={i + 1}
            previous={rows[i - 1]}
            act={(args, success) =>
              send("queue/" + r.id, { ...args, revision: r.revision }, success)
            }
          />
        ))}
      </fieldset>
    </Sheet>
  );
}

function Request({
  data,
  row: r,
  rank,
  previous,
  act,
}: {
  data: Data;
  row: Candidate;
  rank: number;
  previous?: Candidate;
  act: (args: object, success: string) => void;
}) {
  const [session, pick] = useState(r.trialSession ?? "");
  const [destination, move] = useState("");
  const [acceptNamesake, accept] = useState(false);
  const [confirm, ask] = useState("");
  const options = data.sessions.filter((s) => s.groupId === r.groupId);
  const outcome = r.outcome
    ? ({ present: "Essai réalisé", absent: "Absent", declined: "Sans suite" } as const)[r.outcome]
    : "Essai prévu";
  return (
    <Card className="space-y-2">
      <h4 className="font-bold wrap-anywhere">
        {rank} · {r.firstName} {r.lastName} {r.birthYear && " · " + r.birthYear}
      </h4>
      {r.trialDate && (
        <p>
          {outcome} · {formatDateFr(r.trialDate)}
        </p>
      )}
      {previous && (
        <Button
          variant="ghost"
          onClick={() => act({ action: "up", previousId: previous.id }, "Ordre actualisé.")}
        >
          Remonter d’une place
        </Button>
      )}
      <details>
        <summary className="min-h-11 font-semibold cursor-pointer">Séance d’essai</summary>
        <div className="space-y-2">
          {r.trialSession && !r.outcome && !options.some((s) => s.id === r.trialSession) && (
            <p className="text-danger">
              Séance suspendue, annulée ou hors de la période affichée. Vérifie le planning ou
              annule la réservation.
            </p>
          )}
          {!r.outcome && (
            <>
              <p className="text-sm text-muted">
                Séances enregistrées de la saison active, des 30 derniers jours aux 90 prochains. Un
                essai ne compte pas dans l’assiduité.
              </p>
              <Select label="Séance" value={session} onChange={(e) => pick(e.target.value)}>
                <option value="">Choisir une séance</option>
                {options.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatDateFr(s.date)} · {s.start}
                  </option>
                ))}
              </Select>
              <Button
                variant="secondary"
                disabled={!session}
                onClick={() => act({ action: "trial", sessionId: session }, "Essai réservé.")}
              >
                Réserver l’essai
              </Button>
              {r.trialSession && (
                <Button
                  variant="ghost"
                  onClick={() => act({ action: "trial", sessionId: null }, "Réservation annulée.")}
                >
                  Annuler l’essai
                </Button>
              )}
            </>
          )}
          {r.trialSession && (
            <div className="flex flex-wrap gap-2">
              {(["present", "absent", "declined"] as const).map((result) => (
                <Button
                  key={result}
                  disabled={result === r.outcome}
                  variant="secondary"
                  onClick={() => act({ action: "outcome", result }, "Résultat enregistré.")}
                >
                  {{ present: "Réalisé", absent: "Absent", declined: "Sans suite" }[result]}
                </Button>
              ))}
            </div>
          )}
        </div>
      </details>
      {!r.trialSession && (
        <details>
          <summary className="min-h-11 font-semibold cursor-pointer">
            Proposer un autre groupe
          </summary>
          <Select
            label="Files avec des places"
            value={destination}
            onChange={(e) => move(e.target.value)}
          >
            <option value="">Choisir</option>
            {data.groups
              .filter((g) => g.id !== r.groupId && (!g.limit || available(g)))
              .map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {g.limit ? g.limit.maximum - g.peak + " places" : "sans plafond"}
                </option>
              ))}
          </Select>
          <p className="text-sm text-muted">
            Vérifie le niveau et l’accord du candidat. Le transfert déplace sa demande en fin de
            file.
          </p>
          <Button
            disabled={!destination}
            variant="secondary"
            onClick={() => act({ action: "move", groupId: destination }, "Demande transférée.")}
          >
            Transférer la demande
          </Button>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        {(!r.trialSession || r.outcome === "present") && (
          <Button variant="secondary" onClick={() => ask("admit")}>
            {r.trialSession ? "Convertir l’essai" : "Inscrire"}
          </Button>
        )}
        <Button variant="ghost" onClick={() => ask("remove")}>
          Retirer la demande
        </Button>
      </div>
      {confirm && (
        <>
          {confirm === "admit" ? (
            <>
              <p>
                L’inscription va jusqu’à la fin de la saison active. Elle commence aujourd’hui ou
                demain si l’essai a lieu aujourd’hui.
              </p>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="size-5 shrink-0"
                  checked={acceptNamesake}
                  onChange={(e) => accept(e.target.checked)}
                />
                En cas d’homonyme, j’ai vérifié qu’il s’agit d’une autre personne.
              </label>
            </>
          ) : (
            <p>Effacer cette demande et son éventuel essai définitivement ?</p>
          )}
          <Button
            variant={confirm === "remove" ? "danger" : "primary"}
            onClick={() =>
              act(
                { action: confirm, acceptNamesake, confirm: true },
                confirm === "remove" ? "Demande retirée." : "Inscription confirmée.",
              )
            }
          >
            Confirmer
          </Button>
          <Button variant="ghost" onClick={() => ask("")}>
            Annuler
          </Button>
        </>
      )}
    </Card>
  );
}
