import { PersonalRecord, range } from "./PersonalRecord";
import {
  canAccess,
  plain,
  dayFr,
  formatDateFr,
  toParisDate,
  type AdminGroup,
  type Swimmer,
} from "@aquapresence/shared";
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { CoachChip } from "../../components/ui/CoachChip";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { Icon } from "../../components/ui/Icon";
import { SearchBox } from "../../components/ui/SearchBox";
import { Sheet } from "../../components/ui/Sheet";
import {
  canWriteTeam,
  claimSession,
  releaseSession,
  takeOverSession,
  updateSwimmer,
  useCoaches,
  useGroupSummaries,
  type GroupDetail,
  type TodaySession,
} from "../../db/repository";
import { deleteSwimmer } from "../../db/sync";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "../../lib/cn";
import { WEEKDAYS } from "../admin/lib";
import { SlotsPanel } from "../admin/SlotsPanel";
import { useAuth } from "../auth/AuthContext";
import { barButton, PageHeader } from "../layout/PageHeader";
import { TrialSheet } from "../trials/TrialSheet";
import { AwaySheet } from "./AwaySheet";
import { SwimmerSheet } from "./SwimmerSheet";

const TABS = ["Nageurs", "Créneaux", "Séances"] as const;
type Tab = (typeof TABS)[number];
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Action impossible.");

