import { useState } from "react";
import {
  directoryBoard,
  directoryIssue,
  venueChain,
  venueKey,
  venueList,
  venuePreview,
  uuidv7,
  type DirectoryBoard,
  type Venue,
} from "@aquapresence/shared";
import { useMutation } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Async, CheckRow, ErrorNote } from "./ui";
import { useAdminQuery, useAdminWrite } from "./query";

const kinds = { site: "Site", pool: "Bassin", room: "Salle", lane: "Ligne d’eau" };
const days = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

export function Venues() {
  const q = useAdminQuery(["venues"], "/venues", directoryBoard);
  return <Async q={q}>{(data) => <Directory initial={data} />}</Async>;
}

function Directory({ initial }: { initial: DirectoryBoard }) {
  const [base, setBase] = useState(initial);
  const [venues, setVenues] = useState(base.venues);
  const [focus, select] = useState("");
  const [confirmed, confirm] = useState(false);
  const preview = useMutation({
    networkMode: "always",
    mutationFn: () =>
      api("/api/admin/venues/preview", {
        method: "POST",
        body: { revision: base.revision, venues },
        schema: venuePreview,
      }),
  });
  const write = useAdminWrite("POST", directoryBoard);
  function change(list: Venue[]) {
    setVenues(list);
    confirm(false);
    write.reset();
    preview.reset();
  }
  const current = venues.find((v) => v.id === focus);
  function patch(changes: Partial<Venue>) {
    change(venues.map((v) => (v.id === focus ? { ...v, ...changes } : v)));
  }
  const problem =
    directoryIssue(venues) ??
    (!venueList.safeParse(venues).success
      ? "Vérifie les noms, capacités et plages horaires."
      : null);
  return (
    <fieldset className="min-w-0 space-y-3" disabled={write.isPending || preview.isPending}>
      <Card className="space-y-3">
        <h3 className="font-bold">Répertoire des lieux</h3>
        <p>
          Crée un site, puis ses bassins, salles et lignes. Choisis des noms uniques dans le club.
          Les fermetures du site s’appliquent à tous ses espaces.
        </p>
        <div className="flex flex-wrap gap-2">
          {venues.map((v) => (
            <Button
              variant={v.id === focus ? "primary" : "secondary"}
              key={v.id}
              onClick={() => select(v.id)}
            >
              {kinds[v.kind]} · {v.name || "Sans nom"}
            </Button>
          ))}
          <Button
            variant="secondary"
            onClick={() => {
              const id = uuidv7();
              change([
                ...venues,
                { id, name: "", kind: "site", parent: null, open: [], capacity: null, aliases: [] },
              ]);
              select(id);
            }}
          >
            Ajouter un lieu
          </Button>
        </div>
        {current && (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              <Input
                label="Nom du lieu"
                maxLength={100}
                value={current.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
              <Select
                label="Type de lieu"
                value={current.kind}
                onChange={(e) => patch({ kind: e.target.value as Venue["kind"], parent: null })}
              >
                {Object.entries(kinds).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </Select>
              {current.kind !== "site" && (
                <Select
                  label={
                    current.kind === "lane" ? "Bassin de rattachement" : "Site de rattachement"
                  }
                  value={current.parent ?? ""}
                  onChange={(e) => patch({ parent: e.target.value || null })}
                >
                  <option value="">Choisir</option>
                  {venues
                    .filter((v) => v.kind === (current.kind === "lane" ? "pool" : "site"))
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                </Select>
              )}
              <Input
                label="Nageurs simultanés (facultatif)"
                type="number"
                min={1}
                max={10000}
                value={current.capacity ?? ""}
                onChange={(e) =>
                  patch({ capacity: e.target.value ? Number(e.target.value) : null })
                }
              />
            </div>
            <h4 className="font-bold">Ouverture habituelle</h4>
            <p className="text-sm text-muted">
              Sans plage, seules les restrictions du lieu parent et les fermetures s’appliquent.
              Avec des plages, les autres jours et heures sont fermés.
            </p>
            {current.open.map((o, i) => {
              const edit = (changes: Partial<typeof o>) =>
                patch({ open: current.open.map((x, j) => (j === i ? { ...x, ...changes } : x)) });
              return (
                <div key={i} className="grid items-end gap-2 sm:grid-cols-4">
                  <Select
                    label="Jour"
                    value={o.day}
                    onChange={(e) => edit({ day: Number(e.target.value) })}
                  >
                    {days.map((day, j) => (
                      <option key={day} value={j + 1}>
                        {day}
                      </option>
                    ))}
                  </Select>
                  <Input
                    label="De"
                    type="time"
                    value={o.start}
                    onChange={(e) => edit({ start: e.target.value })}
                  />
                  <Input
                    label="À"
                    type="time"
                    value={o.end}
                    onChange={(e) => edit({ end: e.target.value })}
                  />
                  <Button
                    variant="ghost"
                    onClick={() => patch({ open: current.open.filter((_, j) => i !== j) })}
                  >
                    Retirer la plage
                  </Button>
                </div>
              );
            })}
            <Button
              variant="secondary"
              onClick={() =>
                patch({
                  open: [
                    ...current.open,
                    { day: (current.open.length % 7) + 1, start: "08:00", end: "20:00" },
                  ],
                })
              }
            >
              Ajouter une plage
            </Button>
            <h4 className="font-bold">Anciens noms associés</h4>
            {current.aliases.map((a) => (
              <CheckRow
                key={a}
                checked
                label={a}
                onChange={() => patch({ aliases: current.aliases.filter((x) => x !== a) })}
              />
            ))}
            {base.labels
              .filter((l) => !venueChain(venues, l.name).length)
              .map((l) => (
                <CheckRow
                  key={l.name}
                  checked={false}
                  label={
                    l.name +
                    " · " +
                    l.slots +
                    " créneau(x), " +
                    l.sessions +
                    " séance(s), " +
                    l.closures +
                    " fermeture(s)"
                  }
                  onChange={() => patch({ aliases: [...current.aliases, l.name] })}
                />
              ))}
            <p className="text-sm text-muted">
              Un même nom libre doit toujours désigner le même lieu. En cas d’ambiguïté, laisse la
              case vide et corrige les créneaux concernés séparément.
            </p>
            <Button
              variant="ghost"
              onClick={() => {
                change(venues.filter((v) => v.id !== focus));
                select("");
              }}
            >
              Retirer ce lieu du répertoire
            </Button>
          </>
        )}
        {problem && (
          <p role="alert" className="text-danger">
            {problem}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!!problem || base.venues === venues} onClick={() => preview.mutate()}>
            Vérifier les correspondances
          </Button>
          <Button
            variant="secondary"
            disabled={base.venues === venues}
            onClick={() => {
              change(base.venues);
              select("");
            }}
          >
            Annuler mes changements
          </Button>
        </div>
        <ErrorNote error={write.error ?? preview.error} />
        {write.isSuccess && <p role="status">Répertoire enregistré.</p>}
      </Card>
      {preview.data && (
        <Card className="space-y-3">
          <h3 className="font-bold">Effet sur les séances futures sans pointage</h3>
          <p>
            {preview.data.affected.length} séance(s) modifiée(s). Les anciens noms resteront dans
            les fiches.
          </p>
          <div className="max-h-72 overflow-auto">
            {preview.data.matches.map((m) => (
              <p key={venueKey(m.name)}>
                {m.name} → {m.destination ?? "Lieu libre"}
              </p>
            ))}
            {preview.data.affected.map((e) => (
              <p key={e.id}>
                {e.date} · {e.time} · {e.name} · {e.closed ? "Suspension" : "Rétablissement"}
              </p>
            ))}
          </div>
          <CheckRow
            checked={confirmed}
            onChange={confirm}
            label="J’ai vérifié les anciens noms et les changements de séances."
          />
          <Button
            disabled={!confirmed}
            onClick={() =>
              write.mutate(
                {
                  path: "/venues/apply",
                  body: { revision: base.revision, venues, token: preview.data.token },
                },
                {
                  onSuccess: (r) => {
                    setBase(r);
                    setVenues(r.venues);
                    preview.reset();
                    confirm(false);
                  },
                },
              )
            }
          >
            Confirmer le répertoire
          </Button>
        </Card>
      )}
    </fieldset>
  );
}
