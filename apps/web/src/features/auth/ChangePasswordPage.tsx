import { PASSWORD_MIN_LENGTH, passwordSchema, type User } from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Wordmark } from "../../components/ui/Icon";
import { Input } from "../../components/ui/Input";
import { ApiError, api } from "../../lib/api";
import { ThemeToggle } from "../layout/Theme";
import { useAuth } from "./AuthContext";

export function ChangePasswordPage() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const forced = user?.mustChangePassword ?? false;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const currentPassword = String(form.get("current"));
    const newPassword = String(form.get("new"));
    if (!passwordSchema.safeParse(newPassword).success) {
      return setError(
        `Choisis un mot de passe de ${PASSWORD_MIN_LENGTH} à 200 caractères qui ne contient pas uniquement des espaces.`,
      );
    }
    if (newPassword === currentPassword)
      return setError("Choisis un mot de passe différent du précédent.");
    if (newPassword !== form.get("confirm")) return setError("Les deux mots de passe diffèrent.");
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ user: User }>("/api/auth/change-password", {
        body: { currentPassword, newPassword },
      });
      setUser(res.user);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Erreur inattendue.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="pt-safe pb-safe grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-md space-y-5 py-5">
        <div className="flex items-center justify-between">
          <Wordmark />
          <ThemeToggle />
        </div>
        <Card className="space-y-5 sm:p-7">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold">
              {forced ? "Créer mon mot de passe" : "Changer mon mot de passe"}
            </h1>
            <p className="text-muted">
              {forced
                ? "Saisis le mot de passe utilisé pour te connecter, puis choisis un nouveau mot de passe personnel."
                : "Ce changement te déconnectera de tes autres appareils."}
            </p>
          </div>
          <form onSubmit={submit} className="space-y-4">
            <input type="hidden" name="username" value={user?.username} autoComplete="username" />
            <Input
              label="Mot de passe actuel"
              name="current"
              type={visible ? "text" : "password"}
              autoComplete="current-password"
              maxLength={200}
              required
            />
            <Input
              label={`Nouveau mot de passe (${PASSWORD_MIN_LENGTH} caractères minimum)`}
              name="new"
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={200}
              required
            />
            <Input
              label="Confirmer le nouveau mot de passe"
              name="confirm"
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              maxLength={200}
              required
            />
            <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
              <input
                className="size-5"
                type="checkbox"
                checked={visible}
                onChange={(e) => setVisible(e.target.checked)}
              />
              Afficher les mots de passe
            </label>
            {error && (
              <p role="alert" className="font-medium text-danger">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" loading={busy}>
              Enregistrer
            </Button>
          </form>
        </Card>
        {forced ? (
          <Button
            variant="ghost"
            className="w-full"
            disabled={busy}
            onClick={() => void logout({ forget: true })}
          >
            Se déconnecter
          </Button>
        ) : (
          <Link
            to="/profil"
            className="block min-h-12 text-center leading-[3rem] text-brand underline"
          >
            Annuler
          </Link>
        )}
      </div>
    </main>
  );
}
