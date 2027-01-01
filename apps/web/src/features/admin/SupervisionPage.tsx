import { useMutation, useQuery } from "@tanstack/react-query";
import type { BackupSettings } from "@aquapresence/shared";
import { Link } from "react-router";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Async, ErrorNote } from "./ui";

type Report = {
  version: string;
  checked: string;
  uptime: number;
  disk: { bytes: number; total: number } | null;
  backups: BackupSettings | null;
  security?: { id: string; label: string; state: "ok" | "todo" | "alert"; detail?: string }[];
  activity: {
    name: string;
    contact?: string;
    pull?: string;
    lastError?: string;
    rejected?: number;
  }[];
};
const when = (d?: string) => (d ? new Date(d).toLocaleString("fr-FR") : "Inconnu");
const gb = (n: number) =>
  (n / 2 ** 30).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " Gio";
export function SupervisionPage() {
  const q = useQuery({
    queryKey: ["admin", "supervision"],
    queryFn: ({ signal }) => api<Report>("/api/admin/supervision", { signal }),
    retry: false,
    networkMode: "always",
    refetchInterval: 60000,
    gcTime: 0,
  });
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Supervision</h2>
        <Button variant="secondary" loading={q.isFetching} onClick={() => void q.refetch()}>
          Actualiser
        </Button>
      </div>
      <Async q={q}>
        {(r) => (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              <Card>
                <p className="eyebrow">Application et base accessibles</p>
                <p className="text-xl font-bold">AquaPresence {r.version}</p>
                <p>
                  Vérifié le {when(r.checked)} · Serveur actif depuis {Math.floor(r.uptime / 60)}{" "}
                  min
                </p>
              </Card>
              <Card>
                <p className="eyebrow">Volume de données</p>
                {r.disk ? (
                  <>
                    <strong className="text-xl">{gb(r.disk.bytes)} disponibles</strong>
                    <p>Sur {gb(r.disk.total)}</p>
                    {r.disk.bytes < r.disk.total / 10 && (
                      <p className="text-danger">Moins de 10 % d’espace libre</p>
                    )}
                  </>
                ) : (
                  <p>Mesure indisponible</p>
                )}
              </Card>
            </div>
            {r.security && (
              <Card className="space-y-2">
                <h3 className="font-bold">Sécurité de l’installation</h3>
                <p className="text-sm text-muted">
                  Points que le serveur peut vérifier seul. Les mises à jour du NAS, son pare-feu et
                  le certificat restent à contrôler séparément.
                </p>
                <ul className="divide-y divide-line">
                  {r.security.map((s) => (
                    <li key={s.id} className="py-2">
                      <strong>{s.label}</strong> ·{" "}
                      <span
                        className={
                          s.state === "ok"
                            ? "text-ok"
                            : s.state === "alert"
                              ? "text-danger"
                              : "text-warn"
                        }
                      >
                        {s.state === "ok"
                          ? "En place"
                          : s.state === "alert"
                            ? "À corriger"
                            : "À vérifier"}
                      </span>
                      {s.detail && <p className="text-sm">{s.detail}</p>}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            <Card className="space-y-3">
              <h3 className="font-bold">Dernières copies vérifiées</h3>
              {(!r.backups || r.backups.configurationError) && (
                <p role="alert" className="text-danger">
                  Configuration des sauvegardes à vérifier sur le serveur.
                </p>
              )}
              {r.backups && !r.backups.policy.targets.length && (
                <p className="text-warn">
                  Aucune copie hors du serveur n’est gérée par l’application. Vérifier la copie
                  externe du club : une panne du volume emporterait la base et ses sauvegardes.
                </p>
              )}
              {r.backups?.encryption === "error" && (
                <p role="alert" className="text-danger">
                  Clé de chiffrement des copies externes à vérifier sur le serveur.
                </p>
              )}
              {r.backups?.destinations
                .filter((d) => d.id === "local" || r.backups?.policy.targets.includes(d.id))
                .map((d) => {
                  const warning = !d.available
                    ? "Cible non configurée"
                    : d.status?.error
                      ? "Dernier essai en échec"
                      : d.overdue
                        ? "Sauvegarde automatique en retard de plus d’une heure"
                        : !d.status?.lastSuccess
                          ? "Aucune réussite enregistrée"
                          : "";
                  return (
                    <div key={d.id} className="border-t border-line pt-2">
                      <strong>{d.id === "local" ? "Serveur local" : d.id}</strong> ·{" "}
                      {when(d.status?.lastSuccess)}
                      {d.id !== "local" &&
                        d.status?.lastSuccess &&
                        (d.status.encrypted ? " · Chiffrée" : " · Non chiffrée")}
                      {warning && <p className="text-danger">{warning}</p>}
                      <TargetCheck key={d.id + d.status?.folder} id={d.id} />
                    </div>
                  );
                })}
              <Link
                className="inline-flex min-h-11 items-center font-semibold text-brand"
                to="/admin/sauvegardes"
              >
                Ouvrir les sauvegardes ›
              </Link>
            </Card>
            <Card>
              <h3 className="font-bold">Synchronisations par compte</h3>
              <p className="mb-3 text-sm text-muted">
                Derniers contacts sur 30 jours, tous appareils confondus. Les lectures rapprochées
                sont regroupées sur une minute. Un téléphone hors réseau ne peut pas signaler ses
                erreurs. Un contact ancien ne signifie pas une panne.
              </p>
              {r.activity.map((a, i) => (
                <div key={i} className="border-t border-line py-3 text-sm">
                  <strong className="text-base">{a.name}</strong> · Dernier contact{" "}
                  {when(a.contact)}
                  {a.contact && Date.parse(r.checked) - Date.parse(a.contact) > 86400000
                    ? " · Plus de 24 h"
                    : ""}
                  <p>Dernière lecture réussie · {when(a.pull)}</p>
                  {a.lastError && (
                    <p className="text-warn">Dernière erreur ou refus · {when(a.lastError)}</p>
                  )}
                  {!!a.rejected && <p>Dernier envoi avec {a.rejected} changement(s) refusé(s)</p>}
                </div>
              ))}
            </Card>
          </>
        )}
      </Async>
    </section>
  );
}

function TargetCheck({ id }: { id: string }) {
  const check = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: () =>
      api<{ id: string; checked: string; bytes: number | null; ok: boolean }>(
        "/api/admin/supervision/check",
        { body: { id } },
      ),
  });
  return (
    <div className="mt-2 text-sm">
      <Button variant="secondary" loading={check.isPending} onClick={() => check.mutate()}>
        Contrôler la copie · {id}
      </Button>
      <ErrorNote error={check.error} />
      {check.data && (
        <p role="status" className={check.data.ok ? "text-brand" : "text-danger"}>
          {when(check.data.checked)} ·{" "}
          {check.data.ok ? "Intégrité vérifiée" : "Copie absente, illisible ou invalide"} ·{" "}
          {check.data.bytes === null ? "Espace indisponible" : gb(check.data.bytes) + " libres"}
        </p>
      )}
    </div>
  );
}
