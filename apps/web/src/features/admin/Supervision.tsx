import { useState } from "react";
import {
  supervisionBoard,
  supervisionSchema,
  type SupervisionBoard,
  type Supervision,
} from "@aquapresence/shared";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Button } from "../../components/ui/Button";
import { useAdminQuery, useAdminWrite } from "./query";
import { CheckRow, Async, ErrorNote } from "./ui";

export function SupervisionPanel() {
  const [open, show] = useState(false);
  const query = useAdminQuery(["coach-policy"], "/coach-policy", supervisionBoard);
  return (
    <div className="mb-4 space-y-3">
      <Button variant="secondary" onClick={() => show(!open)}>
        {open ? "Masquer les règles" : "Règles d’encadrement"}
      </Button>
      {query.data?.issues.length ? (
        <p className="text-danger" role="status">
          Conflits d’encadrement ou de capacité à vérifier · {query.data.issues.length}
        </p>
      ) : null}
      <div hidden={!open}>
        <Async q={query}>{(data) => <Editor initial={data} />}</Async>
      </div>
    </div>
  );
}

function Editor({ initial }: { initial: SupervisionBoard }) {
  const write = useAdminWrite("POST", supervisionBoard);
  const [b, setBoard] = useState(initial);
  const [enabled, enable] = useState(!!b.policy);
  const [p, set] = useState<Supervision>(
    b.policy ?? { groups: 1, swimmers: 0, gap: 0, allowed: [], exceptions: [] },
  );
  const [confirmed, confirm] = useState(false);
  function change(partial: Partial<Supervision>) {
    set({ ...p, ...partial });
    confirm(false);
    write.reset();
  }
  const valid = !enabled || supervisionSchema.safeParse(p).success;
  const limits = (
    item: { groups: number; swimmers: number },
    update: (fields: Partial<{ groups: number; swimmers: number }>) => void,
  ) => (
    <>
      <Input
        label="Groupes simultanés par coach"
        type="number"
        min={1}
        max={50}
        value={item.groups || ""}
        onChange={(e) => update({ groups: Number(e.target.value) })}
      />
      <Input
        label="Nageurs simultanés par coach"
        type="number"
        min={1}
        max={2000}
        value={item.swimmers || ""}
        onChange={(e) => update({ swimmers: Number(e.target.value) })}
      />
    </>
  );
  return (
    <Card className="space-y-4">
      <h3 className="font-bold">Encadrement · {b.policy ? "Actif" : "Inactif"}</h3>
      <p>
        Sans règles, la simulation réserve un seul groupe à la fois par coach. La saisie manuelle
        conserve les affectations simultanées possibles. Avec les règles, seuls les regroupements
        explicitement autorisés sont possibles.
      </p>
      <CheckRow
        label="Appliquer les règles du club"
        checked={enabled}
        onChange={(v) => {
          enable(v);
          confirm(false);
          write.reset();
        }}
      />
      {enabled && (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            {limits(p, change)}
            <Input
              label="Trajet entre sites (min)"
              type="number"
              min={0}
              max={180}
              value={p.gap}
              onChange={(e) => change({ gap: Number(e.target.value) })}
            />
          </div>
          <h4 className="font-semibold">Groupes compatibles</h4>
          <p className="text-sm text-muted">
            Chaque combinaison doit réunir au moins deux groupes dans le même bassin ou la même
            salle. Les lignes rattachées à un bassin sont incluses. Déclare les lieux dans
            Fermetures.
          </p>
          {p.allowed.map((a, i) => {
            const patch = (changes: Partial<typeof a>) =>
              change({ allowed: p.allowed.map((x, j) => (i === j ? { ...x, ...changes } : x)) });
            return (
              <div key={i} className="space-y-2 rounded-lg border border-line p-3">
                <Select
                  label="Bassin ou salle"
                  value={a.location}
                  onChange={(e) => patch({ location: e.target.value })}
                >
                  <option value="">Choisir un lieu</option>
                  {b.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
                <div className="grid gap-x-3 md:grid-cols-2">
                  {b.teams.map((t) => (
                    <CheckRow
                      key={t.id}
                      label={t.name}
                      checked={a.teams.includes(t.id)}
                      onChange={(v) =>
                        patch({ teams: v ? [...a.teams, t.id] : a.teams.filter((x) => x !== t.id) })
                      }
                    />
                  ))}
                </div>
                {a.teams.some((id) => !b.teams.some((t) => t.id === id)) && (
                  <p className="text-danger">
                    Un groupe n’est plus disponible. Recrée cette combinaison.
                  </p>
                )}
                <Button
                  variant="ghost"
                  onClick={() => change({ allowed: p.allowed.filter((_, j) => i !== j) })}
                >
                  Retirer la combinaison
                </Button>
              </div>
            );
          })}
          <Button
            variant="secondary"
            disabled={!b.locations.length}
            onClick={() => change({ allowed: [...p.allowed, { location: "", teams: [] }] })}
          >
            Autoriser une combinaison
          </Button>
          <h4 className="font-semibold">Plafonds individuels</h4>
          {p.exceptions.map((rule, i) => {
            const patch = (changes: Partial<typeof rule>) =>
              change({
                exceptions: p.exceptions.map((x, j) => (i === j ? { ...x, ...changes } : x)),
              });
            return (
              <div className="grid items-end gap-3 md:grid-cols-2" key={i}>
                <Select
                  label="Entraîneur"
                  value={rule.coach}
                  onChange={(e) => patch({ coach: e.target.value })}
                >
                  <option value="">Choisir</option>
                  {b.coaches.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                {limits(rule, patch)}
                <Button
                  variant="ghost"
                  onClick={() => change({ exceptions: p.exceptions.filter((_, j) => i !== j) })}
                >
                  Retirer le plafond individuel
                </Button>
              </div>
            );
          })}
          <Button
            variant="secondary"
            onClick={() =>
              change({
                exceptions: [
                  ...p.exceptions,
                  { coach: "", groups: p.groups, swimmers: p.swimmers },
                ],
              })
            }
          >
            Préciser les limites d’un coach
          </Button>
        </>
      )}
      {b.issues.length > 0 && (
        <div className="max-h-64 space-y-2 overflow-auto text-danger">
          <strong>Planning à revoir selon les règles enregistrées</strong>
          {b.issues.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </div>
      )}
      <p>
        Les règles ne réaffectent aucune séance existante. Revoir les conflits dans le planning. La
        désactivation efface les règles enregistrées.
      </p>
      {!valid && (
        <p role="alert" className="text-danger">
          Vérifie les plafonds, les combinaisons et les coachs en double.
        </p>
      )}
      <CheckRow
        label="Je confirme les règles retenues par le club."
        checked={confirmed}
        onChange={confirm}
      />
      <ErrorNote error={write.error} />
      <Button
        disabled={!valid || !confirmed}
        loading={write.isPending}
        onClick={() =>
          write.mutate(
            {
              path: "/coach-policy",
              body: { revision: b.revision, policy: enabled ? p : null, confirmed },
            },
            {
              onSuccess: (r) => {
                setBoard(r);
                confirm(false);
              },
            },
          )
        }
      >
        Enregistrer les règles
      </Button>
      {write.isSuccess && <p role="status">Règles enregistrées.</p>}
    </Card>
  );
}
