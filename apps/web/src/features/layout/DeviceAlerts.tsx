import { dayFr } from "@aquapresence/shared";
import { devices } from "../auth/device";
import { localPush, stopPush, subscribe, dropForeign } from "./push";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { CheckRow } from "../admin/ui";
import { api } from "../../lib/api";
import {
  alertChanged,
  storageKey,
  canNotify,
  categories,
  quiet,
  dismissAlerts,
  labels,
  defaults,
  allowedAlert,
  enabledAlerts,
  loadPrefs,
  type Category,
  type Signals,
  type Preferences,
} from "./alertPrefs";

type Props = { owner: string; admin: boolean };
function useSettings(owner: string) {
  const [p, set] = useState(() => loadPrefs(owner));
  useEffect(() => {
    const refresh = () => set(loadPrefs(owner));
    window.addEventListener(alertChanged, refresh);
    function changed(e: StorageEvent) {
      if (e.key === null || e.key === "aq.background" || e.key === storageKey(owner)) refresh();
    }
    window.addEventListener("storage", changed);
    return () => {
      window.removeEventListener(alertChanged, refresh);
      window.removeEventListener("storage", changed);
    };
  }, [owner]);
  return p;
}
export function AlertPreferences({ owner, admin }: Props) {
  const p = useSettings(owner);
  const [note, say] = useState("");
  const [pending, wait] = useState(false);
  const list = useQuery({
    queryKey: ["devices", owner],
    queryFn: () => devices(owner),
    retry: false,
  });
  const current = localPush(owner);
  const opted = list.data?.alerts.find((d) => d.id === current);
  async function toggle(id?: string) {
    wait(true);
    try {
      if (id) await stopPush(owner, id);
      else {
        if (!list.data?.key) throw Error();
        await subscribe(owner, p, list.data.key);
      }
      await list.refetch();
      say(id ? "Abonnement retiré." : "Notifications activées, même application fermée.");
    } catch {
      say(
        "Opération impossible. Vérifie le réseau et les autorisations du navigateur. Les rappels restent dans l’application.",
      );
    } finally {
      wait(false);
    }
  }
  async function save(next: Preferences, message = "Préférences enregistrées sur cet appareil.") {
    try {
      if (!next.active.length) next = { ...next, system: false };
      if (current) {
        wait(true);
        try {
          if (next.system) await subscribe(owner, next);
          else await stopPush(owner, current);
          await list.refetch();
        } catch {
          say("Modification non enregistrée. Vérifie la connexion ou retire l’abonnement.");
          return;
        } finally {
          wait(false);
        }
      }
      localStorage.setItem(storageKey(owner), JSON.stringify(next));
      window.dispatchEvent(new Event(alertChanged));
      if (!next.system || !next.active.length) void dismissAlerts();
      say(message);
    } catch {
      say("Stockage indisponible sur cet appareil.");
    }
  }
  async function request() {
    wait(true);
    try {
      const ok = canNotify() && (await Notification.requestPermission()) === "granted";
      const reg = ok ? await navigator.serviceWorker.getRegistration() : undefined;
      const available = !!reg?.active && typeof reg.showNotification === "function";
      save(
        { ...loadPrefs(owner), system: available },
        available
          ? "Notifications système autorisées."
          : "Notifications système indisponibles ou refusées. Les rappels restent dans l’application.",
      );
    } catch {
      say("Autorisation indisponible. Les rappels restent dans l’application.");
    } finally {
      wait(false);
    }
  }
  return (
    <Card className="space-y-3">
      <h2 className="font-bold">Mes alertes sur cet appareil</h2>
      <p className="text-sm">
        Choisir les rappels à afficher dans l’application ouverte. Une connexion est nécessaire. Les
        notifications à distance nécessitent une activation séparée.
      </p>
      <fieldset disabled={pending}>
        {categories
          .filter((k) => allowedAlert(k, admin))
          .map((k) => (
            <CheckRow
              key={k}
              label={labels[k]}
              checked={p.active.includes(k)}
              onChange={(v) =>
                save({ ...p, active: v ? [...p.active, k] : p.active.filter((t) => t !== k) })
              }
            />
          ))}
        {p.active.length > 0 && (
          <div className="space-y-3">
            <p className="text-sm">
              Silence des notifications système en heure de Paris. Deux heures identiques
              désactivent le silence.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="time"
                label="Silence de"
                value={p.from}
                onChange={(e) => e.target.value && save({ ...p, from: e.target.value })}
              />
              <Input
                type="time"
                label="Jusqu’à"
                value={p.to}
                onChange={(e) => e.target.value && save({ ...p, to: e.target.value })}
              />
            </div>
            <p className="text-sm">
              L’écran verrouillé affiche uniquement une invitation à ouvrir AquaPresence. Sur
              iPhone, installer d’abord l’application sur l’écran d’accueil.
            </p>
            <div className="flex flex-wrap gap-2">
              {p.system ? (
                <Button variant="secondary" onClick={() => save({ ...p, system: false })}>
                  Garder les alertes dans l’application
                </Button>
              ) : (
                <Button loading={pending} onClick={() => void request()}>
                  Autoriser les notifications système
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => save(defaults, "Alertes désactivées sur cet appareil.")}
              >
                Désactiver toutes mes alertes
              </Button>
            </div>
          </div>
        )}
        {p.system && list.data?.key && list.data.origin === location.origin && !current && (
          <div className="mt-4 space-y-2">
            <p className="text-sm">
              Sur un appareil personnel uniquement. Le service de notification du navigateur reçoit
              une alerte générique, même après la fin automatique de session. Te déconnecter ou te
              désabonner ici l’arrête.
            </p>
            <Button onClick={() => void toggle()}>Recevoir même application fermée</Button>
          </div>
        )}
        {current && (
          <div className="mt-3 space-y-2">
            <p className="text-sm">
              {list.data &&
              (!opted || !list.data.key || list.data.origin !== location.origin || opted.failures)
                ? "Envoi à distance indisponible. Retire l’abonnement puis réessaie."
                : "Notifications à distance activées."}
            </p>
            <Button variant="secondary" onClick={() => void toggle(current)}>
              Couper les notifications à distance
            </Button>
          </div>
        )}
        {list.data?.alerts
          .filter((d) => d.id !== current)
          .map((d) => (
            <Button key={d.id} variant="ghost" onClick={() => void toggle(d.id)}>
              Désabonner {d.device ?? "l’appareil"} du {new Date(d.created).toLocaleString("fr-FR")}
            </Button>
          ))}
      </fieldset>
      {note && <p role="status">{note}</p>}
    </Card>
  );
}
const links: Record<Category, string> = {
  message: "/messages",
  replacement: "/messages?vue=remplacements",
  trial: "/essais",
  vacancy: "/admin/groupes?places=1",
  backup: "/admin/sauvegardes",
  closed: "/planning",
  reminder: "/",
  missed: "/historique",
};
export function DeviceAlerts({ owner, admin }: { owner: string; admin: boolean }) {
  const p = useSettings(owner);
  const q = useQuery({
    queryKey: ["device-alerts", owner, admin],
    enabled: !!p.active.length,
    queryFn: ({ signal }) => api<Signals>("/api/signals", { signal, syncOwner: owner }),
    refetchInterval: 60000,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    gcTime: 0,
    retry: false,
  });
  useEffect(() => {
    void dropForeign(owner).catch(() => {});
  }, [owner]);
  const remote = useQuery({
    queryKey: ["devices", owner],
    queryFn: () => devices(owner),
    enabled: !!localPush(owner),
    retry: false,
    refetchInterval: 120000,
  });
  const active = enabledAlerts(p, q.data ?? {}, admin);
  const stamp = active.map((k) => k + "-" + q.data?.[k]).join(",");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (
      localPush(owner) &&
      (!remote.data ||
        (remote.data.key &&
          remote.data.origin === location.origin &&
          remote.data.alerts.some((d) => d.id === localPush(owner) && !d.failures)))
    )
      return;
    if (!p.system || !q.isSuccess || !stamp || quiet(p) || document.visibilityState !== "visible")
      return;
    let live = true;
    async function notify() {
      try {
        if (!canNotify() || Notification.permission !== "granted") throw Error();
        const key = storageKey(owner) + ".seen";
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg?.active) throw Error();
        if (!live || !loadPrefs(owner).system || localStorage.getItem(key) === stamp) return;
        await reg.showNotification("AquaPresence", {
          body: "Ouvrez l’application pour consulter vos alertes.",
          tag: "aq-alerts",
        });
        if (!live) {
          await dismissAlerts();
          return;
        }
        localStorage.setItem(key, stamp);
        setFailed(false);
      } catch {
        if (live) setFailed(true);
      }
    }
    void notify();
    return () => {
      live = false;
    };
  }, [stamp, p, owner, remote.data, q.dataUpdatedAt, q.isSuccess]);
  useEffect(
    () => () => {
      void dismissAlerts();
    },
    [owner],
  );
  useEffect(() => {
    if (!stamp && q.isSuccess) {
      try {
        localStorage.removeItem(storageKey(owner) + ".seen");
      } catch {
        /* no storage */
      }
      void dismissAlerts();
    }
  }, [owner, stamp, q.isSuccess]);
  if (!p.active.length) return null;
  if (q.isError || q.isPaused)
    return <p className="mb-3 text-sm text-muted">Rappels indisponibles. Vérifier la connexion.</p>;
  if (!active.length) return null;
  return (
    <aside
      aria-label="Mes rappels"
      className="mb-3 space-y-1 rounded-xl bg-brand/10 px-3 py-2 text-sm"
    >
      <div className="flex flex-wrap gap-x-4">
        {active.map((k) => (
          <Link
            className="inline-flex min-h-11 items-center font-semibold text-brand underline"
            key={k}
            to={
              k === "missed" && q.data?.times?.missed
                ? "/historique?day=" + q.data.times.missed.slice(0, 10)
                : links[k]
            }
          >
            {labels[k]}
            {q.data?.times?.[k] &&
              " · " + dayFr(q.data.times[k]!.slice(0, 10)) + " à " + q.data.times[k]!.slice(11)}
          </Link>
        ))}
      </div>
      {failed && p.system && (
        <p>Notifications système indisponibles. Les rappels restent affichés ici.</p>
      )}
    </aside>
  );
}
