import {
  plain,
  adminGroupsResponseSchema,
  clubWide,
  createUserResponseSchema,
  PERMISSIONS,
  resetPasswordResponseSchema,
  STAFF_PROFILES,
  updateUserResponseSchema,
  usersResponseSchema,
  type Permission,
  type StaffProfile,
  type UpdateUserResponse,
  type User,
} from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useContextMenu } from "../../components/ui/ContextMenu";
import { Icon, type IconName } from "../../components/ui/Icon";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { useAuth } from "../auth/AuthContext";
import { ConfirmIdentity } from "../auth/SessionPanel";
import { AssignSheet, type AssignTarget } from "./AssignSheet";
import { dayLabel } from "./lib";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, CheckRow, ErrorNote } from "./ui";

const profiles: Record<StaffProfile, { title: string; grants: Permission[] }> = {
  coach: { title: "Entraîneur", grants: [] },
  president: {
    title: "Président",
    grants: ["club", "planning", "sessions", "roster", "notices", "closures", "payroll", "trials"],
  },
  treasurer: { title: "Trésorier", grants: ["payroll"] },
  secretary: { title: "Secrétaire", grants: ["planning", "roster", "notices"] },
  sports: { title: "Responsable sportif", grants: ["planning", "closures", "roster"] },
};
const labels: Record<Permission, string> = {
  club: "Lecture de tout le club : séances, appels, nageurs et bilans, sans rien y modifier",
  payroll: "Trésorerie du club, tarifs et exports financiers",
  planning: "Lecture du planning",
  sessions: "Suppression de séances de ses groupes, sans motif",
  roster: "Export des effectifs avec année de naissance",
  closures: "Gestion des fermetures du club",
  notices: "Gestion des annonces du club",
  trials: "Validation des nageurs à l’essai, dans tous les groupes",
};
function ScopePicker({
  userId,
  selected,
  change,
}: {
  userId?: string;
  selected: string[] | null;
  change(ids: string[] | null): void;
}) {
  const query = useAdminQuery(["groups"], "/groups", adminGroupsResponseSchema);
  return (
    <div className="border-t border-line pt-2">
      <p className="text-sm text-muted">
        Le planning et l’export des effectifs se limitent aux groupes où ce compte est titulaire ou
        remplaçant, sauf avec « Lecture de tout le club ». La suppression de séances reste toujours
        limitée à ces groupes. Les autres délégations portent sur tout le club.
      </p>
      <CheckRow
        label="Restreindre ces délégations à certains groupes"
        checked={selected !== null}
        onChange={(v) => change(v ? [] : null)}
      />
      {selected !== null && (
        <Async q={query}>
          {({ groups }) => (
            <div className="max-h-44 overflow-y-auto pl-2">
              {!selected.length && (
                <p className="text-sm text-muted">
                  Aucun groupe sélectionné, aucun accès délégué à ces listes.
                </p>
              )}
              {groups
                .filter((g) => !g.archived || selected.includes(g.id))
                .map((g) => (
                  <CheckRow
                    key={g.id}
                    label={
                      g.name +
                      (g.archived
                        ? " (archivé)"
                        : userId && g.coachIds?.includes(userId)
                          ? ""
                          : " (affectation requise)")
                    }
                    checked={selected.includes(g.id)}
                    onChange={(v) =>
                      change(v ? [...selected, g.id] : selected.filter((id) => id !== g.id))
                    }
                  />
                ))}
            </div>
          )}
        </Async>
      )}
    </div>
  );
}
type Secret = { username: string; value: string };
type Action = { kind: "reset" | "signout" | "erase" | "deactivate" | "activate"; user: User };
/** What can be done to someone else's account, in its sheet and in its context menu. */
const accountActions = (
  user: User,
): { kind: Action["kind"]; label: string; icon: IconName; danger?: boolean }[] => [
  ...(user.active
    ? ([
        { kind: "reset", label: "Réinitialiser le mot de passe", icon: "lock" },
        { kind: "signout", label: "Déconnecter tous ses appareils", icon: "close" },
      ] as const)
    : []),
  { kind: "erase", label: "Effacer ses appareils (perte ou vol)", icon: "trash" },
  user.active
    ? { kind: "deactivate", label: "Désactiver le compte", icon: "eyeClosed", danger: true }
    : { kind: "activate", label: "Réactiver le compte", icon: "check" },
];

