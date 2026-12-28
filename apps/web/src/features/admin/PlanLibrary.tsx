import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  dayFr,
  planInput,
  type PlannerInfo,
  type Proposal,
  type PublishedPlan,
  type Scenario,
  type Withdrawal,
} from "@aquapresence/shared";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { syncNow } from "../../db/sync";

const url = "/api/admin/planner";
const field = "mt-1 block w-full min-w-0 rounded-xl bg-surface border border-line p-2 min-h-11";
const local = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

export function checkReferences(info: PlannerInfo, p: Proposal) {
  const missing = [
    ...(!info.seasons.some((s) => s.id === p.seasonId)
      ? ["Saison clôturée ou inconnue " + p.seasonId]
      : []),
    ...p.teams
      .filter((t) => !info.groups.some((g) => g.id === t.id))
      .map((t) => "Groupe archivé ou inconnu " + t.id),
    ...p.teams.flatMap((t) =>
      (t.fixed ?? [])
        .filter(
          (f) =>
            !info.groups.find((g) => g.id === t.id)?.team.includes(f.coachId) ||
            !info.coaches.some((c) => c.id === f.coachId),
        )
        .map((f) => "Coach du créneau fixe hors équipe " + f.coachId),
    ),
    ...p.coaches
      .filter((c) => !info.coaches.some((a) => a.id === c.id))
      .map((c) => "Coach inactif ou inconnu " + c.id),
  ];
  if (missing.length)
    throw Error(missing.join(" · ") + ". Corrige ces références avant de charger le scénario.");
}

export function WithdrawalSummary({ preview }: { preview: Withdrawal }) {
  const keep = preview.items.filter((i) => i.reason);
  const drop = preview.items.filter((i) => !i.reason);
  const line = (i: Withdrawal["items"][number]) => (
    <li key={i.id} className="py-1">
      {dayFr(i.date)} · {i.start} · {i.group}
      {i.reason && " · " + i.reason}
    </li>
  );
  return (
    <div className="rounded-xl border border-line p-3 space-y-2 break-words">
      <strong>{preview.title}</strong>
      <p>
        {drop.length} à retirer · {keep.length} protégées · {preview.missing} introuvables
      </p>
      {!!keep.length && <ul className="max-h-52 overflow-auto">{keep.map(line)}</ul>}
      {!!drop.length && (
        <details>
          <summary className="cursor-pointer font-semibold">
            Voir toutes les séances à retirer
          </summary>
          <ul className="max-h-64 overflow-auto">{drop.map(line)}</ul>
        </details>
      )}
    </div>
  );
}

