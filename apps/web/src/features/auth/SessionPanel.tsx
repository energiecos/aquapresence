import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { api } from "../../lib/api";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { localPush } from "../layout/push";
import { useAuth } from "./AuthContext";
import { lockId } from "./device";

export function SessionPanel({ owner }: { owner: string }) {
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState("");
  const [lost, setLost] = useState(false);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["sessions", owner],
    queryFn: () =>
      api<{
        sessions: {
          createdAt: string;
          lastSeenAt: string;
          device: string | null;
          current: boolean;
        }[];
        erasures?: { device: string | null; requestedAt: string; erasedAt: string | null }[];
      }>("/api/auth/sessions", { syncOwner: owner }),
    retry: false,
    refetchInterval: 60000,
  });
  const sessions = q.data?.sessions ?? [];
  async function revoke(all = false) {
    setLost(false);
    setPending(true);
    try {
      await api("/api/auth/sessions/revoke", {
        body: all ? { lost: true, alerts: localPush(owner), lock: lockId(owner) } : {},
        syncOwner: owner,
      });
      await q.refetch();
      if (all) {
        void qc.invalidateQueries({ queryKey: ["devices", owner] });
        void qc.invalidateQueries({ queryKey: ["calendar", owner] });
      }
      setNote(
        all
          ? "Accès des autres appareils retirés, effacement demandé. Si ton mot de passe y était enregistré, change-le maintenant."
          : "Les autres sessions ont été déconnectées.",
      );
    } catch {
      setNote("Déconnexion impossible. Vérifie le réseau.");
    } finally {
      setPending(false);
    }
  }
  return (
    <Card className="space-y-2">
      <h2 className="font-bold">Mes sessions</h2>
      {q.data ? (
        <ul className="max-h-44 overflow-y-auto divide-y divide-line text-sm">
          {sessions.map((s, i) => (
            <li className="py-2" key={s.createdAt + i}>
              {s.current ? "Session actuelle" : "Autre session"}
              {s.device && " · " + s.device} · dernière activité le{" "}
              {new Date(s.lastSeenAt).toLocaleString("fr-FR")}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          {q.isLoading ? "Chargement…" : "Connexion nécessaire."}
        </p>
      )}
      {!!q.data?.erasures?.length && (
        <ul className="divide-y divide-line text-sm">
          {q.data.erasures.map((e, i) => (
            <li className="py-2" key={e.requestedAt + i}>
              {e.device ?? "Appareil"} ·{" "}
              {e.erasedAt
                ? "données effacées le " + new Date(e.erasedAt).toLocaleString("fr-FR")
                : "effacement demandé, en attente de sa prochaine connexion"}
            </li>
          ))}
        </ul>
      )}
      {sessions.some((s) => !s.current) && (
        <Button loading={pending} variant="secondary" onClick={() => void revoke()}>
          Déconnecter les autres sessions
        </Button>
      )}
      <Button variant="ghost" disabled={pending || !q.data} onClick={() => setLost(true)}>
        J’ai perdu un appareil
      </Button>
      {note && <p role="status">{note}</p>}
      <ConfirmDialog
        open={lost}
        danger
        title="Effacer tes autres appareils ?"
        message="Tous tes autres appareils seront déconnectés et leurs données AquaPresence effacées, saisies non envoyées comprises. Synchronise d’abord ceux que tu as encore. Un appareil hors ligne est effacé à la prochaine ouverture de l’application avec du réseau. Leurs alertes, leur verrou et ton lien d’agenda sont aussi retirés."
        confirmLabel="Effacer"
        onConfirm={() => void revoke(true)}
        onCancel={() => setLost(false)}
      />
    </Card>
  );
}

export function ConfirmIdentity() {
  const { user, login } = useAuth();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [challenge, setChallenge] = useState(false);
  const [note, setNote] = useState("");
  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setNote("");
    try {
      const ok = await login(
        user!.username,
        String(form.get("password")),
        challenge ? String(form.get("otp")) : undefined,
      );
      if (!ok) {
        setChallenge(true);
        return;
      }
      setOpen(false);
      setChallenge(false);
      setNote("Identité confirmée pour cinq minutes. Tu peux recommencer l’action.");
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Vérification impossible.");
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <details
        className="rounded-xl border border-line p-3"
        open={open}
        onToggle={(e) => setOpen(e.currentTarget.open)}
      >
        <summary className="cursor-pointer font-semibold">Confirmer mon identité</summary>
        {open && (
          <form onSubmit={confirm} className="mt-3 space-y-3">
            <p className="text-sm">
              Cinq minutes après la connexion, les actions sensibles demandent de confirmer ton
              identité.
            </p>
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              label="Ton mot de passe"
              required
              maxLength={200}
            />
            {challenge && (
              <Input
                name="otp"
                label="Code de vérification ou de secours"
                autoComplete="one-time-code"
                required
                maxLength={64}
              />
            )}
            <Button type="submit" loading={pending}>
              Vérifier
            </Button>
          </form>
        )}
      </details>
      {note && (
        <p role="status" className="text-sm">
          {note}
        </p>
      )}
    </>
  );
}
