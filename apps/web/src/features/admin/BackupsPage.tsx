import { backupFolders, formatDateTimeFr, passwordSchema } from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { db } from "../../db/dexie";
import { api, apiFile } from "../../lib/api";
import { saveBlob } from "../../lib/download";
import { useAuth } from "../auth/AuthContext";
import { BackupSchedule } from "./BackupSchedule";
import { useAdminQuery } from "./query";
import { ErrorNote } from "./ui";

type Preview = {
  token: string;
  createdAt: string;
  groups: number;
  swimmers: number;
  sessions: number;
  archives: number;
};
type Mode = "download" | "restore" | "local";

function Transfer({
  mode,
  close,
  success,
  folder,
}: {
  folder: string;
  mode: Mode;
  close(): void;
  success(): void;
}) {
  const { logout } = useAuth();
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const download = mode === "download";
  const local = mode === "local";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (k: string) => String(form.get(k) ?? "");
    const password = text("password"),
      passphrase = text("passphrase");
    setError(null);
    setBusy(true);
    try {
      if (!local && !passwordSchema.safeParse(passphrase).success)
        throw Error("La phrase de sauvegarde doit contenir de 15 à 200 caractères.");
      if (download) {
        if (passphrase !== text("repeat")) throw Error("Les deux phrases ne correspondent pas.");
        const f = await apiFile("/api/admin/backup-pc", { body: { password, passphrase } });
        saveBlob(f.blob, f.name);
        success();
        return;
      }
      const file = form.get("file");
      if (!local && (!(file instanceof File) || !file.size || file.size > 64 * 1024 * 1024))
        throw Error("Choisis un fichier .aqua valide de 64 Mio maximum.");
      if (preview && (await db.outbox.count()))
        throw Error("Termine la synchronisation et règle les conflits sur cet appareil.");
      const meta = preview
        ? {
            action: "restore",
            token: preview.token,
            confirm: text("confirm"),
            password,
            passphrase,
          }
        : { action: "preview", passphrase };
      const url = local ? "/api/admin/restore-local" : "/api/admin/restore-pc";
      const body = local
        ? { ...meta, folder }
        : new Blob([JSON.stringify(meta) + "\n", file as File], {
            type: "application/x-aquapresence",
          });
      if (!preview) {
        setPreview(await api<Preview>(url, { body }));
        return;
      }
      await api(url, { body });
      await logout();
      window.location.replace("/connexion");
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      title={
        local
          ? "Restaurer une copie serveur"
          : download
            ? "Télécharger une sauvegarde"
            : "Restaurer depuis un fichier"
      }
      open
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form className="space-y-4" onSubmit={submit}>
        {local ? (
          <p className="wrap-anywhere">Dossier sélectionné · {folder}</p>
        ) : download ? (
          <p>
            Choisis une phrase secrète différente de ton mot de passe. Conserve-la à part. Elle est
            indispensable pour ouvrir le fichier.
          </p>
        ) : (
          <>
            <p>Choisis une copie .aqua de confiance. La vérification ne modifie aucune donnée.</p>
            <Input
              className="min-w-0 max-w-full py-3 text-sm"
              required
              type="file"
              accept=".aqua"
              name="file"
              label="Fichier de sauvegarde"
              onChange={() => {
                setPreview(undefined);
                setError(null);
              }}
            />
          </>
        )}
        {!local && (
          <Input
            type="password"
            autoComplete="new-password"
            name="passphrase"
            label="Phrase de sauvegarde (15 caractères minimum)"
            required
            maxLength={200}
            onChange={() => setPreview(undefined)}
          />
        )}
        {download && (
          <Input
            type="password"
            autoComplete="new-password"
            name="repeat"
            label="Confirmer la phrase"
            required
            maxLength={200}
          />
        )}
        {preview && (
          <>
            <div className="rounded-xl bg-brand/10 p-4" role="status">
              <p className="font-bold">Copie vérifiée du {formatDateTimeFr(preview.createdAt)}</p>
              <p>
                {preview.groups} groupes · {preview.swimmers} fiches de nageurs · {preview.sessions}{" "}
                séances · {preview.archives} fichiers d’archives
              </p>
            </div>
            <p className="font-semibold text-danger">
              Les données du club et les archives seront remplacées. Les comptes, mots de passe et
              délégations actuels restent en place. Les anciens comptes inconnus seront inactifs.
              Tous les appareils seront déconnectés. Reconnecte-toi avec ton compte actuel et
              vérifie les affectations. Les PDF programmés devront être régénérés.
            </p>
            <p>
              Synchronise les appareils et interromps les saisies. Une copie de sécurité sera créée
              sur le serveur avant le remplacement. Le journal actuel est conservé.
            </p>
            <Input
              name="confirm"
              required
              label="Saisis RESTAURER pour confirmer"
              autoComplete="off"
              pattern="RESTAURER"
            />
          </>
        )}
        {(download || preview) && (
          <Input
            type="password"
            autoComplete="current-password"
            name="password"
            label="Mot de passe administrateur actuel"
            required
            maxLength={200}
          />
        )}
        <ErrorNote error={error} />
        <div className="grid gap-2">
          <Button type="submit" variant={preview ? "danger" : "primary"} loading={busy}>
            {download
              ? "Télécharger le fichier .aqua"
              : preview
                ? "Restaurer les données"
                : local
                  ? "Vérifier la copie serveur"
                  : "Vérifier le fichier"}
          </Button>
          {preview && (
            <Button
              disabled={busy}
              variant="secondary"
              onClick={() => {
                setPreview(undefined);
                setError(null);
              }}
            >
              Recommencer la vérification
            </Button>
          )}
          <Button disabled={busy} variant="ghost" onClick={close}>
            Annuler
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

export function BackupsPage() {
  const [mode, open] = useState<Mode>();
  const copies = useAdminQuery(["local-copies"], "/backup-local", backupFolders);
  const [folder, choose] = useState("");
  const [started, setStarted] = useState(false);
  return (
    <div className="space-y-5">
      <h2 className="text-2xl font-bold">Sauvegardes et restauration</h2>
      <Card className="space-y-4">
        <h3 className="text-xl font-bold">Copie sur mon ordinateur</h3>
        <p>
          Le fichier chiffré .aqua contient les données du club reçues par le serveur et les
          archives de saison. Les réglages du serveur restent sur place.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() => {
              setStarted(false);
              open("download");
            }}
          >
            Sauvegarder sur mon PC
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setStarted(false);
              open("restore");
            }}
          >
            Restaurer depuis mon PC
          </Button>
        </div>
        {started && (
          <p role="status" className="text-ok">
            Téléchargement lancé. Vérifie la présence du fichier et garde la phrase à part.
          </p>
        )}
        <p className="text-sm text-muted">
          Limite de 64 Mio de données avant compression. Pour une reprise complète du serveur,
          utilise les dossiers de sauvegarde ci-dessous et le guide de restauration.
        </p>
      </Card>
      <BackupSchedule />
      <Card className="space-y-3">
        <h3 className="text-xl font-bold">Restaurer une sauvegarde du serveur</h3>
        <p className="text-sm text-muted">
          Choisis un dossier complet du stockage local. Pour une copie externe, rapatrie le dossier
          complet dans data/backups avant d’actualiser.
        </p>
        <ErrorNote error={copies.error} />
        {copies.data?.folders.length ? (
          <Select
            label="Dossier local"
            className="min-w-0 max-w-full"
            value={folder}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Choisir une copie…</option>
            {copies.data.folders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        ) : copies.isSuccess ? (
          <p>Aucune sauvegarde locale disponible.</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={!copies.data?.folders.includes(folder)}
            onClick={() => open("local")}
          >
            Restaurer depuis le serveur
          </Button>
          <Button variant="ghost" loading={copies.isFetching} onClick={() => void copies.refetch()}>
            Actualiser la liste
          </Button>
        </div>
      </Card>
      {mode && (
        <Transfer
          mode={mode}
          folder={folder}
          close={() => open(undefined)}
          success={() => {
            open(undefined);
            setStarted(true);
          }}
        />
      )}
    </div>
  );
}