/** One group: beside the list on a wide screen, a page of its own on a phone. */
export function GroupPanel({
  detail,
  office,
  wide,
  actions,
  onAdd,
}: {
  detail: GroupDetail;
  office?: AdminGroup; // online administrators: slots are edited here
  wide: boolean;
  actions: (MenuItem | false | undefined)[]; // of the group itself
  onAdd?(): void; // not for a group that is only read
}) {
  const [tab, setTab] = useState<Tab>("Nageurs");
  const [showArchived, setShowArchived] = useState(false);
  const menu = useContextMenu();
  const coaches = useCoaches();
  const { group } = detail;
  const [lead, ...others] = (group.coachIds ?? []).map(
    (id) => coaches.find((c) => c.id === id)?.displayName ?? "…",
  );
  const count = detail.swimmers.filter((s) => !s.archived).length;
  const total = { Nageurs: count, Créneaux: detail.slots.length, Séances: 0 };
  const [edit, ...rest] = actions;
  const more = (
    <button
      type="button"
      className={barButton}
      aria-label="Autres actions du groupe"
      aria-haspopup="menu"
      onClick={(e) =>
        menu.open(e, group.name, [
          !wide && edit,
          detail.swimmers.some((s) => s.archived) && {
            label: showArchived ? "Masquer les nageurs archivés" : "Voir les nageurs archivés",
            icon: "eye",
            onSelect: () => setShowArchived(!showArchived),
          },
          ...rest,
        ])
      }
    >
      <Icon name="more" />
    </button>
  );
  const box = wide ? "lines" : "list";
  return (
    <section
      aria-label={group.name}
      className={cn(wide && "overflow-hidden rounded-2xl border border-line/65 bg-surface")}
    >
      {wide ? (
        <header className="flex items-start gap-2 px-5 pt-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold wrap-anywhere">{group.name}</h2>
            <p className="text-sm text-muted">
              {lead ? `Titulaire ${lead}` : "Sans titulaire"}
              {!!others.length &&
                ` · Remplaçant${others.length > 1 ? "s" : ""} ${others.join(", ")}`}
            </p>
          </div>
          {edit && (
            <Button variant="secondary" onClick={edit.onSelect}>
              Modifier
            </Button>
          )}
          {more}
        </header>
      ) : (
        <PageHeader
          title={group.name}
          color={group.color}
          back={{ to: "/groupes", label: "Retour aux groupes" }}
          search={false}
          subtitle={`${count} nageur${count > 1 ? "s" : ""} · ${lead ?? "Sans titulaire"}`}
        >
          {onAdd && (
            <button
              type="button"
              className={barButton}
              aria-label="Ajouter un nageur"
              onClick={onAdd}
            >
              <Icon name="plus" />
            </button>
          )}
          {more}
        </PageHeader>
      )}
      <div
        role="tablist"
        aria-label="Sections du groupe"
        className={cn("page-tabs", wide && "mb-0! px-5")}
      >
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-selected={tab === t}
            aria-controls="tab-panel"
            onClick={() => setTab(t)}
          >
            {t} {total[t] || ""}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`}>
        {tab === "Nageurs" && (
          <SwimmersTab
            detail={detail}
            showArchived={showArchived}
            writable={!!onAdd}
            box={box}
            wide={wide}
          />
        )}
        {tab === "Créneaux" &&
          (office ? (
            <SlotsPanel group={office} box={box} />
          ) : (
            <SlotsTab detail={detail} box={box} />
          ))}
        {tab === "Séances" && <UpcomingTab detail={detail} box={box} />}
      </div>
      {menu.view}
    </section>
  );
}

// --- Nageurs ---
function SwimmersTab({
  detail,
  showArchived,
  writable,
  box,
  wide,
}: {
  detail: GroupDetail;
  showArchived: boolean;
  writable: boolean;
  box: string;
  wide: boolean;
}) {
  const { user } = useAuth();
  const person = useLocation().state?.person;
  const [query, setQuery] = useState(() => {
    const s = detail.swimmers.find((x) => x.id === person);
    return s ? s.firstName + " " + s.lastName : "";
  });
  const [editing, setEditing] = useState<Swimmer | null>(null);
  const [record, openRecord] = useState<Swimmer>();
  const [adding, setAdding] = useState(false); // the record opens on the form for another group
  const open = (s: Swimmer, add = false) => {
    setAdding(add);
    openRecord(s);
  };
  const [moving, setMoving] = useState<Swimmer | null>(null);
  const [trying, setTrying] = useState<Swimmer | null>(null);
  const [away, setAway] = useState<Swimmer | null>(null);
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
  const canTry = (s: Swimmer) => !s.archived && !s.trial && (writable || direct);
  const canDelete = (s: Swimmer) => user.role === "admin" || s.createdBy === user.id;
  const actions = (s: Swimmer): (MenuItem | false)[] => [
    { label: "Dossier individuel", icon: "account", onSelect: () => open(s) },
    writable &&
      (!s.period || user.role === "admin") && {
        label: "Modifier la fiche",
        icon: "edit",
        onSelect: () => setEditing(s),
      },
    writable &&
      !s.archived && {
        label: "Absence annoncée",
        icon: "calendar",
        onSelect: () => setAway(s),
      },
    writable &&
      direct &&
      !s.period &&
      !s.trial && {
        label: "Déplacer dans un autre groupe",
        icon: "groups",
        onSelect: () => setMoving(s),
      },
    canTry(s) && {
      label: "Tester dans un autre groupe",
      icon: "check",
      onSelect: () => setTrying(s),
    },
    user.role === "admin" &&
      !s.archived &&
      !s.trial && {
        label: "Ajouter à un autre groupe",
        icon: "plus",
        onSelect: () => open(s, true),
      },
    writable && s.archived
      ? {
          label: "Désarchiver",
          icon: "backup",
          onSelect: () => run(() => updateSwimmer(user, s.id, { archived: false })),
        }
      : writable && {
          label: "Archiver",
          icon: "backup",
          danger: true,
          onSelect: () => setArchiving(s),
        },
    writable &&
      canDelete(s) && {
        label: "Supprimer",
        icon: "trash",
        danger: true,
        onSelect: () => {
          setDeleteError(null);
          setDeleting(s);
        },
      },
  ];
  return (
    <>
      <div className={cn("space-y-3", wide ? "px-5 py-3" : "mb-4")}>
        <SearchBox label="Rechercher un nageur" value={query} onChange={setQuery} />
        {!writable && (
          <p className="text-sm text-muted">Hors de ton équipe : ce groupe est en lecture seule.</p>
        )}
        {error && (
          <p role="alert" className="font-medium text-danger">
            {error}
          </p>
        )}
      </div>
      <ul className={box}>
        {!list.length && <li className="line text-muted">Aucun nageur.</li>}
        {list.map((s) => {
          const name = `${s.lastName} ${s.firstName}`;
          const absences = detail.absences.get(s.id);
          return (
            <li key={s.id} className={cn(s.archived && "opacity-70")}>
              <button
                type="button"
                className="line focus-visible:-outline-offset-4"
                aria-haspopup="menu"
                onClick={(e) => menu.open(e, name, actions(s))}
                {...menu.on(name, actions(s))}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold wrap-anywhere">{name}</span>
                  <span className="block text-sm text-muted">
                    {[
                      user.role === "admin" && s.birthDate
                        ? formatDateFr(s.birthDate)
                        : s.birthYear,
                      s.period && range(s.period),
                      s.away &&
                        s.away.to >= toParisDate(new Date().toISOString()) &&
                        `Absence annoncée du ${dayFr(s.away.from)} au ${dayFr(s.away.to)}`,
                      s.notes,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {s.archived && <Badge>Archivé</Badge>}
                {s.trial && <Badge tone="brand">À l’essai</Badge>}
                {!!absences && <Badge tone="warn">{absences} absences</Badge>}
                <Icon name={wide ? "more" : "arrow"} className="size-4 shrink-0 text-muted" />
              </button>
            </li>
          );
        })}
      </ul>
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
          swimmer={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {away && <AwaySheet swimmer={away} onClose={() => setAway(null)} />}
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
    </>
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
  const { user } = useAuth();
  const others = (useGroupSummaries() ?? []).filter(
    (g) => g.id !== swimmer.groupId && user && canWriteTeam(user, g),
  );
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

// --- Créneaux (read only: SlotsPanel for the administrators) ---
function SlotsTab({ detail, box }: { detail: GroupDetail; box: string }) {
  return (
    <ul className={box}>
      {!detail.slots.length && <li className="line text-muted">Aucun créneau.</li>}
      {detail.slots.map((s) => (
        <li key={s.id} className="line">
          <p className="min-w-0 flex-1">
            <span className="font-semibold">
              {WEEKDAYS[s.weekday - 1]} · {s.startTime}–{s.endTime}
            </span>
            <span className="block text-sm text-muted">
              {[s.location, s.lanes].filter(Boolean).join(" · ")}
            </span>
          </p>
          <CoachChip name={s.coachName} locked={s.coachLocked} />
        </li>
      ))}
    </ul>
  );
}

// --- Prochaines séances (7 jours) ---
function UpcomingTab({ detail, box }: { detail: GroupDetail; box: string }) {
  const { user } = useAuth();
  const [replacing, setReplacing] = useState<TodaySession | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  const run = (job: () => Promise<unknown>) => {
    setError(null);
    job().catch((e) => setError(messageOf(e)));
  };

  return (
    <>
      {error && (
        <p role="alert" className="p-4 font-medium text-danger">
          {error}
        </p>
      )}
      <ul className={box}>
        {!detail.upcoming.length && (
          <li className="line text-muted">Aucune séance dans les 7 prochains jours.</li>
        )}
        {detail.upcoming.map((s) => {
          const can = (a: TodaySession["availableActions"][number]) =>
            s.availableActions.includes(a);
          return (
            <li key={s.id} className="line flex-wrap">
              <p className="min-w-0 flex-1 basis-56">
                <span className="block font-semibold first-letter:uppercase">
                  {formatDateFr(`${s.date}T12:00:00Z`)} · {s.startTime}–{s.endTime}
                </span>
                <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
                  <CoachChip name={s.coachName} locked={s.coachLocked} />
                  {[s.location, s.lanes].filter(Boolean).join(" · ")}
                </span>
              </p>
              <div className="flex flex-wrap gap-2">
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
                  className="action inline-flex min-h-12 items-center rounded-[.65rem] border border-line bg-surface px-4 font-semibold"
                >
                  {can("writeAttendance") ? "Faire l'appel" : "Voir l'appel"}
                </Link>
              </div>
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
    </>
  );
}
