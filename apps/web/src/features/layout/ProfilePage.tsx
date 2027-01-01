import { useLiveQuery } from "dexie-react-hooks";
import { useState, type ReactNode } from "react";
import { Navigate, useParams } from "react-router";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Card } from "../../components/ui/Card";
import { Icon, type IconName } from "../../components/ui/Icon";
import { db, getMeta } from "../../db/dexie";
import { draftDays } from "../../db/sync";
import { cn } from "../../lib/cn";
import { Timesheet } from "../admin/Timesheet";
import { useAuth } from "../auth/AuthContext";
import { LockPanel } from "../auth/DeviceLock";
import { MfaPanel } from "../auth/MfaPanel";
import { SessionPanel } from "../auth/SessionPanel";
import { ConflictPanel } from "../sync/ConflictPanel";
import { SyncIndicator } from "../sync/SyncIndicator";
import { CoachIntake } from "../today/CoachIntake";
import { CalendarPanel } from "./CalendarPanel";
import { AlertPreferences } from "./DeviceAlerts";
import { Avatar, Entry } from "./MorePage";
import { profileTitle } from "./navigation";
import { PageHeader } from "./PageHeader";
import { ThemeChooser } from "./Theme";

type Item = { id: string; label: string; icon: IconName; panel: ReactNode };

function Sync() {
  const lastSync = useLiveQuery(() => getMeta("since"));
  return (
    <Card>
      <SyncIndicator detailed />
      {lastSync && (
        <p className="mt-2 text-sm text-muted">
          Dernière réception le {new Date(lastSync).toLocaleString("fr-FR")}
        </p>
      )}
    </Card>
  );
}

/** Short lists; each line opens its own page, beside the lists on a large screen. */
export function ProfilePage() {
  const { user, logout } = useAuth();
  const { panel } = useParams();
  const [confirm, setConfirm] = useState(false);
  const pending = useLiveQuery(() => db.outbox.count()) ?? 0;
  if (!user) return null;
  const owner = user.id;
  const admin = user.role === "admin";
  const work: Item[] = [
    { id: "heures", label: "Mon relevé d’heures", icon: "schedule", panel: <Timesheet /> },
    ...(admin
      ? []
      : [
          {
            id: "rentree",
            label: "Mes avis de rentrée",
            icon: "season" as const,
            panel: <CoachIntake owner={owner} />,
          },
        ]),
    {
      id: "agenda",
      label: "Mon agenda personnel",
      icon: "calendar",
      panel: <CalendarPanel owner={owner} />,
    },
  ];
  const device: Item[] = [
    {
      id: "alertes",
      label: "Alertes",
      icon: "bell",
      panel: <AlertPreferences owner={owner} admin={admin} />,
    },
    { id: "verrou", label: "Verrouillage", icon: "lock", panel: <LockPanel owner={owner} /> },
    { id: "synchronisation", label: "Synchronisation", icon: "backup", panel: <Sync /> },
  ];
  const security: Item[] = [
    {
      id: "appareils",
      label: "Appareils connectés",
      icon: "phone",
      panel: <SessionPanel owner={owner} />,
    },
    ...(admin || user.permissions?.length || user.hasOwnFactor
      ? [
          {
            id: "double-authentification",
            label: "Double authentification",
            icon: "admin" as const,
            panel: <MfaPanel />,
          },
        ]
      : []),
  ];
  const open = [...work, ...device, ...security].find((i) => i.id === panel);
  if (panel && !open) return <Navigate to="/profil" replace />;
  const entries = (items: Item[]) =>
    items.map((i) => (
      <Entry key={i.id} to={"/profil/" + i.id} icon={i.icon} current={i === open}>
        {i.label}
      </Entry>
    ));
  return (
    <>
      <PageHeader
        title={open?.label ?? "Mon profil"}
        back={
          open
            ? { to: "/profil", label: "Retour au profil", phoneOnly: true }
            : { to: "/plus", label: "Retour à Plus", phoneOnly: true }
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className={cn("space-y-5", open && "max-lg:hidden")}>
          <div className="flex items-center gap-3">
            <Avatar name={user.displayName} />
            <div className="min-w-0">
              <p className="font-bold wrap-anywhere">{user.displayName}</p>
              <p className="text-sm text-muted wrap-anywhere">
                {profileTitle(user)} · {user.username}
              </p>
            </div>
          </div>
          <ConflictPanel />
          <section>
            <h2 className="eyebrow mb-2 px-1">Mon travail</h2>
            <ul className="list">{entries(work)}</ul>
          </section>
          <section>
            <h2 className="eyebrow mb-2 px-1">Cet appareil</h2>
            <ul className="list">
              <li className="px-4 py-3">
                <ThemeChooser />
              </li>
              {entries(device)}
              <Entry to="/installation" icon="download">
                Installer l’application
              </Entry>
            </ul>
          </section>
          <section>
            <h2 className="eyebrow mb-2 px-1">Sécurité</h2>
            <ul className="list">
              <Entry to="/mot-de-passe" icon="edit">
                Changer mon mot de passe
              </Entry>
              {entries(security)}
              <li>
                <button
                  type="button"
                  className="line font-semibold text-danger"
                  onClick={() => setConfirm(true)}
                >
                  <Icon name="account" className="size-5 shrink-0" />
                  Se déconnecter
                </button>
              </li>
            </ul>
          </section>
        </div>
        {open && (
          <section key={open.id} aria-label={open.label} className="min-w-0 max-w-3xl">
            {open.panel}
          </section>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        title="Se déconnecter ?"
        message={
          pending
            ? pending +
              " modification(s) non envoyée(s). Elles resteront sur cet appareil pendant " +
              draftDays +
              " jours maximum. Reconnecte-toi avec ce compte pour les synchroniser. Les alertes de cet appareil seront désactivées."
            : "Tu devras te reconnecter avec du réseau. Les alertes de cet appareil seront désactivées."
        }
        confirmLabel="Se déconnecter"
        danger
        onConfirm={() => void logout({ forget: true })}
        onCancel={() => setConfirm(false)}
      />
    </>
  );
}