type Props = {
  p: Proposal;
  info: PlannerInfo;
  load: (proposal: Proposal) => void;
  replace: string;
  change: (id: string) => void;
  wait: (busy: boolean) => void;
};
export function PlanLibrary({ p, info, load, replace, change, wait }: Props) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "planner-library"],
    queryFn: () => api<{ scenarios: Scenario[]; publications: PublishedPlan[] }>(url + "/library"),
    retry: false,
  });
  const [current, select] = useState<Scenario>();
  const [name, rename] = useState("");
  const [selected, choose] = useState("");
  const [version, setVersion] = useState("");
  const [preview, review] = useState<Withdrawal>();
  const [message, tell] = useState("");
  const [error, warn] = useState("");
  const list = q.data?.scenarios.filter((s) => s.seasonId === p.seasonId) ?? [];
  const picked = list.find((s) => s.id === selected);
  const batches = q.data?.publications.filter((b) => b.seasonId === p.seasonId) ?? [];
  async function run(task: () => Promise<void>) {
    wait(true);
    tell("");
    warn("");
    try {
      await task();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Opération impossible.");
      void q.refetch();
    } finally {
      wait(false);
    }
  }
  async function save(edit?: Scenario) {
    const parsed = planInput.safeParse(p);
    if (!parsed.success) throw Error("Complète les critères et sélectionne au moins un groupe.");
    checkReferences(info, parsed.data);
    const result = await api<Scenario>(url + "/scenarios", { body: { name, proposal: p, edit } });
    select(result);
    choose(result.id);
    setVersion("");
    rename(result.name);
    tell("Scénario enregistré · version " + result.revision);
    await q.refetch();
  }
  async function open() {
    const result = await api<Scenario & { proposal: Proposal }>(
      url + "/scenarios/" + selected + (version ? "?version=" + version : ""),
    );
    checkReferences(info, result.proposal);
    load(result.proposal);
    change("");
    review(undefined);
    select(
      version
        ? undefined
        : {
            id: result.id,
            author: result.author,
            revision: result.revision,
            name: result.name,
            seasonId: result.seasonId,
            updatedAt: result.updatedAt,
          },
    );
    rename(result.name);
    tell(
      "Version " +
        result.revision +
        " chargée · " +
        result.author +
        " · " +
        local(result.updatedAt) +
        (version ? ". Utilise un nouveau nom pour garder cette copie." : ""),
    );
  }
  async function withdraw(id: string, token?: string) {
    review(undefined);
    if (!token) {
      review(await api<Withdrawal>(url + "/withdraw", { body: { id } }));
      return;
    }
    const { removed } = await api<{ removed: number }>(url + "/withdraw", { body: { id, token } });
    change("");
    tell(removed + " séances retirées.");
    void qc.invalidateQueries();
    void syncNow(true);
  }
  return (
    <Card className="space-y-3">
      <h3 className="text-lg font-bold">Scénarios de la saison</h3>
      {q.isError && (
        <p role="alert">
          Bibliothèque indisponible.{" "}
          <Button variant="ghost" onClick={() => void q.refetch()}>
            Réessayer
          </Button>
        </p>
      )}
      {!!list.length && (
        <div className="grid gap-2 sm:grid-cols-3 items-end">
          <label className="min-w-0">
            Scénario enregistré
            <select
              className={field}
              value={selected}
              onChange={(e) => {
                choose(e.target.value);
                setVersion("");
              }}
            >
              <option value="">Choisir un scénario</option>
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · v{s.revision} · {s.author}
                </option>
              ))}
            </select>
          </label>
          <label>
            Révision
            <select className={field} value={version} onChange={(e) => setVersion(e.target.value)}>
              <option value="">Dernière version</option>
              {picked &&
                Array.from({ length: picked.revision - 1 }, (_, i) => picked.revision - 1 - i).map(
                  (n) => (
                    <option key={n} value={n}>
                      Version {n} · copie
                    </option>
                  ),
                )}
            </select>
          </label>
          <Button disabled={!picked} variant="secondary" onClick={() => void run(open)}>
            Charger les paramètres
          </Button>
        </div>
      )}
      <p className="text-sm text-muted">
        Le chargement remplace les critères en cours. Les simulations sont partagées entre
        administrateurs.
      </p>
      <label className="block">
        Nom du scénario
        <input
          className={field}
          maxLength={100}
          value={name}
          onChange={(e) => rename(e.target.value)}
          placeholder="Ex. Rentrée du lundi"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={!name.trim()} onClick={() => void run(() => save())}>
          Enregistrer un nouveau scénario
        </Button>
        {current && (
          <Button
            variant="secondary"
            disabled={!name.trim()}
            onClick={() => void run(() => save(current))}
          >
            Mettre à jour « {current.name} » (v{current.revision})
          </Button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="text-danger break-words" role="alert">
          {error}
        </p>
      )}
      {!!batches.length && (
        <details className="space-y-3">
          <summary className="font-bold cursor-pointer">
            Publications de la saison ({batches.length})
          </summary>
          <p className="text-sm">
            Le remplacement retire toutes les séances modifiables de la publication sélectionnée,
            même hors des dates du nouveau calcul. Vérifie la liste avant de publier.
          </p>
          {batches.map((b) => (
            <div key={b.id} className="border-t border-line pt-3 space-y-2 break-words">
              <strong>
                {b.title} · {b.created} séances
              </strong>
              <p className="text-sm text-muted">
                {b.author} · {local(b.publishedAt)}
              </p>
              {b.withdrawnAt ? (
                <p>
                  {b.removed} retirées le {local(b.withdrawnAt)}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      review(undefined);
                      change(replace === b.id ? "" : b.id);
                    }}
                  >
                    {replace === b.id ? "Ne plus remplacer" : "Remplacer au prochain calcul"}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      change("");
                      void run(() => withdraw(b.id));
                    }}
                  >
                    Préparer le retrait
                  </Button>
                </div>
              )}
              {preview?.id === b.id && (
                <>
                  <WithdrawalSummary preview={preview} />
                  <Button
                    variant="danger"
                    disabled={!preview.items.some((i) => !i.reason)}
                    onClick={() => void run(() => withdraw(b.id, preview.token))}
                  >
                    Confirmer le retrait
                  </Button>
                  <Button variant="ghost" onClick={() => review(undefined)}>
                    Annuler
                  </Button>
                </>
              )}
            </div>
          ))}
        </details>
      )}
      {replace && (
        <p role="status" className="font-semibold">
          Remplacement prévu · {batches.find((b) => b.id === replace)?.title}{" "}
          <Button variant="ghost" onClick={() => change("")}>
            Annuler le remplacement
          </Button>
        </p>
      )}
    </Card>
  );
}
