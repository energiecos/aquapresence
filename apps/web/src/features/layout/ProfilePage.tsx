import { SessionPanel } from "../auth/SessionPanel";
import { LockPanel } from "../auth/DeviceLock";
import { AlertPreferences } from "./DeviceAlerts";
import { CalendarPanel } from "./CalendarPanel";
import { profileTitle } from "./navigation";
import { MfaPanel } from "../auth/MfaPanel";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { draftDays } from "../../db/sync";
import { db, getMeta } from "../../db/dexie";
import { Link } from "react-router";
import { ThemeChooser } from "./Theme";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useAuth } from "../auth/AuthContext";
import { ConflictPanel } from "../sync/ConflictPanel";
import { SyncIndicator } from "../sync/SyncIndicator";

const linkClass = "flex min-h-12 items-center font-semibold text-brand";

export function ProfilePage() {
  const { user, logout } = useAuth();
  const [confirm, setConfirm] = useState(false);
  const pending = useLiveQuery(() => db.outbox.count()) ?? 0;
  const lastSync = useLiveQuery(() => getMeta("since"));
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">Profil</h1>
      <div className="grid items-start gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <Card className="space-y-1">
            <p className="text-lg font-bold">{user?.displayName}</p>
            <p className="text-muted">{user?.username}</p>
            <Badge tone={user?.role === "admin" ? "brand" : "neutral"}>{profileTitle(user)}</Badge>
          </Card>
          {user && (user.role === "admin" || !!user.permissions?.length || user.hasOwnFactor) && (
            <MfaPanel />
          )}
          {user && <SessionPanel owner={user.id} />}
          {user && <LockPanel key={user.id} owner={user.id} />}
          <Card>
            <ThemeChooser />
          </Card>
        </div>
        <div className="space-y-4">
          <Card className="flex flex-wrap items-center justify-between">
            <span className="font-semibold">Synchronisation</span>
            <SyncIndicator detailed />
            {lastSync && (
              <p className="mt-2 text-sm text-muted">
                Dernière réception le {new Date(lastSync).toLocaleString("fr-FR")}
              </p>
            )}
          </Card>
          <ConflictPanel />
          {user && (
            <AlertPreferences
              key={user.id + "-alerts"}
              owner={user.id}
              admin={user.role === "admin"}
            />
          )}
          {user && <CalendarPanel key={user.id} owner={user.id} />}
          <Card className="divide-y divide-line/40 py-1">
            <Link to="/mot-de-passe" className={linkClass}>
              Changer mon mot de passe
            </Link>
            <Link to="/aide" className={linkClass}>
              Aide et guides
            </Link>
            <Link to="/installation" className={linkClass}>
              Installer l'application
            </Link>
          </Card>
          <Button variant="secondary" className="w-full" onClick={() => setConfirm(true)}>
            Se déconnecter
          </Button>
        </div>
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
