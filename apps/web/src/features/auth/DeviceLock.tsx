import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Covered } from "../../components/ui/Sheet";
import { useAuth } from "./AuthContext";
import { devices, enrol, lockId, removeDevice, unlock } from "./device";
import { afterNoGesture, lockSlot } from "./idle";
import { justAuthenticated } from "./session";

const lockNow = "aq:lock";
/** WEB2-3: a phone left open by the pool locks itself, within the 30-minute session. */
const LOCK_IDLE_MS = 5 * 60_000;
/**
 * Once opened, the screens stay mounted but hidden: a lock must neither lose a form nor stop the
 * sync. Like the local database, they are only masked (WEB2-2).
 */
export function DeviceGate({ owner, children }: { owner: string; children: ReactNode }) {
  const { logout } = useAuth();
  const [locked, set] = useState(() => !justAuthenticated(owner) && !!lockId(owner));
  const [opened, reveal] = useState(!locked);
  const [busy, wait] = useState(false);
  const [failed, fail] = useState(false);
  useEffect(() => {
    justAuthenticated(owner, true);
    function lock() {
      if (lockId(owner)) set(true);
    }
    function hide() {
      if (document.hidden) lock();
    }
    function changed(e: StorageEvent) {
      if (e.key === lockSlot(owner) || e.key === null) lock(); // WEB2-9: no lock screen without a key
    }
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", lock);
    window.addEventListener(lockNow, lock);
    window.addEventListener("storage", changed);
    const stopIdle = afterNoGesture(LOCK_IDLE_MS, lock);
    return () => {
      stopIdle();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", lock);
      window.removeEventListener(lockNow, lock);
      window.removeEventListener("storage", changed);
    };
  }, [owner]);
  async function open() {
    wait(true);
    fail(false);
    try {
      await unlock(owner);
      reveal(true);
      set(false);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  const screen = locked && (
    <main id="device-lock" className="grid min-h-dvh place-items-center p-5">
      <Card className="max-w-sm space-y-4">
        <h1 className="text-xl font-bold">Application verrouillée</h1>
        <p>
          Confirme ton identité sur cet appareil. Après 30 minutes d’inactivité, reconnecte-toi avec
          du réseau.
        </p>
        {failed && (
          <p role="alert">Vérification annulée ou indisponible. Réessaie ou reconnecte-toi.</p>
        )}
        <Button className="w-full" loading={busy} onClick={() => void open()}>
          Déverrouiller
        </Button>
        <Button className="w-full" variant="secondary" onClick={() => void logout()}>
          Se reconnecter avec le mot de passe
        </Button>
      </Card>
    </main>
  );
  return (
    <>
      {opened && (
        <Covered value={locked}>
          <div className={locked ? "hidden" : "contents"}>{children}</div>
        </Covered>
      )}
      {screen}
    </>
  );
}

export function LockPanel({ owner }: { owner: string }) {
  const q = useQuery({ queryKey: ["devices", owner], queryFn: () => devices(owner), retry: false });
  const [busy, wait] = useState(false);
  const [note, say] = useState("");
  const local = lockId(owner);
  async function change(id?: string) {
    wait(true);
    say("");
    try {
      if (id) {
        await removeDevice(owner, "locks", id);
        if (id === local) localStorage.removeItem(lockSlot(owner));
        say("Inscription retirée. Supprime aussi la clé dans les réglages de l’appareil.");
      } else {
        await enrol(owner);
        say("Verrouillage activé au retour dans l’application.");
      }
      await q.refetch();
    } catch {
      say(
        id
          ? "Retrait impossible. Vérifie la connexion."
          : "Inscription annulée ou appareil incompatible. Il faut une clé locale non synchronisée avec prise en charge de PRF.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <Card className="space-y-3">
      <h2 className="font-bold">Verrouillage de l’application</h2>
      <p className="text-sm">
        Sur un appareil personnel, confirme ton identité au retour dans l’application ou après 5
        minutes sans toucher l’écran, avec l’empreinte, le visage ou le code du système. Ta saisie
        en cours est conservée tant que l’application reste ouverte. La limite de 30 minutes reste
        inchangée.
      </p>
      {local ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => window.dispatchEvent(new Event(lockNow))}>
            Verrouiller maintenant
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void change(local)}>
            Retirer le verrouillage
          </Button>
        </div>
      ) : q.data?.origin === location.origin &&
        typeof PublicKeyCredential !== "undefined" &&
        "parseCreationOptionsFromJSON" in PublicKeyCredential ? (
        <Button loading={busy} onClick={() => void change()}>
          Activer sur cet appareil
        </Button>
      ) : (
        <p className="text-sm text-muted">
          {q.isError
            ? "Connexion au serveur nécessaire."
            : q.isLoading
              ? "Vérification…"
              : "Indisponible sur ce navigateur ou cette adresse. Demande à l’administrateur de vérifier l’adresse HTTPS du club."}
        </p>
      )}
      {q.data?.locks
        .filter((d) => d.id !== local)
        .map((d) => (
          <Button variant="secondary" key={d.id} disabled={busy} onClick={() => void change(d.id)}>
            Retirer {d.device ?? "l’appareil"} du {new Date(d.created).toLocaleString("fr-FR")}
          </Button>
        ))}
      {note && <p role="status">{note}</p>}
    </Card>
  );
}
