import {
  appliesToTeam,
  callLabel,
  canAccess,
  closedAllDay,
  parisToUtcIso,
  toParisDate,
  weekRange,
} from "@aquapresence/shared";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState, type HTMLAttributes, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { CoachChip } from "../../components/ui/CoachChip";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useContextMenu } from "../../components/ui/ContextMenu";
import { Icon } from "../../components/ui/Icon";
import { getMeta } from "../../db/dexie";
import {
  claimSession,
  ensureSessionsFromSlots,
  releaseSession,
  takeOverSession,
  useTodaySessions,
  type TodaySession,
} from "../../db/repository";
import { useSyncState } from "../../db/sync";
import { AssignSheet } from "../admin/AssignSheet";
import { RemoveSessionsSheet, useRestoreSessions } from "../admin/RemoveSessionsSheet";
import { useAuth } from "../auth/AuthContext";
import { NewSessionSheet } from "./NewSessionSheet";
import { Summary, Week, dayName } from "./Week";

type Ask = (s: TodaySession) => void;

/** Buttons come from availableActions() (assignment.ts): nothing is decided here. */
function SessionCard({
  s,
  onClaim,
  onTakeOver,
  onRelease,
  menu,
}: {
  s: TodaySession;
  menu(s: TodaySession): Pick<HTMLAttributes<HTMLElement>, "onContextMenu">;
  onClaim: Ask;
  onTakeOver: Ask;
  onRelease: Ask;
}) {
  const can = (a: TodaySession["availableActions"][number]) => s.availableActions.includes(a);
  const open = `/appel/${s.id}`;
  const link =
    "action inline-flex min-h-12 items-center justify-center rounded-[.65rem] px-4 py-2 font-semibold";
  return (
    <Card role="group" aria-label={s.groupName} className="space-y-4" {...menu(s)}>
      <div className="flex items-start gap-3 sm:gap-5">
        <time className="shrink-0 text-lg font-bold">
          {s.startTime}
          <span className="block text-sm font-medium text-muted">{s.endTime}</span>
        </time>
        <span
          className="mt-1 h-11 w-1 shrink-0 rounded-full"
          style={{ backgroundColor: s.groupColor }}
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold">{s.groupName}</h3>
          <div className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
            <CoachChip name={s.coachName} locked={s.coachLocked} />
            {s.location && (
              <span>
                <span className="hidden sm:inline">· </span>
                {s.location}
              </span>
            )}
            {s.lanes && <span className="font-semibold text-brand">{s.lanes}</span>}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p
            className="inline-flex items-center gap-1 font-semibold"
            aria-label={`${s.markedCount} appelés sur ${s.swimmerCount}`}
          >
            <span>
              {s.markedCount}/{s.swimmerCount}
            </span>
            {s.status === "done" && (
              <span className="text-ok">
                <Icon name="check" />
              </span>
            )}
          </p>
          <span className="block text-xs text-muted">{callLabel(s, s.markedCount)}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {can("claim") && !s.coachId ? (
          <Button className="grow sm:grow-0" onClick={() => onClaim(s)}>
            Prendre et faire l'appel
          </Button>
        ) : can("writeAttendance") ? (
          <Link to={open} className={link + " grow bg-brand text-on-brand sm:grow-0"}>
            Faire l'appel
          </Link>
        ) : (
          <Link to={open} className={link + " grow border border-line sm:grow-0"}>
            Voir l'appel
          </Link>
        )}
        {can("takeover") && (
          <Button variant="secondary" onClick={() => onTakeOver(s)}>
            Reprendre
          </Button>
        )}
        {can("release") && (
          <Button variant="ghost" onClick={() => onRelease(s)}>
            Rendre
          </Button>
        )}
        <Button
          variant="ghost"
          className="px-3"
          aria-haspopup="menu"
          aria-label={`Autres actions pour ${s.groupName}`}
          onClick={(e) => menu(s).onContextMenu?.(e as MouseEvent<HTMLButtonElement>)}
        >
          <Icon name="more" />
        </Button>
      </div>
    </Card>
  );
}

