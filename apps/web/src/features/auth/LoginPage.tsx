import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { Icon, Wordmark } from "../../components/ui/Icon";
import { useClub } from "../club/ClubProvider";
import { Pool } from "./Pool";
import { ThemeToggle } from "../layout/Theme";
import { Input } from "../../components/ui/Input";
import { ApiError } from "../../lib/api";
import { useAuth } from "./AuthContext";
import { Splash } from "./guards";

export function LoginPage() {
  const { user, loading, login, expired } = useAuth();
  const { club } = useClub();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [error, setError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  if (loading) return <Splash />;
  if (user) return <Navigate to={from} replace />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      if (
        !(await login(
          String(form.get("username")).trim(),
          String(form.get("password")),
          challenge ? String(form.get("otp")).trim() : undefined,
        ))
      ) {
        setVisible(false);
        setChallenge(true);
        return;
      }
      navigate(from, { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError && err.is("NETWORK")
          ? "Connexion au serveur impossible. Vérifie le réseau."
          : err instanceof ApiError
            ? err.message
            : "Erreur inattendue.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-surface sm:bg-bg sm:p-8">
      <div className="grid w-full max-w-5xl overflow-hidden bg-surface sm:rounded-3xl sm:shadow-xl sm:shadow-slate-950/5 md:grid-cols-[.94fr_1.06fr]">
        <div className="relative hidden min-h-[38rem] overflow-hidden bg-brand md:block">
          {club.cover ? (
            <>
              <img src={club.cover} className="absolute inset-0 size-full object-cover" alt="" />
              <div className="absolute inset-0 bg-linear-to-b from-black/70 to-transparent to-50%" />
            </>
          ) : (
            <Pool />
          )}
          <div className="absolute left-10 right-10 top-10 text-white">
            <Wordmark />
          </div>
        </div>
        <div className="relative flex min-w-0 flex-col justify-center px-6 py-10 sm:px-12 lg:px-[4.5rem]">
          <div className="absolute right-4 top-4 rounded-full bg-surface">
            <ThemeToggle />
          </div>
          {club.cover && (
            <img
              alt=""
              src={club.cover}
              className="-mx-6 -mt-10 mb-6 h-36 w-[calc(100%+3rem)] max-w-none object-cover sm:mx-0 sm:mt-6 sm:w-full sm:rounded-xl md:hidden"
            />
          )}
          <div className="mb-8 pr-9 md:hidden">
            <Wordmark />
          </div>
          <h1 className="mb-2 text-[2rem] font-bold tracking-tight">Connexion</h1>
          {club.welcome && <p className="mb-8 break-words text-muted">{club.welcome}</p>}
          {expired && !challenge && (
            <p role="status" className="mb-5 rounded-xl bg-bg p-3 text-sm">
              Ta session a pris fin. Reconnecte-toi pour continuer.
            </p>
          )}
          <form onSubmit={submit} className="space-y-5">
            <div hidden={challenge} className="space-y-5">
              <Input
                label="Identifiant"
                name="username"
                maxLength={50}
                spellCheck={false}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                required
              />
              <div className="relative">
                <Input
                  label="Mot de passe"
                  className="pr-14"
                  maxLength={200}
                  name="password"
                  type={visible ? "text" : "password"}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="absolute bottom-0 right-0 grid size-12 place-items-center text-muted hover:text-brand"
                  aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  onClick={() => setVisible(!visible)}
                >
                  <Icon name={visible ? "eyeClosed" : "eye"} />
                </button>
              </div>
            </div>
            {challenge && (
              <>
                <p>Saisis les six chiffres de ton application ou un code de secours.</p>
                <Input
                  autoFocus
                  label="Code de vérification ou de secours"
                  name="otp"
                  required
                  autoComplete="one-time-code"
                  maxLength={32}
                />
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setChallenge(false);
                    setError(null);
                  }}
                >
                  Changer de compte
                </Button>
              </>
            )}
            {error && (
              <p role="alert" className="font-medium text-danger">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" loading={busy}>
              Se connecter
            </Button>
          </form>
          <p className="mt-7 border-t border-line/60 pt-5 text-sm text-muted">
            Déconnexion automatique après 30 min d’inactivité.
            <br />
            Mot de passe oublié ? Demande sa réinitialisation à un administrateur du club.
          </p>
        </div>
      </div>
    </main>
  );
}
