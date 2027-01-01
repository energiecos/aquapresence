import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  dayFr,
  watchBoard,
  watchRules,
  type WatchBoard,
  type WatchRules,
} from "@aquapresence/shared";
import { Card } from "../../components/ui/Card";
import { Select } from "../../components/ui/Select";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { canWriteTeam, useActiveGroups } from "../../db/repository";
import { api } from "../../lib/api";
import { Async, ErrorNote } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";
import { PageHeader } from "../layout/PageHeader";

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

const useWatch = (enabled = true) => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["watch", user?.id, user?.role],
    enabled: !!user && enabled,
    queryFn: ({ signal }) => api("/api/watch", { signal, schema: watchBoard, syncOwner: user?.id }),
    retry: false,
    networkMode: "always",
    gcTime: 0,
  });
};
/** Families to contact, or to contact again. */
export const useAbsences = (enabled: boolean) =>
  useWatch(enabled).data?.items.filter((i) => i.due || (i.state === "pending" && !i.recovered))
    .length ?? 0;

export function AbsencesPage() {
  const { user } = useAuth();
  const [group, select] = useState(""),
    [mode, filter] = useState("active");
  const qc = useQueryClient();
  const teams = useActiveGroups();
  const q = useWatch();
  const write = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api("/api/watch/" + path, { body, schema: watchBoard, syncOwner: user?.id }),
    onSuccess: (data) => qc.setQueryData(["watch", user?.id, user?.role], data),
  });
  return (
    <div className="max-w-4xl">
      <PageHeader />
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
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="chip"
                  aria-label="Dossiers affichés"
                  value={mode}
                  onChange={(e) => filter(e.target.value)}
                >
                  <option value="active">En cours</option>
                  <option value="due">Relances à faire</option>
                  <option value="all">Tous, y compris terminés</option>
                </select>
                <select
                  className="chip"
                  aria-label="Groupe suivi"
                  value={group}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">Tous les groupes</option>
                  {[...new Map(b.items.map((i) => [i.groupId, i.group]))].map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    write.reset();
                    void q.refetch();
                  }}
                >
                  Actualiser
                </button>
              </div>
              <p className="text-sm text-muted">
                {b.season ? `Saison ${b.season}` : "Aucune saison active"} · {items.length} suivi(s)
                · {items.filter((i) => i.due).length} relance(s) à faire. Le suivi repose sur les
                appels terminés. Aucun message n’est envoyé aux familles.
              </p>
              <ErrorNote error={write.error} />
              {write.isSuccess && (
                <p role="status" className="font-medium text-ok">
                  Suivi mis à jour.
                </p>
              )}
              {!items.length && <Card className="text-muted">Personne à suivre ici.</Card>}
              {items.map((i) => (
                <Entry
                  key={i.swimmerId + (i.revision ?? "") + i.lastAbsence}
                  item={i}
                  today={b.today}
                  save={
                    user &&
                    canWriteTeam(
                      user,
                      teams.find((g) => g.id === i.groupId),
                    )
                      ? (body) => write.mutate({ path: "contact", body })
                      : undefined
                  }
                />
              ))}
              {user?.role === "admin" && (
                <Settings
                  key={b.revision}
                  rules={b.rules}
                  save={(rules) =>
                    write.mutate({ path: "settings", body: { revision: b.revision, rules } })
                  }
                />
              )}
            </fieldset>
          );
        }}
      </Async>
    </div>
  );
}
function Settings({ rules, save }: { rules: WatchRules; save: (r: WatchRules) => void }) {
  const [r, set] = useState(rules);
  return (
    <details className="pt-2">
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
function Entry({
  item,
  today,
  save,
}: {
  item: Item;
  today: string;
  save?: (i: Item) => void; // not for another team: read only
}) {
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
      {!save && item.state !== "pending" && (
        <p className="text-sm text-muted">
          {[
            item.contacted && `Contact du ${dayFr(item.contacted)}`,
            item.nextDate && `Relance le ${dayFr(item.nextDate)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {save && (
        <details>
          <summary className="cursor-pointer py-2 font-semibold">
            Contact et relance{item.nextDate ? " · " + dayFr(item.nextDate) : ""}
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
      )}
    </Card>
  );
}
