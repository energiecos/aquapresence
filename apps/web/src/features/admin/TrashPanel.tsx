import type { TrashEntry, TrashList } from "@aquapresence/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { api } from "../../lib/api";
import { ConfirmIdentity } from "../auth/SessionPanel";
import { useAdminWrite } from "./query";
import { Async, ErrorNote } from "./ui";

const date = (v: string) =>
  new Date(v).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    dateStyle: "short",
    timeStyle: "short",
  });
export function TrashPanel() {
  const [open, show] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => show(true)}>
        Corbeille
      </Button>
      <Sheet open={open} onClose={() => show(false)} title="Corbeille du club">
        {open && <Contents />}
      </Sheet>
    </>
  );
}

function Contents() {
  const q = useQuery({
    queryKey: ["admin", "trash"],
    queryFn: () => api<TrashList>("/api/admin/trash"),
    gcTime: 0,
    retry: false,
  });
  const [message, tell] = useState("");
  const [filter, search] = useState("");
  const [selected, select] = useState<{ id: string; action: "restore" | "purge" }>();
  const [word, type] = useState("");
  const write = useAdminWrite("POST");
  function clear() {
    tell("");
    select(undefined);
    type("");
    write.reset();
  }
  function act(entry: TrashEntry, action: "restore" | "purge") {
    clear();
    select({ id: entry.id, action });
  }
  function confirm() {
    if (!selected) return;
    const { id, action } = selected;
    write.mutate(
      { path: "/trash/" + id, body: { action, confirm: word } },
      {
        onSuccess: () => {
          clear();
          tell(action === "purge" ? "Copie supprimée définitivement." : "Restauration terminée.");
        },
      },
    );
  }
  return (
    <Async q={q}>
      {(data) => (
        <div className="space-y-4">
          <p>
            {data.automatic
              ? "Les éléments arrivés à échéance seront supprimés définitivement au démarrage du serveur puis chaque jour."
              : "Les éléments retirés restent récupérables jusqu’à leur purge manuelle."}{" "}
            L’archivage simple reste disponible dans chaque liste.
          </p>
          <ConfirmIdentity />
          <details>
            <summary className="cursor-pointer font-semibold min-h-11">
              Délai avant purge · {data.days} jours
            </summary>
            <form
              key={data.days}
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                clear();
                const days = Number(new FormData(e.currentTarget).get("days"));
                write.mutate(
                  { path: "/trash/delay", body: { days, previous: data.days } },
                  { onSuccess: () => tell("Délai enregistré pour les prochains retraits.") },
                );
              }}
            >
              <Input
                type="number"
                label="Jours de protection des prochains retraits"
                min={1}
                max={365}
                defaultValue={data.days}
                required
                name="days"
              />
              <Button type="submit" disabled={write.isPending}>
                Enregistrer le délai
              </Button>
            </form>
          </details>
          <Input
            type="search"
            label="Filtrer la corbeille"
            value={filter}
            onChange={(e) => {
              search(e.target.value);
              clear();
            }}
            disabled={write.isPending}
          />
          {message && <p role="status">{message}</p>}
          <ErrorNote error={write.error} />
          {!data.items.length && <p>La corbeille est vide.</p>}
          <ul className="space-y-4">
            {data.items
              .filter((e) =>
                e.label.toLocaleLowerCase("fr").includes(filter.trim().toLocaleLowerCase("fr")),
              )
              .map((e) => (
                <li
                  key={e.id}
                  className="rounded-xl border border-line p-3 space-y-2 wrap-anywhere"
                >
                  <strong>
                    {e.kind === "group" ? "Groupe" : "Nageur"} · {e.label}
                  </strong>
                  <p className="text-sm">{e.summary}</p>
                  <p className="text-sm text-muted">
                    Retrait par {e.author} le {date(e.createdAt)} · Purge possible dès le{" "}
                    {date(e.purgeAfter)} (Paris)
                  </p>
                  {selected?.id !== e.id ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        disabled={write.isPending}
                        onClick={() => act(e, "restore")}
                      >
                        Restaurer
                      </Button>
                      <Button
                        variant="ghost"
                        className="text-danger"
                        disabled={write.isPending || e.purgeAfter > data.now}
                        onClick={() => act(e, "purge")}
                      >
                        Purger
                      </Button>
                    </div>
                  ) : (
                    <>
                      {selected.action === "purge" ? (
                        <>
                          <p className="text-danger">
                            La copie et ses données seront irrécupérables depuis cette corbeille.
                            Les anciennes sauvegardes ne sont pas modifiées.
                          </p>
                          <Input
                            label="Recopie PURGER pour confirmer"
                            value={word}
                            autoComplete="off"
                            onChange={(event) => type(event.target.value)}
                          />
                        </>
                      ) : (
                        <p>
                          Cette action rétablit les données et les accès de l’équipe concernée.
                          Vérifie le planning et les droits après restauration.
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          loading={write.isPending}
                          variant={selected.action === "purge" ? "danger" : "primary"}
                          disabled={selected.action === "purge" && word !== "PURGER"}
                          onClick={confirm}
                        >
                          {selected.action === "purge"
                            ? "Confirmer la purge"
                            : "Confirmer la restauration"}
                        </Button>
                        <Button variant="ghost" disabled={write.isPending} onClick={clear}>
                          Annuler
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              ))}
          </ul>
        </div>
      )}
    </Async>
  );
}