function PasswordSheet({ secret, onClose }: { secret: Secret; onClose(): void }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(secret.value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title="Mot de passe provisoire">
      <div className="space-y-4">
        <p>
          Identifiant <strong>{secret.username}</strong>
        </p>
        <p className="rounded-xl bg-bg p-4 text-center font-mono text-xl font-bold break-all select-all">
          {secret.value}
        </p>
        <p className="text-sm text-muted">
          Ce mot de passe expire après 48 heures et ne sera plus affiché. Transmets-le en privé à la
          personne concernée. Elle devra le remplacer à sa prochaine connexion.
        </p>
        <Button variant="secondary" className="w-full" onClick={() => void copy()}>
          Copier le mot de passe
        </Button>
        {copied !== null && (
          <p role="status" className={copied ? "font-medium text-ok" : "font-medium text-danger"}>
            {copied
              ? "Copié. Efface le presse-papiers après transmission."
              : "Sélectionne le mot de passe pour le copier manuellement."}
          </p>
        )}
        <Button className="w-full" onClick={onClose}>
          J’ai noté le mot de passe
        </Button>
      </div>
    </Sheet>
  );
}

function AccountSheet({
  user,
  onClose,
  onCreated,
  onAction,
}: {
  user: User | null;
  onClose(): void;
  onCreated(s: Secret): void;
  onAction(a: Action): void;
}) {
  const { user: me, setUser } = useAuth();
  const self = user?.id === me?.id;
  const create = useAdminWrite("POST", createUserResponseSchema);
  const edit = useAdminWrite("PATCH", updateUserResponseSchema);
  const [username, setUsername] = useState(user?.username ?? "");
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [role, setRole] = useState<User["role"]>(user?.role ?? "coach");
  const [profile, setProfile] = useState<StaffProfile>(user?.staffProfile ?? "coach");
  const [grants, grant] = useState<Permission[]>(user?.permissions ?? []);
  const [selected, selectGroups] = useState<string[] | null>(user?.grantGroups ?? null);
  const changedGrants =
    !!user &&
    role === "coach" &&
    ((user.staffProfile ?? "coach") !== profile ||
      JSON.stringify(grants) !== JSON.stringify(user.permissions ?? []) ||
      JSON.stringify(selected) !== JSON.stringify(user.grantGroups ?? null));
  const delegation =
    role === "coach" ? { staffProfile: profile, permissions: grants, grantGroups: selected } : {};
  const pending = create.isPending || edit.isPending;
  const changedRole = user && user.role !== role;
  const unchanged =
    user && !changedRole && !changedGrants && displayName.trim() === user.displayName;
  const [invalid, setInvalid] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!user && username.trim().length < 3)
      return setInvalid("L’identifiant doit comporter au moins 3 caractères.");
    if (!displayName.trim()) return setInvalid("Renseigne le nom affiché.");
    setInvalid("");
    try {
      if (user) {
        const res = await edit.mutateAsync({
          path: `/users/${user.id}`,
          body: {
            displayName,
            ...delegation,
            expectedUpdatedAt: user.updatedAt,
            ...(changedRole ? { role } : {}),
          },
        });
        if (self) setUser(res.user);
        onClose();
      } else {
        const res = await create.mutateAsync({
          path: "/users",
          body: { username: username.trim(), displayName, role, ...delegation },
        });
        onCreated({ username: res.user.username, value: res.temporaryPassword });
      }
    } catch {
      /* The mutation error is shown below. */
    }
  }

  return (
    <Sheet open onClose={onClose} title={user ? "Gérer le compte" : "Nouveau compte"}>
      <form onSubmit={submit} className="space-y-4">
        <Input
          label="Identifiant"
          value={username}
          readOnly={!!user}
          minLength={3}
          maxLength={50}
          onChange={(e) => setUsername(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          placeholder="3 à 50 caractères"
          required
        />
        <Input
          label="Nom affiché"
          value={displayName}
          maxLength={100}
          onChange={(e) => setDisplayName(e.target.value)}
          autoComplete="off"
          required
        />
        <Select
          label="Rôle"
          value={role === "admin" ? "admin" : profile}
          disabled={self}
          onChange={(e) => {
            const value = e.target.value as StaffProfile | "admin";
            if (value === "admin") {
              setRole("admin");
              return;
            }
            setRole("coach");
            setProfile(value);
            grant(profiles[value].grants);
          }}
        >
          {STAFF_PROFILES.map((p) => (
            <option key={p} value={p}>
              {profiles[p].title}
            </option>
          ))}
          <option value="admin">Administrateur</option>
        </Select>
        {!self && (
          <p className="text-sm text-muted">
            {role === "admin"
              ? "Un administrateur peut gérer les comptes, les groupes, les saisons et toutes les séances."
              : "Le rôle propose des droits modifiables. Les droits de coach dépendent des affectations dans les équipes. Seul un administrateur gère les comptes et les sauvegardes."}
          </p>
        )}
        {role === "coach" && (
          <details
            className="rounded-xl border border-line p-3"
            open={profile !== "coach" || grants.length > 0}
          >
            <summary className="cursor-pointer font-semibold">
              Délégations ({grants.length})
            </summary>
            {PERMISSIONS.map((p) => (
              <CheckRow
                key={p}
                label={labels[p]}
                checked={grants.includes(p)}
                onChange={(v) => {
                  // Removing sessions happens in the planning: one needs the other.
                  const rest = grants.filter(
                    (g) => g !== p && !(p === "planning" && g === "sessions"),
                  );
                  grant(
                    !v
                      ? rest
                      : p === "sessions" && !rest.includes("planning")
                        ? [...rest, "planning", p]
                        : [...rest, p],
                  );
                }}
              />
            ))}
            {grants.some(clubWide) && (
              <p className={selected === null ? "text-sm text-muted" : "text-sm text-warn"}>
                La lecture de tout le club, la trésorerie, les essais, les fermetures et les
                annonces ne se limitent pas à des groupes. Pour restreindre ce compte, retire ces
                droits.
              </p>
            )}
            {(selected !== null || grants.includes("roster") || grants.includes("planning")) && (
              <ScopePicker userId={user?.id} selected={selected} change={selectGroups} />
            )}
          </details>
        )}
        {(changedRole || changedGrants) && (
          <p role="status" className="text-sm font-medium text-warn">
            Ce changement de droits fermera toutes les sessions du compte.
          </p>
        )}
        {!user && (
          <p className="rounded-xl bg-bg p-3 text-sm">
            Un mot de passe provisoire sera généré à la création.
          </p>
        )}
        {invalid && (
          <p role="alert" className="text-danger">
            {invalid}
          </p>
        )}
        <ErrorNote error={create.error ?? edit.error} />
        <Button type="submit" className="w-full" disabled={!!unchanged} loading={pending}>
          {user ? "Enregistrer" : "Créer le compte"}
        </Button>
      </form>
      {user && (
        <div className="mt-5 grid gap-2 border-t border-line/60 pt-4">
          {self ? (
            <Link to="/mot-de-passe" className="py-2 text-center font-semibold text-brand">
              Changer mon mot de passe
            </Link>
          ) : (
            <>
              {accountActions(user).map(({ kind, label, danger }) => (
                <Button
                  key={kind}
                  variant="secondary"
                  className={danger ? "text-danger" : undefined}
                  disabled={pending}
                  onClick={() => onAction({ kind, user })}
                >
                  {label}
                </Button>
              ))}
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

function Accounts({
  users,
  onEdit,
  onAction,
}: {
  users: User[];
  onEdit(user: User): void;
  onAction(a: Action): void;
}) {
  const { user: me } = useAuth();
  const menu = useContextMenu();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const term = plain(search.trim());
  const shown = users.filter(
    (u) =>
      (!filter ||
        (filter === "inactive"
          ? !u.active
          : u.active && (u.role === "admin" ? "admin" : (u.staffProfile ?? "coach")) === filter)) &&
      plain(`${u.displayName} ${u.username}`).includes(term),
  );

  return (
    <Card>
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_15rem]">
        <label className="relative flex items-center">
          <span className="sr-only">Rechercher un compte</span>
          <Icon name="search" className="pointer-events-none absolute left-3 size-5 text-muted" />
          <input
            type="search"
            placeholder="Nom ou identifiant"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-h-12 w-full rounded-xl border border-line bg-surface pr-3 pl-10"
          />
        </label>
        <label>
          <span className="sr-only">Filtrer les comptes</span>
          <select
            className="min-h-12 w-full rounded-xl border border-line bg-surface px-3"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">Tous les comptes</option>
            {STAFF_PROFILES.map((p) => (
              <option key={p} value={p}>
                {profiles[p].title} · actif
              </option>
            ))}
            <option value="admin">Administrateurs actifs</option>
            <option value="inactive">Comptes désactivés</option>
          </select>
        </label>
      </div>
      {!shown.length && (
        <p role="status" className="py-6 text-center text-muted">
          Aucun compte ne correspond à la recherche.
        </p>
      )}
      <ul className="divide-y divide-line/60">
        {shown.map((u) => (
          <li
            key={u.id}
            {...menu.on(u.displayName, [
              { label: "Gérer le compte", icon: "edit", onSelect: () => onEdit(u) },
              ...(u.id === me?.id
                ? []
                : accountActions(u).map(({ kind, ...item }) => ({
                    ...item,
                    onSelect: () => onAction({ kind, user: u }),
                  }))),
            ])}
            className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 py-4 last:pb-0 md:grid-cols-[minmax(0,1.3fr)_1fr_1fr_auto]"
          >
            <div className="flex items-center gap-3">
              <span
                className="hidden size-10 shrink-0 place-items-center rounded-full bg-soft text-sm font-bold text-brand sm:grid"
                aria-hidden="true"
              >
                {u.displayName
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0])
                  .join("")
                  .toUpperCase()}
              </span>
              <div>
                <p className="font-semibold">
                  {u.displayName}
                  {u.id === me?.id && (
                    <span className="text-sm font-normal text-muted"> (moi)</span>
                  )}
                </p>
                <p className="text-sm text-muted">{u.username}</p>
              </div>
            </div>
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <Icon
                name={u.role === "admin" ? "admin" : "account"}
                className="size-4 shrink-0 text-brand"
              />
              {u.role === "admin" ? "Administrateur" : profiles[u.staffProfile ?? "coach"].title}
            </span>
            <span className="col-span-2 md:col-span-1">
              <Badge tone={!u.active ? "neutral" : u.mustChangePassword ? "warn" : "ok"}>
                {!u.active
                  ? "Désactivé"
                  : u.mustChangePassword
                    ? "Mot de passe provisoire"
                    : "Actif"}
              </Badge>
            </span>
            <Button
              className="col-start-2 row-start-1 row-end-3 md:col-start-4 md:row-end-2"
              variant="secondary"
              aria-label={`Gérer le compte de ${u.displayName}`}
              onClick={() => onEdit(u)}
            >
              Gérer
            </Button>
          </li>
        ))}
      </ul>
      {menu.view}
    </Card>
  );
}

function DeactivationNotice({ result, onClose }: { result: UpdateUserResponse; onClose(): void }) {
  const [locked, setLocked] = useState(result.lockedSessions);
  const [target, setTarget] = useState<AssignTarget | null>(null);
  return (
    <Card className="space-y-3 border-warn">
      <p className="font-semibold">
        Compte de {result.user.displayName} désactivé. {result.freedSessions} séance(s) à venir
        libérée(s).
      </p>
      {locked.length ? (
        <>
          <p>Séances verrouillées à réaffecter</p>
          <ul className="space-y-2">
            {locked.map((s) => (
              <li key={s.id}>
                <Button
                  variant="secondary"
                  className="w-full justify-between"
                  onClick={() =>
                    setTarget({
                      ...s,
                      coachId: result.user.id,
                      coachName: result.user.displayName,
                      coachLocked: true,
                    })
                  }
                >
                  <span>
                    {dayLabel(s.date)} · {s.startTime}–{s.endTime}
                  </span>
                  <span>{s.groupName}</span>
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-muted">Aucune séance verrouillée à réaffecter.</p>
      )}
      <Button variant="ghost" onClick={onClose}>
        Fermer
      </Button>
      <AssignSheet
        target={target}
        onClose={() => setTarget(null)}
        onDone={(id) => setLocked((rows) => rows.filter((s) => s.id !== id))}
      />
    </Card>
  );
}

export function UsersPage() {
  const q = useAdminQuery(["users"], "/users", usersResponseSchema);
  const reset = useAdminWrite("POST", resetPasswordResponseSchema);
  const update = useAdminWrite("PATCH", updateUserResponseSchema);
  const signOut = useAdminWrite("POST");
  const [editor, setEditor] = useState<User | null | undefined>();
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [secret, setSecret] = useState<Secret | null>(null);
  const [todo, setTodo] = useState<UpdateUserResponse | null>(null);

  function run() {
    if (!confirm) return;
    const { kind, user } = confirm;
    setConfirm(null);
    const path = `/users/${user.id}`;
    if (kind === "reset") {
      reset.mutate(
        { path: `${path}/reset-password` },
        { onSuccess: (r) => setSecret({ username: user.username, value: r.temporaryPassword }) },
      );
    } else if (kind === "signout" || kind === "erase") {
      signOut.mutate({ path: `${path}/sign-out`, body: { erase: kind === "erase" } });
    } else {
      update.mutate(
        { path, body: { active: kind === "activate" } },
        { onSuccess: (result) => setTodo(result.user.active ? null : result) },
      );
    }
  }

  const ask = (a: Action) => {
    setEditor(undefined);
    setConfirm(a);
    reset.reset();
    update.reset();
    signOut.reset();
  };
  const action = confirm?.kind;
  const label =
    action === "reset"
      ? "Réinitialiser"
      : action === "signout"
        ? "Déconnecter"
        : action === "erase"
          ? "Effacer"
          : action === "activate"
            ? "Réactiver"
            : "Désactiver";
  const name = confirm?.user.displayName ?? "";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Comptes</h2>
        <Button onClick={() => setEditor(null)}>
          <Icon name="plus" />
          Nouveau compte
        </Button>
      </div>
      <ConfirmIdentity />
      <ErrorNote error={reset.error ?? update.error ?? signOut.error} />
      {(reset.isPending || update.isPending || signOut.isPending) && (
        <p role="status">Modification en cours…</p>
      )}
      {signOut.isSuccess && (
        <p role="status">
          Tous les appareils de ce compte sont déconnectés.
          {(signOut.variables.body as { erase: boolean }).erase && " Leur effacement est demandé."}
        </p>
      )}
      {todo && (
        <DeactivationNotice key={todo.user.id} result={todo} onClose={() => setTodo(null)} />
      )}
      <Async q={q}>
        {({ users }) => <Accounts users={users} onEdit={setEditor} onAction={ask} />}
      </Async>
      {editor !== undefined && (
        <AccountSheet
          user={editor}
          onClose={() => setEditor(undefined)}
          onCreated={(s) => {
            setEditor(undefined);
            setSecret(s);
          }}
          onAction={ask}
        />
      )}
      {secret && (
        <PasswordSheet
          secret={secret}
          onClose={() => {
            setSecret(null);
            reset.reset();
          }}
        />
      )}
      <ConfirmDialog
        open={!!confirm}
        danger={action !== "activate"}
        title={
          action === "reset"
            ? "Réinitialiser le mot de passe ?"
            : action === "signout"
              ? "Déconnecter tous les appareils ?"
              : action === "erase"
                ? "Effacer les appareils de ce compte ?"
                : `${label} ce compte ?`
        }
        message={
          action === "reset"
            ? `${name} devra utiliser un nouveau mot de passe provisoire. Toutes les sessions du compte seront fermées.`
            : action === "signout"
              ? `${name} devra se reconnecter partout avec son mot de passe actuel. Les alertes, les verrous et le lien d’agenda du compte seront retirés.`
              : action === "erase"
                ? `Chaque appareil de ${name} sera déconnecté et ses données AquaPresence effacées à la prochaine ouverture avec du réseau. Les saisies non envoyées seront perdues, y compris sur les appareils encore en sa possession.`
                : action === "activate"
                  ? `${name} pourra se reconnecter avec son mot de passe actuel.`
                  : `${name} ne pourra plus se connecter. Les séances à venir non verrouillées seront libérées. Les séances verrouillées devront être réaffectées.`
        }
        confirmLabel={label}
        onConfirm={run}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
