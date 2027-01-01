import { useState } from "react";
import {
  plain,
  uuidv7,
  intakeBoard,
  intakeCounts,
  suggestIntake,
  type IntakeBoard,
  type IntakeChoice,
} from "@aquapresence/shared";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { useUnsaved } from "../../lib/unsaved";
import { Async, CheckRow, ErrorNote } from "./ui";
import { useAdminQuery, useAdminWrite } from "./query";

const labels = {
  stay: "Maintien",
  move: "Progression",
  leave: "Départ",
  renew: "Réinscription",
  wait: "Attente",
  none: "Non renseigné",
};
export function Intake({ back }: { back: () => void }) {
  const q = useAdminQuery(["intake"], "/intake", intakeBoard);
  return (
    <>
      <Async q={q}>
        {(data) =>
          data.state === "applied" ? (
            <Card>
              <Button variant="secondary" onClick={back}>
                Retour aux saisons
              </Button>
              Cette rentrée a déjà été appliquée. Une nouvelle clôture conservera les inscriptions.
            </Card>
          ) : (
            <Editor initial={data} back={back} reload={async () => (await q.refetch()).data} />
          )
        }
      </Async>
    </>
  );
}

function Editor({
  initial,
  back,
  reload,
}: {
  initial: IntakeBoard;
  back: () => void;
  reload: () => Promise<IntakeBoard | undefined>;
}) {
  // Hold a stable version during editing. Refetching on focus must never replace unsaved choices.
  const [b, setBoard] = useState(initial);
  const [choices, setChoices] = useState(b.choices);
  const [checked, confirm] = useState(false),
    [discard, setDiscard] = useState(false);
  const [page, setPage] = useState(0),
    [filter, setFilter] = useState(""),
    [search, setSearch] = useState("");
  const [first, setFirst] = useState(""),
    [last, setLast] = useState(""),
    [birth, setBirth] = useState(""),
    [group, setGroup] = useState("");
  const [age, setAge] = useState(""),
    [rate, setRate] = useState(""),
    [destination, setDestination] = useState("");
  const [notice, setNotice] = useState("");
  const write = useAdminWrite("POST", intakeBoard);
  const dirty = b.choices !== choices;
  useUnsaved(dirty);
  const year = Number(b.target.startDate.slice(0, 4));
  const counts = intakeCounts(b, choices);
  const full = counts.some((g) => g.maximum !== null && g.planned > g.maximum);
  const members = new Map(b.members.map((m) => [m.id, m]));
  const options = b.groups.map((g) => (
    <option key={g.id} value={g.id}>
      {g.name}
    </option>
  ));
  const nameOf = (id: string) => b.groups.find((g) => g.id === id)?.name ?? "À remplacer";
  const visible = choices.filter((c) => {
    const m = members.get(c.id),
      p = m ?? c.newcomer!;
    return (
      (!filter || (filter === "new" ? !m : m?.groupId === filter)) &&
      plain(p.firstName + " " + p.lastName + " " + p.firstName.trim()).includes(
        plain(search.trim()),
      )
    );
  });
  function change(next: IntakeChoice[]) {
    setChoices(next);
    confirm(false);
    setDiscard(false);
    setNotice("");
    write.reset();
  }
  function submit(action: "save" | "approve" | "discard") {
    write.mutate(
      {
        path: "/intake",
        body: {
          action,
          state: b.state,
          sourceId: b.source.id,
          digest: b.digest,
          revision: b.revision,
          ...(action === "save"
            ? {
                choices: choices.map(({ id, advice, groupId, decision, newcomer }) => ({
                  id,
                  advice,
                  groupId,
                  decision,
                  newcomer,
                })),
              }
            : { confirmed: checked }),
        },
      },
      {
        onSuccess: (r) => {
          setBoard(r);
          setChoices(r.choices);
          confirm(false);
          setDiscard(false);
          setPage(0);
          setNotice(
            action === "approve"
              ? "Rentrée validée. La bascule aura lieu à la clôture."
              : action === "save"
                ? "Brouillon enregistré."
                : "Brouillon abandonné.",
          );
        },
      },
    );
  }
  const legacy = b.members.filter((m) => m.legacy).length;
  return (
    <fieldset disabled={write.isPending} className="min-w-0 space-y-4">
      <Button
        variant="secondary"
        onClick={() => {
          if (!dirty || window.confirm("Quitter sans enregistrer les changements ?")) back();
        }}
      >
        Retour aux saisons
      </Button>
      <h2 className="text-xl font-bold">Rentrée · {b.target.label}</h2>
      <p>
        Les décisions prendront effet à la clôture de {b.source.label}. Les départs conservent leur
        historique.
      </p>
      <p className="text-sm text-muted">
        Une fois le brouillon enregistré et à jour, les entraîneurs peuvent donner leur avis depuis
        « Mon profil » jusqu’à la validation. Recharge la préparation pour consulter les nouveaux
        avis. Seul l’avis retenu par le bureau sert aux suggestions.
      </p>
      {b.stale && (
        <Card className="border-warn">
          Les données ont changé. Les fiches retirées sont exclues et les nouvelles ont reçu une
          proposition initiale. Vérifie la saison, les groupes et les effectifs puis enregistre à
          nouveau.
        </Card>
      )}
      <Card className="space-y-3">
        <h3 className="font-bold">Effectifs par groupe</h3>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {counts.map((g) => (
            <div key={g.id} className="rounded-lg border border-line p-3">
              <strong>{g.name}</strong>
              <p
                className={
                  g.maximum !== null && g.planned > g.maximum ? "font-bold text-danger" : ""
                }
              >
                {g.current} → {g.planned}{" "}
                {g.maximum !== null ? " / " + g.maximum : " · sans plafond"}
              </p>
              <p className="text-sm text-muted">
                {g.reserved} déjà prévu(s) · {g.waiting} en attente
              </p>
            </div>
          ))}
        </div>
        <p className="text-sm text-muted">
          Fin de saison → pic prévu à la rentrée, essais réservés compris. Une double inscription
          compte dans chaque groupe.
        </p>
        {full && (
          <p role="alert" className="text-danger">
            Capacité dépassée. Choisis une autre destination ou l’attente.
          </p>
        )}
        <p className="font-semibold" role="status">
          {notice ||
            (dirty
              ? "Modifications à enregistrer"
              : b.stale
                ? "À revoir"
                : b.state === "approved"
                  ? "Rentrée validée"
                  : b.state === "draft"
                    ? "Brouillon enregistré"
                    : "Préparation non enregistrée")}
        </p>
        <ErrorNote error={write.error} />
        {b.state === "draft" && !dirty && !b.stale && (
          <CheckRow
            checked={checked}
            onChange={confirm}
            label={
              "J’ai vérifié les décisions, les homonymes et les places." +
              (legacy
                ? " Je confirme que les " +
                  legacy +
                  " fiches sans dates couvrent toute la saison " +
                  b.source.label +
                  "."
                : "")
            }
          />
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => submit("save")} disabled={!dirty && b.state !== "new" && !b.stale}>
            {b.state === "approved" ? "Remplacer par un brouillon" : "Enregistrer le brouillon"}
          </Button>
          {b.state === "draft" && !dirty && !b.stale && (
            <Button disabled={!checked || full} onClick={() => submit("approve")}>
              Valider la rentrée
            </Button>
          )}
          {b.revision && (
            <Button variant="ghost" onClick={() => setDiscard(!discard)}>
              Abandonner la préparation…
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              if (!dirty || window.confirm("Perdre tes modifications locales et recharger ?"))
                void reload().then((next) => {
                  if (next) {
                    setBoard(next);
                    setChoices(next.choices);
                    setPage(0);
                    setNotice("");
                    confirm(false);
                    setDiscard(false);
                    write.reset();
                  }
                });
            }}
          >
            Recharger
          </Button>
        </div>
        {discard && (
          <Button variant="danger" onClick={() => submit("discard")}>
            Supprimer les avis, les décisions et les nouveaux inscrits du brouillon
          </Button>
        )}
      </Card>
      <Card className="space-y-3">
        <details>
          <summary className="font-bold">Ajouter une nouvelle personne</summary>
          <form
            className="mt-3 grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!first.trim() || !last.trim()) return;
              change([
                ...choices,
                {
                  id: uuidv7(),
                  groupId: group,
                  advice: "none",
                  decision: "renew",
                  newcomer: {
                    firstName: first.trim(),
                    lastName: last.trim(),
                    birthYear: birth ? Number(birth) : null,
                  },
                },
              ]);
              setFilter("new");
              setPage(0);
              setSearch("");
              setFirst("");
              setLast("");
              setBirth("");
            }}
          >
            <Input
              label="Prénom"
              value={first}
              required
              onChange={(e) => setFirst(e.target.value)}
            />
            <Input
              label="Nom de famille"
              value={last}
              required
              onChange={(e) => setLast(e.target.value)}
            />
            <Input
              label="Année de naissance (facultatif)"
              type="number"
              min={1930}
              max={new Date().getFullYear()}
              value={birth}
              onChange={(e) => setBirth(e.target.value)}
            />
            <Select
              label="Groupe souhaité"
              value={group}
              required
              onChange={(e) => setGroup(e.target.value)}
            >
              <option value="">Choisir</option>
              {options}
            </Select>
            <Button type="submit">Ajouter au brouillon</Button>
          </form>
        </details>
        <details>
          <summary className="font-bold">Suggérer des progressions</summary>
          <p className="my-2 text-sm">
            Règle temporaire pour les fiches affichées. L’avis retenu par le bureau est prioritaire.
            L’âge est calculé dans l’année de rentrée. Le taux inclut les retards sur les appels
            terminés de cette fiche. Chaque suggestion reste à accepter.
          </p>
          <div className="grid gap-2 md:grid-cols-3">
            <Input
              label="Âge minimum"
              type="number"
              min={0}
              max={120}
              value={age}
              onChange={(e) => setAge(e.target.value)}
            />
            <Input
              label="Présence minimale (%)"
              type="number"
              min={0}
              max={100}
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
            <Select
              label="Groupe de progression"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
            >
              <option value="">Choisir</option>
              {options}
            </Select>
          </div>
        </details>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Rechercher un nom"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
        <Select
          label="Groupe de départ"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(0);
          }}
        >
          <option value="">Tous les groupes</option>
          <option value="new">Nouvelles personnes</option>
          {options}
        </Select>
      </div>
      <p>
        {visible.length} fiche(s) · page {page + 1} sur{" "}
        {Math.max(1, Math.ceil(visible.length / 12))}
      </p>
      {visible.slice(page * 12, page * 12 + 12).map((c) => {
        const m = members.get(c.id),
          p = m ?? c.newcomer!;
        const patch = (changeSet: Partial<IntakeChoice>) =>
          change(choices.map((x) => (x.id === c.id ? { ...c, ...changeSet } : x)));
        const suggested =
          m &&
          destination &&
          age &&
          rate &&
          Number(age) >= 0 &&
          Number(age) <= 120 &&
          Number(rate) >= 0 &&
          Number(rate) <= 100
            ? suggestIntake(
                m,
                c,
                { year, age: Number(age), rate: Number(rate), destination },
                counts,
              )
            : null;
        return (
          <Card key={c.id} className="space-y-2">
            <div>
              <strong>
                {p.firstName} {p.lastName}
              </strong>{" "}
              · {p.birthYear ? year - p.birthYear + " ans" : "Âge inconnu"}
              {m ? (
                <p className="text-muted">
                  {nameOf(m.groupId)} ·{" "}
                  {m.attendance === null ? "Aucun pointage" : m.attendance + " % de présence"}
                  {m.legacy ? " · Sans dates" : m.ending ? " · Fin anticipée" : ""}
                </p>
              ) : (
                <p>Nouvelle personne</p>
              )}
              {m && m.scheduled.length > 0 && (
                <p>
                  Déjà prévu dans {m.scheduled.map(nameOf).join(", ")}. Un départ ici conserve ces
                  inscriptions.
                </p>
              )}
            </div>
            {m &&
              c.coachAdvice?.map((a) => (
                <div key={a.coachId} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Avis de {a.name} · <strong>{labels[a.advice]}</strong>
                  </span>
                  <Button
                    variant="secondary"
                    disabled={c.advice === a.advice}
                    onClick={() => patch({ advice: a.advice })}
                  >
                    {c.advice === a.advice ? "Avis identique" : "Retenir cet avis"}
                  </Button>
                </div>
              ))}
            <div className="grid gap-3 md:grid-cols-3">
              {m && (
                <Select
                  label="Avis du coach retenu par le bureau"
                  value={c.advice}
                  onChange={(e) => patch({ advice: e.target.value as IntakeChoice["advice"] })}
                >
                  {(["none", "stay", "move", "leave", "wait"] as const).map((key) => (
                    <option key={key} value={key}>
                      {labels[key]}
                    </option>
                  ))}
                </Select>
              )}
              <Select
                label="Décision"
                value={c.decision}
                onChange={(e) => {
                  const decision = e.target.value as IntakeChoice["decision"];
                  patch({
                    decision,
                    groupId: m && ["stay", "leave"].includes(decision) ? m.groupId : c.groupId,
                  });
                }}
              >
                {(["stay", "move", "leave", "renew", "wait"] as const)
                  .filter((k) => m || ["renew", "wait"].includes(k))
                  .map((k) => (
                    <option key={k} value={k}>
                      {!m && k === "renew" ? "Inscription" : labels[k]}
                    </option>
                  ))}
              </Select>
              {c.decision !== "leave" && (
                <Select
                  label="Destination"
                  value={c.groupId}
                  disabled={c.decision === "stay"}
                  onChange={(e) => patch({ groupId: e.target.value })}
                >
                  {!b.groups.some((g) => g.id === c.groupId) && (
                    <option value={c.groupId}>Groupe indisponible</option>
                  )}
                  {options}
                </Select>
              )}
            </div>
            {m && c.decision === "move" && m.groupId === c.groupId && (
              <p className="text-danger">Choisis un autre groupe de progression.</p>
            )}
            {suggested &&
              (c.decision !== suggested.decision || c.groupId !== suggested.groupId) && (
                <Button variant="secondary" onClick={() => patch(suggested)}>
                  Proposition · {labels[suggested.decision]}{" "}
                  {suggested.decision !== "leave" && nameOf(suggested.groupId)}
                </Button>
              )}
            {!m && (
              <Button
                variant="ghost"
                onClick={() => {
                  change(choices.filter((x) => x.id !== c.id));
                  setPage(0);
                }}
              >
                Retirer du brouillon
              </Button>
            )}
          </Card>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={!page} onClick={() => setPage(page - 1)}>
          Précédent
        </Button>
        <Button
          variant="secondary"
          disabled={(page + 1) * 12 >= visible.length}
          onClick={() => setPage(page + 1)}
        >
          Suivant
        </Button>
        <Button variant="ghost" onClick={() => window.scrollTo(0, 0)}>
          Revoir les effectifs
        </Button>
      </div>
    </fieldset>
  );
}
