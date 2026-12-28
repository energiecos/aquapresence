import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Card } from "../../components/ui/Card";
import { api } from "../../lib/api";
import { saveBlob } from "../../lib/download";

const path = "/api/auth/mfa";
export function MfaPanel() {
  const status = useQuery({
    queryKey: ["admin-mfa"],
    queryFn: () => api<{ enabled: boolean; required?: boolean }>(path),
    retry: false,
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: false,
  });
  const [editing, edit] = useState(false);
  const [setup, setSetup] = useState<{ secret: string; uri: string }>();
  const [codes, setCodes] = useState<string[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const enabled = status.data?.enabled;
  function close() {
    edit(false);
    setSetup(undefined);
    setError("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const password = String(data.get("password"));
    const otp = String(data.get("otp")).trim();
    setBusy(true);
    setError("");
    try {
      if (!enabled && !setup) {
        setSetup(
          await api<{ secret: string; uri: string }>(path + "/setup", { body: { password } }),
        );
        return;
      }
      if (enabled) await api(path + "/disable", { body: { password, otp } });
      else
        setCodes(
          (await api<{ codes: string[] }>(path + "/confirm", { body: { password, otp } })).codes,
        );
      close();
      await status.refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Opération impossible.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="min-w-0 space-y-3">
      <h2 className="text-lg font-bold">Double authentification</h2>
      {codes ? (
        <>
          <p role="status">
            Activée. Conserve ces codes à usage unique en lieu sûr. Ils ne seront plus affichés.
          </p>
          <ul className="font-mono text-sm">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <Button
            onClick={() =>
              saveBlob(new Blob([codes.join("\n")], { type: "text/plain" }), "codes-secours.txt")
            }
          >
            Télécharger les codes
          </Button>
          <Button onClick={() => setCodes(undefined)}>J’ai conservé mes codes</Button>
        </>
      ) : status.isError ? (
        <Button onClick={() => void status.refetch()}>État indisponible · Réessayer</Button>
      ) : enabled === undefined ? (
        <p>Vérification…</p>
      ) : !editing ? (
        <>
          <p className="text-muted">
            {enabled
              ? "Activée sur ton compte."
              : status.data?.required
                ? "Un code sera demandé après ton mot de passe à chaque connexion."
                : "Facultative. Un code sera demandé après ton mot de passe à chaque connexion."}
          </p>
          {enabled && status.data?.required ? (
            <Button onClick={() => window.location.reload()}>Continuer</Button>
          ) : (
            <Button disabled={busy} onClick={() => edit(true)}>
              {enabled ? "Désactiver" : "Activer"} la double authentification
            </Button>
          )}
        </>
      ) : (
        <form className="space-y-3" onSubmit={submit}>
          <Input
            label="Mot de passe actuel"
            type="password"
            autoComplete="current-password"
            name="password"
            required
            maxLength={200}
          />
          {setup && (
            <>
              <p>
                Scanne ce QR code dans ton application d’authentification ou saisis cette clé dans
                les 10 minutes.
              </p>
              <QRCodeSVG
                value={setup.uri}
                size={192}
                marginSize={4}
                title="Configuration du compte"
              />
              <code className="block break-all select-all">{setup.secret}</code>
            </>
          )}
          {(enabled || setup) && (
            <>
              <Input
                name="otp"
                required
                autoComplete="one-time-code"
                label={enabled ? "Code de vérification ou de secours" : "Code à 6 chiffres"}
                maxLength={enabled ? 32 : 6}
              />
              <p className="text-sm text-muted">Les autres appareils seront déconnectés.</p>
            </>
          )}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>
              {enabled
                ? "Confirmer la désactivation"
                : setup
                  ? "Confirmer l’activation"
                  : "Afficher le QR code"}
            </Button>
            <Button disabled={busy} type="button" onClick={close}>
              Annuler
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
