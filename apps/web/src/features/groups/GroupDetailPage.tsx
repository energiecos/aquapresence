import { PersonalRecord, range } from "./PersonalRecord";
import { canAccess, plain, formatDateFr, type Swimmer } from "@aquapresence/shared";
import { Fragment, useState } from "react";
import { Link, useParams, useLocation } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { CoachChip } from "../../components/ui/CoachChip";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { Sheet } from "../../components/ui/Sheet";
import {
  claimSession,
  releaseSession,
  takeOverSession,
  updateSwimmer,
  useGroupDetail,
  useGroupSummaries,
  type GroupDetail,
  type TodaySession,
} from "../../db/repository";
import { deleteSwimmer } from "../../db/sync";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "../../lib/cn";
import { useAuth } from "../auth/AuthContext";
import { TrialSheet } from "../trials/TrialSheet";
import { SwimmerSheet } from "./SwimmerSheet";

const WEEKDAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const TABS = ["Nageurs", "Créneaux", "Séances"] as const;
type Tab = (typeof TABS)[number];
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Action impossible.");

export function GroupDetailPage() {
  const { groupId = "" } = useParams();
  const detail = useGroupDetail(groupId);
  const [tab, setTab] = useState<Tab>("Nageurs");

  if (detail === undefined) return null; // a few ms of local read: no spinner
  if (detail === null) {
    return (
      <>
        <BackLink />
        <Card className="text-muted">Ce groupe n'est pas disponible sur cet appareil.</Card>
      </>
    );
  }
  return (
    <>
      <BackLink />
      <h1 className="mb-4 flex items-center gap-3 text-2xl font-bold">
        <span
          className="size-5 shrink-0 rounded-full"
          style={{ backgroundColor: detail.group.color }}
          aria-hidden="true"
        />
        {detail.group.name}
      </h1>
      <div role="tablist" aria-label="Sections du groupe" className="mb-4 grid grid-cols-3 gap-2">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-selected={tab === t}
            aria-controls="tab-panel"
            onClick={() => setTab(t)}
            className={cn(
              "min-h-12 rounded-xl border-2 font-semibold",
              tab === t ? "border-brand bg-brand text-on-brand" : "border-line text-fg",
            )}
          >
            {t}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`}>
        {tab === "Nageurs" && <SwimmersTab detail={detail} />}
        {tab === "Créneaux" && <SlotsTab detail={detail} />}
        {tab === "Séances" && <UpcomingTab detail={detail} />}
      </div>
    </>
  );
}

const BackLink = () => (
  <Link to="/groupes" className="mb-2 inline-flex min-h-12 items-center font-semibold text-brand">
    ← Groupes
  </Link>
);

// --- Nageurs ---
function SwimmersTab({ detail }: { detail: GroupDetail }) {
  const { user } = useAuth();
  const person = useLocation().state?.person;
  const [query, setQuery] = useState(() => {
    const s = detail.swimmers.find((x) => x.id === person);
    return s ? s.firstName + " " + s.lastName : "";
  });
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Swimmer | "new" | null>(null);
  const [record, openRecord] = useState<Swimmer>();
  const [adding, setAdding] = useState(false); // the record opens on the form for another group
  const open = (s: Swimmer, add = false) => {
    setAdding(add);
    openRecord(s);
  };
  const [moving, setMoving] = useState<Swimmer | null>(null);
  const [trying, setTrying] = useState<Swimmer | null>(null);
  const [deleting, setDeleting] = useState<Swimmer | null>(null);
  const [removing, setRemoving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const queries = useQueryClient();
  const menu = useContextMenu();
  const [archiving, setArchiving] = useState<Swimmer | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  async function confirmDelete() {
    if (!user || !deleting || removing) return;
    setRemoving(true);
    setDeleteError(null);
    try {
      await deleteSwimmer(user.id, deleting);
      void queries.invalidateQueries({ queryKey: ["admin"] });
      setDeleting(null);
    } catch (e) {
      setDeleteError(messageOf(e));
    } finally {
      setRemoving(false);
    }
  }
  const terms = plain(query.trim()).split(/\s+/);
  const list = detail.swimmers.filter(
    (s) =>
      (showArchived || !s.archived) &&
      terms.every((t) => plain(s.firstName + " " + s.lastName).includes(t)),
  );
  const run = (job: () => Promise<unknown>) => {
    setError(null);
    job().catch((e) => setError(messageOf(e)));
  };

  // Without the right to approve trials, changing group is a trial too.
  const direct = canAccess(user, "trials");
  const canTry = (s: Swimmer) => !s.archived && !s.trial;
  const canDelete = (s: Swimmer) => user.role === "admin" || s.createdBy === user.id;
  /** The buttons of a swimmer; the context menu offers the same ones. */
  const actions = (s: Swimmer): MenuItem[] => [
    ...(!s.period || user.role === "admin"
      ? [{ label: "Modifier", icon: "edit" as const, onSelect: () => setEditing(s) }]
      : []),
    ...((direct ? !s.period && !s.trial : canTry(s))
      ? [
          {
            label: "Déplacer",
            icon: "groups" as const,
            onSelect: () => (direct ? setMoving : setTrying)(s),
          },
        ]
      : []),
    s.archived
      ? {
          label: "Désarchiver",
          icon: "backup",
          onSelect: () => run(() => updateSwimmer(user, s.id, { archived: false })),
        }
      : { label: "Archiver", icon: "backup", onSelect: () => setArchiving(s) },
    ...(canDelete(s)
      ? [
          {
            label: "Supprimer",
            icon: "trash" as const,
            danger: true,
            onSelect: () => {
              setDeleteError(null);
              setDeleting(s);
            },
          },
        ]
      : []),
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          className="min-h-12 w-full rounded-xl border border-line bg-surface px-4 md:w-auto md:flex-1"
          type="search"
          aria-label="Rechercher un nageur"
          placeholder="Rechercher un nageur"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="flex min-h-12 items-center gap-3 font-medium">
          <input
            type="checkbox"
            className="size-6"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          Afficher les archivés
        </label>
        <Button onClick={() => setEditing("new")}>Ajouter</Button>
      </div>
      {error && (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      )}
      {!list.length && <Card className="text-muted">Aucun nageur.</Card>}
      {[false, true].map((trial) => {
        const part = list.filter((s) => !!s.trial === trial);
        return (
          <Fragment key={String(trial)}>
            {trial && !!part.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <h2 className="text-lg font-bold">À l’essai ({part.length})</h2>
                <Link
                  to="/essais"
                  className="inline-flex min-h-11 items-center font-semibold text-brand"
                >
                  Validations ›
                </Link>
              </div>
            )}
            <ul className="space-y-3">
              {part.map((s) => (
                <li key={s.id}>
                  <Card
                    {...menu.on(`${s.lastName.toLocaleUpperCase("fr")} ${s.firstName}`, [
                      { label: "Dossier individuel", icon: "account", onSelect: () => open(s) },
                      direct &&
                        canTry(s) && {
                          label: "Tester dans un autre groupe",
                          icon: "check",
                          onSelect: () => setTrying(s),
                        },
                      user.role === "admin" &&
                        !s.archived &&
                        !s.trial && {
                          label: "Ajouter à un autre groupe",
                          icon: "groups",
                          onSelect: () => open(s, true),
                        },
                      ...actions(s),
                    ])}
                    className={cn(
                      "grid items-center gap-3 lg:grid-cols-[minmax(0,1fr)_27rem]",
                      s.archived && "opacity-70",
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-bold wrap-anywhere">
                          {s.lastName.toLocaleUpperCase("fr")} {s.firstName}
                        </h3>
                        {s.period && <p className="text-sm text-muted">{range(s.period)}</p>}
                        <button
                          type="button"
                          className="text-brand font-semibold min-h-11 underline underline-offset-4"
                          onClick={() => open(s)}
                        >
                          Dossier individuel
                        </button>
                        {user.role === "admin" && !s.archived && !s.trial && (
                          <button
                            type="button"
                            className="ml-4 min-h-11 font-semibold text-brand underline underline-offset-4"
                            onClick={() => open(s, true)}
                          >
                            Autre groupe
                          </button>
                        )}
                        {direct && canTry(s) && (
                          <button
                            type="button"
                            className="ml-4 min-h-11 font-semibold text-brand underline underline-offset-4"
                            onClick={() => setTrying(s)}
                          >
                            Tester ailleurs
                          </button>
                        )}
                        {(s.birthYear || s.notes) && (
                          <p className="text-muted">
                            {[
                              user.role === "admin" && s.birthDate
                                ? formatDateFr(s.birthDate)
                                : s.birthYear,
                              s.notes,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </div>
                      {s.archived && <Badge>Archivé</Badge>}
                      {s.trial && <Badge tone="warn">À l’essai</Badge>}
                    </div>
                    <div
                      className={cn(
                        "grid gap-2",
                        actions(s).length > 3 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3",
                      )}
                    >
                      {actions(s).map(({ label, danger, onSelect }) => (
                        <Button
                          key={label}
                          variant="secondary"
                          className={cn("px-2", danger && "text-danger")}
                          onClick={onSelect}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          </Fragment>
        );
      })}
      {menu.view}
      {record && (
        <PersonalRecord
          swimmer={record}
          admin={user.role === "admin"}
          adding={adding}
          close={() => openRecord(undefined)}
        />
      )}
      <Sheet
        open={!!deleting}
        title="Mettre cette fiche à la corbeille ?"
        onClose={() => {
          if (!removing) setDeleting(null);
        }}
      >
        {deleting && (
          <div className="space-y-4">
            <p className="font-semibold wrap-anywhere">
              {deleting.firstName} {deleting.lastName} · {detail.group.name}
            </p>
            <p>
              La fiche et les commentaires d’appel seront placés dans la corbeille du bureau. Les
              résultats des appels resteront dans l’historique sous « Nageur supprimé ».
            </p>
            {deleting.period && (
              <p>Cette action concerne uniquement cette inscription dans ce groupe.</p>
            )}
            <p>Pour conserver la fiche et pouvoir la réactiver, utilise « Archiver ».</p>
            {deleteError && (
              <p role="alert" className="text-danger">
                {deleteError}
              </p>
            )}
            <div className="grid gap-3">
              <Button variant="danger" loading={removing} onClick={() => void confirmDelete()}>
                Mettre à la corbeille
              </Button>
              <Button variant="secondary" disabled={removing} onClick={() => setDeleting(null)}>
                Annuler
              </Button>
            </div>
          </div>
        )}
      </Sheet>
      {editing && (
        <SwimmerSheet
          groupId={detail.group.id}
          swimmer={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {trying && <TrialSheet swimmer={trying} onClose={() => setTrying(null)} />}
      {moving && (
        <MoveSheet
          swimmer={moving}
          onClose={() => setMoving(null)}
          onMove={(groupId) => {
            setMoving(null);
            run(() => updateSwimmer(user, moving.id, { groupId }));
          }}
        />
      )}
      <ConfirmDialog
        open={!!archiving}
        danger
        title="Archiver ce nageur ?"
        message={`${archiving?.firstName ?? ""} ${archiving?.lastName ?? ""} ne figurera plus dans l'appel. L'historique est conservé.`}
        confirmLabel="Archiver"
        onConfirm={() => {
          const s = archiving;
          setArchiving(null);
          if (s) run(() => updateSwimmer(user, s.id, { archived: true }));
        }}
        onCancel={() => setArchiving(null)}
      />
    </div>
  );
}

function MoveSheet({
  swimmer,
  onClose,
  onMove,
}: {
  swimmer: Swimmer;
  onClose(): void;
  onMove(groupId: string): void;
}) {
  const others = (useGroupSummaries() ?? []).filter((g) => g.id !== swimmer.groupId);
  const [target, setTarget] = useState("");
  return (
    <Sheet open onClose={onClose} title={`Déplacer ${swimmer.firstName} ${swimmer.lastName}`}>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="move-group" className="block font-medium">
            Nouveau groupe
          </label>
          <select
            id="move-group"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="min-h-12 w-full rounded-xl border-2 border-line bg-surface px-4 text-base text-fg"
          >
            <option value="">Choisir…</option>
            {others.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-3">
          <Button disabled={!target} onClick={() => onMove(target)}>
            Déplacer
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

// --- Créneaux (read only; the admin manages them in the Admin area) ---
function SlotsTab({ detail }: { detail: GroupDetail }) {
  const { user } = useAuth();
  return (
    <div className="space-y-4">
      {user?.role === "admin" && (
        <Link
          to="/admin/groupes"
          className="inline-flex min-h-12 items-center rounded-xl border-2 border-line px-5 font-semibold"
        >
          Gérer
        </Link>
      )}
      {!detail.slots.length && <Card className="text-muted">Aucun créneau.</Card>}
      <ul className="grid items-start gap-4 md:grid-cols-2">
        {detail.slots.map((s) => (
          <li key={s.id}>
            <Card className="space-y-2">
              <h3 className="text-lg font-bold">
                {WEEKDAYS[s.weekday - 1]} · {s.startTime}–{s.endTime}
              </h3>
              {(s.location || s.lanes) && (
                <p className="text-muted">{[s.location, s.lanes].filter(Boolean).join(" · ")}</p>
              )}
              <CoachChip name={s.coachName} locked={s.coachLocked} />
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- Prochaines séances (7 jours) ---
function UpcomingTab({ detail }: { detail: GroupDetail }) {
  const { user } = useAuth();
  const [replacing, setReplacing] = useState<TodaySession | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  const run = (job: () => Promise<unknown>) => {
    setError(null);
    job().catch((e) => setError(messageOf(e)));
  };

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      )}
      {!detail.upcoming.length && (
        <Card className="text-muted">Aucune séance dans les 7 prochains jours.</Card>
      )}
      <ul className="grid items-start gap-4 md:grid-cols-2">
        {detail.upcoming.map((s) => {
          const can = (a: TodaySession["availableActions"][number]) =>
            s.availableActions.includes(a);
          return (
            <li key={s.id}>
              <Card className="space-y-3">
                <div>
                  <h3 className="text-lg font-bold first-letter:uppercase">
                    {formatDateFr(`${s.date}T12:00:00Z`)}
                  </h3>
                  <p className="text-muted">
                    {s.startTime}–{s.endTime}
                    {s.location && ` · ${s.location}`}
                    {s.lanes && ` · ${s.lanes}`}
                  </p>
                </div>
                <CoachChip name={s.coachName} locked={s.coachLocked} />
                <div className="grid gap-2">
                  {can("claim") && (
                    <Button onClick={() => run(() => claimSession(user, s.id))}>Prendre</Button>
                  )}
                  {can("takeover") && (
                    <Button variant="secondary" onClick={() => setReplacing(s)}>
                      Reprendre
                    </Button>
                  )}
                  {can("release") && (
                    <Button variant="ghost" onClick={() => run(() => releaseSession(user, s.id))}>
                      Rendre
                    </Button>
                  )}
                  <Link
                    to={`/appel/${s.id}`}
                    className="inline-flex min-h-12 items-center justify-center rounded-xl border-2 border-line px-5 font-semibold"
                  >
                    {can("writeAttendance") ? "Faire l'appel" : "Voir l'appel"}
                  </Link>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={!!replacing}
        title="Reprendre la séance ?"
        message={`Tu vas remplacer ${replacing?.coachName ?? "le responsable"} sur cette séance.`}
        confirmLabel="Reprendre"
        onConfirm={() => {
          const s = replacing;
          setReplacing(null);
          if (s) run(() => takeOverSession(user, s.id));
        }}
        onCancel={() => setReplacing(null)}
      />
    </div>
  );
}
