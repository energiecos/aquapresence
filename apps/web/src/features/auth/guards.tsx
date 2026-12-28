import { MfaPanel } from "./MfaPanel";
import { Button } from "../../components/ui/Button";
import { DeviceGate } from "./DeviceLock";
import { Navigate, Outlet, useLocation } from "react-router";
import { Wordmark } from "../../components/ui/Icon";
import { useClub } from "../club/ClubProvider";
import { useAuth } from "./AuthContext";

export function Splash() {
  const { club } = useClub();
  return (
    <div
      className="relative grid min-h-dvh grid-cols-1 place-items-center bg-brand text-white"
      role="status"
    >
      {club.cover && (
        <>
          <img src={club.cover} className="absolute inset-0 size-full object-cover" alt="" />
          <div className="absolute inset-0 bg-black/60" />
        </>
      )}
      <div className="relative flex max-w-full flex-col items-center gap-4 px-6">
        <Wordmark />
        {club.welcome && <p className="max-w-md break-words text-center">{club.welcome}</p>}
        <span className="text-sm">Chargement…</span>
      </div>
    </div>
  );
}

/** Signed in, and past the forced password change. `allowPasswordChange` lets the change-password screen through. */
export function RequireAuth({ allowPasswordChange = false }: { allowPasswordChange?: boolean }) {
  const { user, loading, logout } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/connexion" state={{ from: location.pathname }} replace />;
  if (user.mustChangePassword && !allowPasswordChange)
    return <Navigate to="/mot-de-passe" replace />;
  return (
    <DeviceGate key={user.id} owner={user.id}>
      {user.mustSetupMfa && !user.mustChangePassword ? (
        <main className="mx-auto max-w-lg space-y-4 p-5">
          <h1 className="font-bold text-lg">Sécuriser mon compte</h1>
          <p>Le club demande une double authentification avant d’accéder aux données.</p>
          <MfaPanel />
          <Button variant="secondary" onClick={() => void logout({ forget: true })}>
            Se déconnecter
          </Button>
        </main>
      ) : (
        <Outlet />
      )}
    </DeviceGate>
  );
}
