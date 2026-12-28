import { CoachHours } from "./CoachHours";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { dayFr, toParisDate } from "@aquapresence/shared";
import { Link } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { api } from "../../lib/api";
import { syncNow } from "../../db/sync";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Async, CheckRow } from "../admin/ui";
const path = "/api/replacements";
type Preview = {
  revision: string;
  targets: {
    id: string;
    group: string;
    date: string;
    start: string;
    end: string;
    approval: boolean;
  }[];
};
type Board = {
  requests: {
    id: string;
    owner: string;
    mine: boolean;
    offer: boolean;
    state: "pending" | "open" | "accepted";
    group: string;
    date: string;
    start: string;
    end: string;
    approval: boolean;
    candidate?: string;
    review: boolean;
    withdraw: boolean;
  }[];
  own: { id: string; startDate: string; endDate: string; startTime: string; endTime: string }[];
};
export function useReplacements() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["replacements", user?.id, user?.role],
    enabled: !!user,
    queryFn: ({ signal }) => api<Board>(path, { signal, syncOwner: user?.id }),
    retry: false,
    networkMode: "always",
    gcTime: 0,
    refetchInterval: 30000,
    refetchOnWindowFocus: "always",
  });
}
export function Replacements() {
  const { user } = useAuth();
  const q = useReplacements();
  const qc = useQueryClient();
  const today = toParisDate(new Date().toISOString());
  const [startDate, start] = useState(today),
    [endDate, end] = useState(today),
    [startTime, from] = useState("00:00"),
    [endTime, to] = useState("23:59");
  const [approval, approve] = useState(true),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [note, report] = useState("");
  const [preview, setPreview] = useState<(Preview & { id: string }) | null>(null);
  async function send(id?: string, action?: string, revision?: string) {
    setBusy(true);
    setPreview(null);
    fail("");
    report("");
    try {
      if (id && action === "refresh" && !revision) {
        const result = await api<Preview>(path + "/refresh", {
          syncOwner: user?.id,
          body: { id },
        });
        setPreview({ id, ...result });
        return;
      }
      const result = await api<{ count?: number }>(
        path + (revision ? "/refresh" : id ? "/action" : ""),
        {
          syncOwner: user?.id,
          body: revision
            ? { id, revision }
            : id
              ? { id, action }
              : { startDate, endDate, startTime, endTime, approval },
        },
      );
      report(
        result.count === undefined
          ? "Demande mise à jour."
          : revision
            ? result.count + " nouvelle(s) demande(s) envoyée(s)."
            : result.count + " séance(s) concernée(s).",
      );
      void syncNow(true);
      void qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e) {
      fail(e instanceof Error ? e.message : "Erreur de connexion.");
    } finally {
      await q.refetch();
      setBusy(false);
    }
  }
  const action = (id: string, key: string, label: string) => (
    <Button
      disabled={busy}
      variant={key === "accept" || key === "approve" ? "primary" : "secondary"}
      onClick={() => void send(id, key)}
    >
      {label}
    </Button>
  );
  return (
    <section className="space-y-4">
      <Link className="font-semibold text-brand" to="/messages">
        ← Messages
      </Link>
      <h1 className="text-2xl font-bold">Remplacements</h1>
      {user && <CoachHours key={user.id} owner={user.id} />}
      <Card>
        <details>
          <summary className="cursor-pointer font-semibold py-2">
            Déclarer une indisponibilité
          </summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="space-y-3"
          >
            <p className="text-sm text-muted">
              Une demande par séance déjà prévue sur cette plage quotidienne, pendant 91 jours
              maximum. Les séances verrouillées attendent toujours une validation administrative.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                type="date"
                label="Du"
                value={startDate}
                min={today}
                onChange={(e) => {
                  start(e.target.value);
                  if (endDate < e.target.value) end(e.target.value);
                }}
                required
              />
              <Input
                type="date"
                label="Au"
                value={endDate}
                min={startDate}
                onChange={(e) => end(e.target.value)}
                required
              />
              <Input
                type="time"
                label="De"
                value={startTime}
                onChange={(e) => from(e.target.value)}
                required
              />
              <Input
                type="time"
                label="À"
                value={endTime}
                onChange={(e) => to(e.target.value)}
                required
              />
            </div>
            <CheckRow
              checked={approval}
              onChange={approve}
              label="Faire valider chaque réponse par l’administration"
            />
            <Button type="submit" disabled={busy}>
              Envoyer les demandes
            </Button>
          </form>
        </details>
      </Card>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {note && <p role="status">{note}</p>}
      <Async q={q}>
        {(b) => (
          <>
            {!!b.own.length && (
              <Card className="space-y-3">
                <h2 className="font-bold">Mes indisponibilités</h2>
                <p className="text-sm text-muted">
                  Après une modification du planning, vérifie les séances sans demande de
                  remplacement. Les réponses existantes sont conservées. L’annulation conserve les
                  remplacements déjà attribués.
                </p>
                {b.own.map((a) => (
                  <div key={a.id} className="space-y-2 border-t pt-3">
                    <p className="font-semibold">
                      {dayFr(a.startDate)} – {dayFr(a.endDate)} · {a.startTime}–{a.endTime}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {action(a.id, "refresh", "Vérifier les séances")}
                      {action(a.id, "cancel", "Annuler l’indisponibilité")}
                    </div>
                    {preview?.id === a.id && (
                      <div className="space-y-2">
                        <p role="status">
                          {preview.targets.length
                            ? `Séances sans demande (${preview.targets.length})`
                            : "Aucune nouvelle séance à couvrir."}
                        </p>
                        {!!preview.targets.length && (
                          <>
                            <ul className="list-disc pl-5 text-sm">
                              {preview.targets.map((s) => (
                                <li key={s.id}>
                                  {s.group} · {dayFr(s.date)} · {s.start}–{s.end}
                                  {s.approval && " · Validation administrative requise"}
                                </li>
                              ))}
                            </ul>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                disabled={busy}
                                onClick={() => void send(a.id, "refresh", preview.revision)}
                              >
                                Confirmer l’envoi
                              </Button>
                              <Button
                                variant="secondary"
                                disabled={busy}
                                onClick={() => setPreview(null)}
                              >
                                Fermer l’aperçu
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </Card>
            )}
            <h2 className="font-bold">Demandes à venir</h2>
            {!b.requests.length && <p>Aucune demande pour le moment.</p>}
            {b.requests.map((r) => (
              <Card key={r.id} className="space-y-2">
                <h3 className="font-bold">
                  {r.group} · {dayFr(r.date)} · {r.start}–{r.end}
                </h3>
                <p>
                  {r.owner} ·{" "}
                  {r.state === "accepted"
                    ? "Remplacement confirmé"
                    : r.state === "pending"
                      ? "En attente de validation"
                      : r.approval
                        ? "Recherche avec validation"
                        : "Recherche ouverte"}{" "}
                  {r.candidate && " · " + r.candidate}
                </p>
                <div className="flex flex-wrap gap-2">
                  {r.offer && (
                    <>
                      {action(r.id, "accept", "Accepter")}
                      {action(r.id, "decline", "Décliner")}
                    </>
                  )}
                  {r.review && (
                    <>
                      {action(r.id, "approve", "Valider")}
                      {action(r.id, "reject", "Refuser")}
                    </>
                  )}
                  {r.withdraw && action(r.id, "withdraw", "Retirer ma proposition")}
                </div>
              </Card>
            ))}
          </>
        )}
      </Async>
    </section>
  );
}