export function TodayPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [clock, setClock] = useState(Date.now);
  const current = toParisDate(new Date(clock).toISOString());
  const periods = useLiveQuery(() => getMeta("closures"));
  const venues = useLiveQuery(() => getMeta("venues"));
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const update = () => setClock(Date.now());
    const timer = setInterval(update, 15000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const date =
    selected && weekRange(current).from <= selected && selected <= weekRange(current).to
      ? selected
      : current;
  const shut = !!periods && closedAllDay(periods, date, venues ?? []);
  const today = useTodaySessions(date);
  const { phase } = useSyncState();

  const [replacing, setReplacing] = useState<TodaySession | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contextMenu = useContextMenu();
  const restore = useRestoreSessions();
  const [assigning, setAssigning] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const all = today ? [...today.mine, ...today.available, ...today.others] : [];

  // Online, the bootstrap brings today's sessions; offline they are created from the local slots.
  useEffect(() => {
    if (user && date === current && (phase === "offline" || phase === "error")) {
      ensureSessionsFromSlots(user, date).catch((e) => setError(messageOf(e)));
    }
  }, [user, phase, date, current]);

  if (!user) return null;
  const run = async (job: () => Promise<unknown>) => {
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const claim: Ask = (s) =>
    void run(async () => {
      await claimSession(user, s.id);
      await navigate(`/appel/${s.id}`);
    });

  const menu = (s: TodaySession) =>
    contextMenu.on(`${s.groupName} · ${s.startTime}`, [
      {
        label: s.availableActions.includes("writeAttendance") ? "Faire l’appel" : "Voir l’appel",
        icon: "check",
        onSelect: () => void navigate(`/appel/${s.id}`),
      },
      {
        label: "Fiche du groupe",
        icon: "groups",
        onSelect: () => void navigate(`/groupes/${s.groupId}`),
      },
      user.role === "admin" && {
        label: "Responsable et verrouillage",
        icon: "account",
        onSelect: () => setAssigning(s.id),
      },
      canAccess(user, "sessions") &&
        s.seasonStatus !== "closed" &&
        appliesToTeam(user, s.groupId) && {
          label: "Supprimer la séance",
          icon: "trash",
          danger: true,
          onSelect: () => setRemoving(s.id),
        },
    ]);

  const ready = (s: TodaySession) =>
    s.status === "planned" &&
    s.availableActions.includes("writeAttendance") &&
    clock >= Date.parse(parisToUtcIso(s.date, s.startTime)) - 1800000 &&
    clock < Date.parse(parisToUtcIso(s.date, s.endTime));
  const replacements = [...(today?.available ?? []), ...(today?.others ?? [])].filter(
    (s) => s.inTeam && s.status === "planned",
  );
  const sections =
    user.role === "coach"
      ? ([
          ["Appels en cours ou dans les 30 min", today?.mine.filter(ready)],
          ["Mes séances", today?.mine.filter((s) => !ready(s))],
          [
            "Mon équipe · remplacements",
            [...(today?.available ?? []), ...(today?.others ?? [])]
              .filter((s) => s.status === "planned")
              .sort((a, b) => a.startTime.localeCompare(b.startTime)),
          ],
          [
            "Appels terminés de mon équipe",
            [...(today?.available ?? []), ...(today?.others ?? [])].filter(
              (s) => s.status === "done",
            ),
          ],
        ] as const)
      : ([
          ["Appels en cours ou dans les 30 min", today?.mine.filter(ready)],
          ["Mes séances", today?.mine.filter((s) => !ready(s))],
          ["Mon équipe · remplacements", replacements],
          ["À prendre", today?.available.filter((s) => !replacements.includes(s))],
          ["Autres séances", today?.others.filter((s) => !replacements.includes(s))],
        ] as const);
  const empty = today && !today.mine.length && !today.available.length && !today.others.length;

  return (
    <>
      <div className="mb-6 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold first-letter:uppercase">
            {date === current ? "Aujourd'hui" : dayName(date).split(" ")[0]}
          </h1>
          <p className="mt-1 text-sm text-muted sm:text-base">
            {dayName(date).slice(dayName(date).indexOf(" ") + 1)}
          </p>
        </div>
        {!shut && (
          <Button onClick={() => setCreating(true)} aria-label="Séance ponctuelle">
            <Icon name="plus" />
            <span className="hidden sm:inline">Séance ponctuelle</span>
            <span className="sm:hidden">Séance</span>
          </Button>
        )}
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <Week
            date={date}
            current={current}
            onChange={(d) => setSelected(d === current ? "" : d)}
          />
          {periods
            ?.filter((p) => p.startDate <= date && p.endDate >= date)
            .map((p) => (
              <Card key={p.id} className="mb-4 border-warn">
                <strong>Fermeture · {p.location || "Tous les sites"}</strong>
                <p>
                  {p.startTime} – {p.endTime} · {p.reason}
                </p>
              </Card>
            ))}
          {error && (
            <p role="alert" className="mb-4 font-medium text-danger">
              {error}
            </p>
          )}
          {restore.note && <div className="mb-4">{restore.note}</div>}
          {empty && phase === "syncing" && <p role="status">Chargement des séances…</p>}
          {empty && phase !== "syncing" && (
            <Card className="space-y-3">
              <h2 className="text-lg font-bold">Aucune séance pour cette journée</h2>
              <p className="text-muted">Sélectionne un autre jour pour consulter le planning.</p>
              {user.role === "admin" && (
                <Link className="inline-flex py-2 font-semibold text-brand" to="/admin/groupes">
                  Gérer les groupes et les créneaux
                </Link>
              )}
            </Card>
          )}
          {sections.map(
            ([title, list]) =>
              !!list?.length && (
                <section key={title} aria-label={title} className="mb-6 space-y-3">
                  <h2 className="text-lg font-bold">
                    {title}{" "}
                    <span className="ml-1 rounded-md bg-brand/10 px-2 py-0.5 text-sm text-brand">
                      {list.length}
                    </span>
                  </h2>
                  {list.map((s) => (
                    <SessionCard
                      key={s.id}
                      s={s}
                      menu={menu}
                      onClaim={claim}
                      onTakeOver={setReplacing}
                      onRelease={(x) => void run(() => releaseSession(user, x.id))}
                    />
                  ))}
                </section>
              ),
          )}
        </div>
        {today && <Summary admin={user.role === "admin"} sessions={all} />}
      </div>
      <ConfirmDialog
        open={!!replacing}
        title="Reprendre la séance ?"
        message={`Tu vas remplacer ${replacing?.coachName ?? "le responsable"} sur cette séance.`}
        confirmLabel="Reprendre"
        onConfirm={() => {
          const s = replacing;
          setReplacing(null);
          if (s) void run(() => takeOverSession(user, s.id));
        }}
        onCancel={() => setReplacing(null)}
      />
      {contextMenu.view}
      <AssignSheet
        target={all.find((s) => s.id === assigning) ?? null}
        onClose={() => setAssigning(undefined)}
        onRemove={setRemoving}
      />
      <RemoveSessionsSheet
        sessions={all.filter((s) => s.id === removing).map((s) => ({ ...s, marks: s.markedCount }))}
        onClose={() => setRemoving(undefined)}
        onRemoved={restore.onRemoved}
      />
      {creating && (
        <NewSessionSheet
          open
          date={date}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            void navigate(`/appel/${id}`);
          }}
        />
      )}
    </>
  );
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Action impossible.");
