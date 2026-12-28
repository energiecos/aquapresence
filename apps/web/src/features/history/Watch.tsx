import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { watchBoard, watchRules, type WatchBoard, type WatchRules } from "@aquapresence/shared";
import { Card } from "../../components/ui/Card";
import { Select } from "../../components/ui/Select";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { api } from "../../lib/api";
import { Async, ErrorNote } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";

const labels = {
  pending: "À contacter",
  contacted: "Contact établi",
  unanswered: "Sans réponse",
  closed: "Suivi terminé",
};
const fields = {
  consecutive: "Absences consécutives",
  minimum: "Appels minimum pour le taux et les inscrits jamais venus",
  low: "Présence sous (%)",
  days: "Jours sans présence",
  period: "Appels par période à comparer",
  drop: "Baisse minimale (points)",
};
type Item = WatchBoard["items"][number];

export function Watch() {
  const { user } = useAuth();
  const [open, show] = useState(false);
  const [group, select] = useState(""),
    [mode, filter] = useState("active");
  const key = ["watch", user?.id, user?.role];
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: key,
    enabled: !!user && open,
    queryFn: ({ signal }) => api("/api/watch", { signal, schema: watchBoard, syncOwner: user?.id }),
    retry: false,
    networkMode: "always",
    gcTime: 0,
  });
  const write = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api("/api/watch/" + path, { body, schema: watchBoard, syncOwner: user?.id }),
    onSuccess: (data) => qc.setQueryData(key, data),
  });
  return (
    <div className="mb-4 space-y-3">
      <Button variant="secondary" onClick={() => show(!open)}>
        {open ? "Masquer le suivi" : "Suivi des absences"}
      </Button>
      {open && (
        <Async q={q}>
          {(b) => {
            const items = b.items
              .filter((i) => !group || i.groupId === group)
              .filter(
                (i) =>
                  mode === "all" || (mode === "due" ? i.due : i.state !== "closed" && !i.recovered),
              );
            return (
              <fieldset disabled={write.isPending} className="min-w-0 space-y-3">
                <Card className="space-y-3">
                  <h2 className="font-bold">Suivi · {b.season ?? "Aucune saison active"}</h2>
                  <p>
                    Les appels terminés de la saison active alimentent ce suivi, indépendamment des
                    filtres d’historique. Une relance signale une date à revoir. Aucun message n’est
                    envoyé.
                  </p>
                  {user?.role === "admin" && (
                    <Settings
                      key={b.revision}
                      rules={b.rules}
                      save={(rules) =>
                        write.mutate({ path: "settings", body: { revision: b.revision, rules } })
                      }
                    />
                  )}
                  <div className="grid gap-3 md:grid-cols-2">
                    <Select
                      label="Groupe suivi"
                      value={group}
                      onChange={(e) => select(e.target.value)}
                    >
                      <option value="">Tous mes groupes</option>
                      {[...new Map(b.items.map((i) => [i.groupId, i.group]))].map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </Select>
                    <Select
                      label="Dossiers affichés"
                      value={mode}
                      onChange={(e) => filter(e.target.value)}
                    >
                      <option value="active">En cours</option>
                      <option value="due">Relances arrivées à échéance</option>
                      <option value="all">Tous, y compris terminés</option>
                    </Select>
                  </div>
                  <p>
                    {items.length} suivi(s) · {items.filter((i) => i.due).length} relance(s) à faire
                  </p>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      write.reset();
                      void q.refetch();
                    }}
                  >
                    Actualiser les suivis
                  </Button>
                  <ErrorNote error={write.error} />
                  {write.isSuccess && <p role="status">Suivi mis à jour.</p>}
                </Card>
                {items.map((i) => (
                  <Entry
                    key={i.swimmerId + (i.revision ?? "") + i.lastAbsence}
                    item={i}
                    today={b.today}
                    save={(body) => write.mutate({ path: "contact", body })}
                  />
                ))}
              </fieldset>
            );
          }}
        </Async>
      )}
    </div>
  );
}
function Settings({ rules, save }: { rules: WatchRules; save: (r: WatchRules) => void }) {
  const [r, set] = useState(rules);
  return (
    <details>
      <summary className="cursor-pointer py-2 font-semibold">Seuils d’assiduité du club</summary>
      <p>
        Les retards comptent comme présences. Le délai se mesure entre la dernière présence et la
        dernière absence constatée. La baisse compare les deux dernières séries de même taille.
      </p>
      <div className="my-3 grid gap-3 md:grid-cols-2">
        {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
          <Input
            key={k}
            type="number"
            min={k === "low" ? 0 : 1}
            max={k === "period" || k === "minimum" ? 50 : k === "days" ? 365 : 100}
            label={fields[k]}
            value={r[k]}
            onChange={(e) => set({ ...r, [k]: Number(e.target.value) })}
          />
        ))}
        <Select
          label="Absences excusées"
          value={r.excuses}
          onChange={(e) => set({ ...r, excuses: e.target.value as WatchRules["excuses"] })}
        >
          <option value="ignore">Ignorer sans interrompre la série</option>
          <option value="break">Ignorer et interrompre la série</option>
          <option value="absence">Compter comme absence</option>
        </Select>
      </div>
      <Button disabled={!watchRules.safeParse(r).success} onClick={() => save(r)}>
        Enregistrer les seuils
      </Button>
    </details>
  );
}
function Entry({ item, today, save }: { item: Item; today: string; save: (i: Item) => void }) {
  const [draft, set] = useState(item);
  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap justify-between gap-2">
        <strong>
          {item.name} · {item.group}
        </strong>
        <span className={item.due ? "font-bold text-danger" : "text-muted"}>
          {item.due
            ? "À relancer"
            : item.recovered
              ? "Sous les seuils d’alerte"
              : labels[item.state]}
        </span>
      </div>
      <p>
        {item.rate ?? "—"} % de présence · {item.reasons.join(" · ")}
      </p>
      <details>
        <summary className="cursor-pointer py-2 font-semibold">
          Contact et relance{item.nextDate ? " · " + item.nextDate : ""}
        </summary>
        <div className="my-3 grid gap-3 md:grid-cols-3">
          <Select
            label="Résultat du contact"
            value={draft.state}
            onChange={(e) => set({ ...draft, state: e.target.value as Item["state"] })}
          >
            {Object.entries(labels).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
          <Input
            label="Date du contact"
            type="date"
            max={today}
            value={draft.contacted ?? ""}
            onChange={(e) => set({ ...draft, contacted: e.target.value || null })}
          />
          <Input
            label="Prochaine relance"
            type="date"
            disabled={draft.state === "closed"}
            min={draft.contacted ?? undefined}
            value={draft.nextDate ?? ""}
            onChange={(e) => set({ ...draft, nextDate: e.target.value || null })}
          />
        </div>
        <Button
          disabled={
            (draft.state === "contacted" || draft.state === "unanswered") && !draft.contacted
          }
          onClick={() => save(draft)}
        >
          Enregistrer le contact
        </Button>
      </details>
    </Card>
  );
}
