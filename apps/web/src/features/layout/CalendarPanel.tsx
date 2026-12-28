import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { api, apiFile } from "../../lib/api";
import { saveBlob } from "../../lib/download";
import { Async, CheckRow, ErrorNote } from "../admin/ui";

export function CalendarPanel({ owner }: { owner: string }) {
  const qc = useQueryClient();
  const [open, show] = useState(false),
    [agreed, agree] = useState(false),
    [copied, mark] = useState(false);
  const key = ["calendar", owner];
  const opts = { syncOwner: owner };
  const q = useQuery({
    queryKey: key,
    enabled: open,
    networkMode: "always",
    retry: false,
    gcTime: 0,
    queryFn: ({ signal }) => api<{ created: string | null }>("/api/calendar", { ...opts, signal }),
  });
  const download = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: async () => {
      const r = await apiFile("/api/calendar.ics", opts);
      saveBlob(r.blob, r.name);
    },
  });
  const change = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: (action: "revoke" | "subscribe") =>
      api<{ created: string | null; token: string | null }>("/api/calendar", {
        ...opts,
        body: { action },
      }),
    onSuccess: (r) => {
      qc.setQueryData(key, { created: r.created });
      mark(false);
      agree(false);
    },
  });
  const url =
    change.data?.token && q.data?.created === change.data.created
      ? location.origin + "/api/calendar/feed/" + change.data.token + ".ics"
      : "";
  return (
    <Card className="space-y-3">
      <Button
        aria-expanded={open}
        variant="secondary"
        onClick={() => {
          show(!open);
          change.reset();
          mark(false);
          agree(false);
        }}
      >
        Mon agenda personnel
      </Button>
      {open && (
        <Async q={q}>
          {(r) => (
            <fieldset disabled={change.isPending} className="min-w-0 space-y-3">
              <p>
                Mes séances attribuées depuis sept jours et pour les 90 prochains jours. Les
                créneaux à venir peuvent encore changer.
              </p>
              <Button
                variant="secondary"
                loading={download.isPending}
                onClick={() => download.mutate()}
              >
                Télécharger une copie ICS
              </Button>
              <p className="text-sm text-muted">
                Une copie importée reste fixe. Un abonnement en lecture seule suit les changements
                selon le délai de votre agenda. Vérifier les urgences dans l’application.
              </p>
              <ErrorNote error={download.error} />
              <h3 className="font-bold">Abonnement personnel</h3>
              {r.created && (
                <>
                  <p>
                    Lien actif depuis le {new Date(r.created).toLocaleDateString("fr-FR")}. À
                    renouveler après 365 jours.
                  </p>
                  <Button variant="danger" onClick={() => change.mutate("revoke")}>
                    Révoquer le lien
                  </Button>
                </>
              )}
              {url ? (
                <>
                  <Input
                    label="Lien privé à conserver maintenant"
                    readOnly
                    value={url}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void navigator.clipboard
                        ?.writeText(url)
                        .then(() => mark(true))
                        .catch(() => mark(false))
                    }
                  >
                    {copied ? "Lien copié" : "Copier le lien"}
                  </Button>
                  <p>
                    Ajouter ce lien comme calendrier par URL dans Google Agenda sur ordinateur,
                    Outlook ou Apple Calendrier. Une fois ce panneau fermé, seul un nouveau lien
                    pourra être créé.
                  </p>
                </>
              ) : window.isSecureContext ? (
                <>
                  <CheckRow
                    label="Toute personne ou service disposant du lien pourra lire les horaires, groupes et lieux. Je souhaite créer ce lien privé et invalider le précédent."
                    checked={agreed}
                    onChange={agree}
                  />
                  <Button disabled={!agreed} onClick={() => change.mutate("subscribe")}>
                    {r.created ? "Remplacer le lien" : "Créer le lien privé"}
                  </Button>
                </>
              ) : (
                <p>Utiliser HTTPS pour créer un lien.</p>
              )}
              <ErrorNote error={change.error} />
            </fieldset>
          )}
        </Async>
      )}
    </Card>
  );
}
