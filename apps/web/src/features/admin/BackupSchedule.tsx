import {
  backupSettings,
  formatDateTimeFr,
  type BackupSettings,
  type BackupPolicy,
} from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { ConfirmIdentity } from "../auth/SessionPanel";
import { WEEKDAYS } from "./lib";
import { Async, ErrorNote } from "./ui";
import { useAdminQuery, useAdminWrite } from "./query";

const path = "/backup-schedule";

export function BackupSchedule() {
  const [saved, setSaved] = useState(false);
  const q = useAdminQuery(["backup-schedule"], path, backupSettings);
  return (
    <Card className="space-y-4">
      <h3 className="text-xl font-bold">Sauvegardes automatiques</h3>
      <ConfirmIdentity />
      <Async q={q}>
        {(data) => (
          <Schedule key={JSON.stringify(data.policy)} data={data} saved={saved} onSave={setSaved} />
        )}
      </Async>
    </Card>
  );
}

function Schedule({
  data,
  saved,
  onSave,
}: {
  data: BackupSettings;
  saved: boolean;
  onSave: (v: boolean) => void;
}) {
  const save = useAdminWrite("PATCH", backupSettings);
  const run = useAdminWrite("POST", backupSettings);
  const [policy, setPolicy] = useState(data.policy);
  const [days, setDays] = useState(String(policy.keepDays));
  const weekly = policy.frequency === "weekly";
  const changed =
    JSON.stringify({ ...policy, keepDays: Number(days) }) !== JSON.stringify(data.policy);
  const busy = save.isPending || run.isPending;
  const invalid = policy.targets.some(
    (id) => !data.destinations.find((d) => d.id === id)?.available,
  );
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    save.mutate(
      { path, body: { ...policy, keepDays: Number(days) } },
      { onSuccess: () => onSave(true) },
    );
  }
  const [message, setMessage] = useState("");
  const destinations = data.destinations;
  return (
    <>
      <form onChange={() => onSave(false)} onSubmit={submit} className="space-y-4">
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Fréquence"
            value={policy.frequency}
            onChange={(e) => {
              const frequency = e.target.value as BackupPolicy["frequency"];
              setPolicy({ ...policy, frequency });
              if (frequency === "weekly" && Number(days) < 7) setDays("7");
            }}
          >
            <option value="6h">Toutes les 6 heures</option>
            <option value="12h">Toutes les 12 heures</option>
            <option value="daily">Tous les jours</option>
            <option value="weekly">Chaque semaine</option>
          </Select>
          {weekly && (
            <Select
              label="Jour de la semaine"
              value={policy.weekday}
              onChange={(e) => setPolicy({ ...policy, weekday: Number(e.target.value) })}
            >
              {WEEKDAYS.map((day, i) => (
                <option key={day} value={i + 1}>
                  {day}
                </option>
              ))}
            </Select>
          )}
          <Input
            label="Heure de référence à Paris"
            type="time"
            required
            value={policy.time}
            onChange={(e) => setPolicy({ ...policy, time: e.target.value })}
          />
          <Input
            label="Conservation en jours"
            type="number"
            min={weekly ? 7 : 1}
            max={365}
            required
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </fieldset>
        <p className="text-sm text-muted">
          Le serveur vérifie les échéances au démarrage puis toutes les 15 minutes. Sur chaque
          destination active, une copie automatique vérifiée permet de retirer les anciennes copies
          au-delà de la durée choisie.
        </p>
        <fieldset disabled={busy} className="space-y-2">
          <legend className="mb-1 font-bold">Emplacements sur le serveur</legend>
          {data.configurationError && (
            <p role="alert" className="text-danger">
              Configuration des volumes incorrecte. Faire vérifier BACKUP_TARGETS sur le serveur.
            </p>
          )}
          {data.encryption === "error" ? (
            <p role="alert" className="text-danger">
              Clé de chiffrement illisible. Aucune copie externe n’est produite tant que
              BACKUP_KEY_FILE n’est pas corrigé sur le serveur.
            </p>
          ) : (
            data.encryption === "off" &&
            policy.targets.length > 0 && (
              <p className="text-warn">
                Les copies externes sont lisibles par toute personne ayant accès au support. Définir
                BACKUP_KEY_FILE sur le serveur pour les chiffrer.
              </p>
            )
          )}
          {destinations.map(({ id, status, available, overdue }) => {
            const local = id === "local";
            const enabled = local || policy.targets.includes(id);
            return (
              <div key={id} className="rounded-xl border border-line px-3 pb-3">
                <label className="flex min-h-12 items-center gap-3 font-semibold wrap-anywhere">
                  <input
                    type="checkbox"
                    className="size-6 shrink-0"
                    disabled={local || (!enabled && !available)}
                    checked={enabled}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        targets: e.target.checked
                          ? [...policy.targets, id]
                          : policy.targets.filter((t) => t !== id),
                      })
                    }
                  />
                  {local ? "Stockage local · toujours actif" : id}
                </label>
                {!available ? (
                  <p className="text-sm font-medium text-danger">
                    Volume non déclaré. Vérifier la configuration du serveur ou décocher cet
                    emplacement.
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-muted wrap-anywhere">
                      {status?.lastSuccess
                        ? "Dernière copie vérifiée le " + formatDateTimeFr(status.lastSuccess)
                        : "Aucune copie vérifiée enregistrée"}
                      {status?.folder && <span className="block">{status.folder}</span>}
                      {!local && status?.lastSuccess && (
                        <span className="block">
                          {status.encrypted ? "Copie chiffrée" : "Copie non chiffrée"}
                        </span>
                      )}
                    </p>
                    {enabled && overdue && (
                      <p className="text-sm text-danger">
                        Sauvegarde automatique en retard de plus d’une heure.
                      </p>
                    )}
                    {status?.error && (
                      <p className="text-sm text-danger">
                        {formatDateTimeFr(status.lastAttempt)} · {status.error}
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })}
          <p className="text-sm text-muted">
            Pour ajouter un NAS ou un autre disque, monter un dossier dédié dans Docker et le
            déclarer dans BACKUP_TARGETS. Voir le guide de sauvegarde.
          </p>
        </fieldset>
        <ErrorNote error={save.error} />
        <Button
          type="submit"
          className="w-full sm:w-auto"
          disabled={busy || invalid || !changed}
          loading={save.isPending}
        >
          Enregistrer la planification
        </Button>
        {saved && !changed && (
          <p role="status" className="text-ok">
            Planification enregistrée.
          </p>
        )}
      </form>
      <div className="space-y-3 border-t border-line pt-4">
        <h4 className="font-bold">Copie immédiate</h4>
        <p className="text-sm text-muted">
          {changed
            ? "Enregistrer les modifications avant de lancer une copie."
            : "La sauvegarde manuelle utilise les emplacements actifs. Elle reste sur le serveur jusqu’à sa suppression par le responsable du stockage."}
        </p>
        <Button
          variant="secondary"
          className="w-full sm:w-auto"
          loading={run.isPending}
          disabled={changed || busy}
          onClick={() => {
            setMessage("");
            run.mutate(
              { path: path + "/run" },
              {
                onSuccess: (result) => {
                  const failures = result.destinations.filter(
                    (d) =>
                      (d.id === "local" || policy.targets.includes(d.id)) &&
                      (!d.available || d.status?.error),
                  );
                  setMessage(
                    failures.length
                      ? "Vérifier les erreurs indiquées pour chaque emplacement."
                      : "Sauvegarde vérifiée sur tous les emplacements actifs.",
                  );
                },
              },
            );
          }}
        >
          Sauvegarder sur le serveur
        </Button>
        <ErrorNote error={run.error} />
        {message && !changed && (
          <p role="status" className="font-medium">
            {message}
          </p>
        )}
      </div>
    </>
  );
}
