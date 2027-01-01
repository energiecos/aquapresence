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
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { Icon } from "../../components/ui/Icon";
import { db, getMeta } from "../../db/dexie";
import {
  canWriteTeam,
  claimSession,
  ensureSessionsFromSlots,
  releaseSession,
  takeOverSession,
  useActiveGroups,
  useTodaySessions,
  type TodaySession,
} from "../../db/repository";
import { useSyncState } from "../../db/sync";
import { cn } from "../../lib/cn";
import { useMedia } from "../../lib/useMedia";
import { AssignSheet } from "../admin/AssignSheet";
import { RemoveSessionsSheet, useRestoreSessions } from "../admin/RemoveSessionsSheet";
import { useAuth } from "../auth/AuthContext";
import { useUnread } from "../communications/CommunicationsPage";
import { PageHeader } from "../layout/PageHeader";
import { useTrials } from "../trials/useTrials";
import { BudgetPanel } from "./BudgetPanel";
import { NewSessionSheet } from "./NewSessionSheet";
import { NoGroupPanel } from "./NoGroupPanel";
import { OfficePanel } from "./OfficePanel";
import { ToDo } from "./ToDo";
import { Week, dayName } from "./Week";

const link =
  "action inline-flex min-h-12 items-center justify-center rounded-[.65rem] px-4 py-2 font-semibold";
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Action impossible.");
/** « vendredi 1er janvier »: the year says nothing here. */
const shortDay = (d: string) => dayName(d).replace(/ \d{4}$/, "");

type RowProps = { s: TodaySession; onMenu(e: MouseEvent<HTMLElement>): void };

const More = ({ s, onMenu }: RowProps) => (
  <button
    type="button"
    className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-soft max-sm:-mr-2"
    aria-haspopup="menu"
    aria-label={`Autres actions pour ${s.groupName}`}
    onClick={onMenu}
  >
    <Icon name="more" />
  </button>
);

/** The session to run now, in large. */
function NowCard({ s, title, onMenu }: RowProps & { title: string }) {
  return (
    <Card
      role="group"
      aria-label={s.groupName}
      className="space-y-4 border-brand!"
      onContextMenu={onMenu}
    >
      <div className="flex gap-3">
        <span className="w-1 shrink-0 rounded-full" style={{ backgroundColor: s.groupColor }} />
        <div className="min-w-0">
          <p className="text-sm text-muted">
            {title} · {s.startTime} à {s.endTime}
          </p>
          <h2 className="text-2xl font-bold wrap-anywhere">{s.groupName}</h2>
          <p className="text-sm text-muted">
            {[
              s.location,
              s.lanes,
              s.markedCount
                ? `${s.markedCount} pointés sur ${s.swimmerCount}`
                : `${s.swimmerCount} nageur${s.swimmerCount > 1 ? "s" : ""}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <Link to={`/appel/${s.id}`} className={link + " flex-1 bg-brand text-on-brand"}>
          Faire l'appel
        </Link>
        <Button
          variant="secondary"
          className="px-3.5"
          aria-haspopup="menu"
          aria-label={`Autres actions pour ${s.groupName}`}
          onClick={onMenu}
        >
          <Icon name="more" />
        </Button>
      </div>
    </Card>
  );
}

/** One line: the time, the group, its coach, the one useful button. */
function SessionRow({ s, onMenu, children }: RowProps & { children: ReactNode }) {
  const state = callLabel(s, s.markedCount);
  return (
    <li>
      <div
        role="group"
        aria-label={s.groupName}
        className="line flex-wrap justify-end"
        onContextMenu={onMenu}
      >
        <time className="w-10.5 shrink-0 font-bold">{s.startTime}</time>
        <span className="h-9 w-1 shrink-0 rounded-full" style={{ backgroundColor: s.groupColor }} />
        {/* On a very small phone, the button goes below the name instead of cutting it. */}
        <Link to={`/appel/${s.id}`} className="min-w-33 flex-1">
          <span className="block font-semibold wrap-anywhere">{s.groupName}</span>
          <span className="block text-sm text-muted">
            <span className={s.coachName ? undefined : "font-semibold text-warn"}>
              {s.coachName ?? "Sans responsable"}
            </span>
            {s.coachLocked && " 🔒"}
            {state !== "Planifiée" && (
              <>
                {" · "}
                <span className={s.status === "done" ? "text-ok" : "font-semibold text-warn"}>
                  {state} {s.markedCount}/{s.swimmerCount}
                </span>
              </>
            )}
            {s.lanes && ` · ${s.lanes}`}
          </span>
        </Link>
        {children}
        <More s={s} onMenu={onMenu} />
      </div>
    </li>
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
  const teams = useActiveGroups().filter((g) => user && canWriteTeam(user, g));
  const trials = useTrials().data?.trials.filter((t) => t.can.approve).length ?? 0;
  const { waiting } = useUnread();
  const { phase } = useSyncState();
  const beside = useMedia("(width >= 80rem)"); // what waits goes beside the sessions
  // Known once the club has been received: this account has no group and no session at all.
  const noGroup = useLiveQuery(
    async () =>
      !!(await getMeta("since")) && !(await db.groups.count()) && !(await db.sessions.count()),
  );

  const [replacing, setReplacing] = useState<TodaySession | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const menu = useContextMenu();
  const restore = useRestoreSessions();
  const [assigning, setAssigning] = useState<string>();
  const [removing, setRemoving] = useState<string>();

  // Online, the bootstrap brings today's sessions; offline they are created from the local slots.
  useEffect(() => {
    if (user && date === current && (phase === "offline" || phase === "error")) {
      ensureSessionsFromSlots(user, date).catch((e) => setError(messageOf(e)));
    }
  }, [user, phase, date, current]);

  if (!user) return null;
  const isAdmin = user.role === "admin";
  const office = canAccess(user, "club"); // the office: the whole club, and what waits
  const treasurer = !office && canAccess(user, "payroll");
  const all = today
    ? [...today.mine, ...today.available, ...today.others].sort((a, b) =>
        a.startTime.localeCompare(b.startTime),
      )
    : [];
  const run = async (job: () => Promise<unknown>) => {
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  // Buttons come from availableActions() (assignment.ts): nothing is decided here.
  const can = (s: TodaySession, a: TodaySession["availableActions"][number]) =>
    s.availableActions.includes(a);
  const claim = (s: TodaySession) => void run(() => claimSession(user, s.id));
  const items = (s: TodaySession): (MenuItem | false)[] => [
    {
      label: can(s, "writeAttendance") ? "Faire l’appel" : "Voir l’appel",
      icon: "check",
      onSelect: () => void navigate(`/appel/${s.id}`),
    },
    can(s, "claim") &&
      !s.coachId && { label: "Prendre la séance", icon: "plus", onSelect: () => claim(s) },
    can(s, "takeover") && {
      label: "Reprendre la séance",
      icon: "account",
      onSelect: () => setReplacing(s),
    },
    can(s, "release") && {
      label: "Rendre la séance",
      icon: "undo",
      onSelect: () => void run(() => releaseSession(user, s.id)),
    },
    {
      label: "Fiche du groupe",
      icon: "groups",
      onSelect: () => void navigate(`/groupes/${s.groupId}`),
    },
    isAdmin && {
      label: "Responsable et verrouillage",
      icon: "lock",
      onSelect: () => setAssigning(s.id),
    },
    canAccess(user, "sessions") &&
      s.inTeam &&
      s.seasonStatus !== "closed" &&
      appliesToTeam(user, s.groupId) && {
        label: "Supprimer la séance",
        icon: "trash",
        danger: true,
        onSelect: () => setRemoving(s.id),
      },
  ];
  const onMenu = (s: TodaySession) => (e: MouseEvent<HTMLElement>) =>
    menu.open(e, `${s.groupName} · ${s.startTime}`, items(s));

  const starts = (s: TodaySession) => Date.parse(parisToUtcIso(s.date, s.startTime));
  const callable = (today?.mine ?? []).filter(
    (s) =>
      s.status === "planned" &&
      can(s, "writeAttendance") &&
      clock < Date.parse(parisToUtcIso(s.date, s.endTime)),
  );
  const ready = callable.filter((s) => clock >= starts(s) - 1800000);
  // Nothing within half an hour: the next one of the day.
  const big = ready.length ? ready : office || date !== current ? [] : callable.slice(0, 1);
  const rest = (list?: TodaySession[]) => (list ?? []).filter((s) => !big.includes(s));
  const sections = office
    ? ([["Séances du jour", rest(all)]] as const)
    : ([
        ["Mes séances", rest(today?.mine)],
        ["Séances à prendre", rest(today?.available)],
        ["Autres séances de mes groupes", rest(today?.others)],
      ] as const);
  const button = (s: TodaySession) => {
    if (isAdmin && !s.coachId && s.status === "planned")
      return (
        <Button variant="secondary" onClick={() => setAssigning(s.id)}>
          Affecter
        </Button>
      );
    if (can(s, "claim") && !s.coachId)
      return (
        <Button variant="secondary" onClick={() => claim(s)}>
          Prendre
        </Button>
      );
    if (!office && can(s, "takeover"))
      return (
        <Button variant="secondary" onClick={() => setReplacing(s)}>
          Reprendre
        </Button>
      );
    const due = !office && can(s, "writeAttendance") && s.status !== "done";
    return (
      <Link
        to={`/appel/${s.id}`}
        // The line already opens the call: a very small phone has no room for a second way.
        className={cn(link, "border border-line bg-surface", !due && "max-[24rem]:hidden")}
      >
        {office ? (
          "Ouvrir"
        ) : due ? (
          "Faire l'appel"
        ) : (
          <>
            Voir<span className="max-sm:sr-only">&nbsp;l'appel</span>
          </>
        )}
      </Link>
    );
  };
  const quiet = !office && !!noGroup;
  const day = shortDay(date);
  const Day = day.charAt(0).toUpperCase() + day.slice(1);
  const now = (error || restore.note || big.length > 0) && (
    <div className="min-w-0 space-y-5">
      {error && (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      )}
      {restore.note}
      {big.map((s) => (
        <NowCard
          key={s.id}
          s={s}
          title={!ready.length ? "Prochaine séance" : clock >= starts(s) ? "Maintenant" : "Bientôt"}
          onMenu={onMenu(s)}
        />
      ))}
    </div>
  );
  const sessions = (
    <div className="min-w-0 space-y-5">
      {!office && !treasurer && (
        <ToDo
          tasks={[
            { count: trials, label: "Nageurs à l’essai à valider", to: "/essais" },
            { count: waiting, label: "Remplacements à examiner", to: "/remplacements" },
          ]}
        />
      )}
      {today && !all.length && phase === "syncing" && <p role="status">Chargement des séances…</p>}
      {today && !all.length && phase !== "syncing" && (
        <Card className="space-y-2">
          <h2 className="text-lg font-bold">Aucune séance pour cette journée</h2>
          <p className="text-muted">Choisis un autre jour de la semaine, ou ouvre le planning.</p>
          {isAdmin && (
            <Link className="inline-flex py-2 font-semibold text-brand" to="/groupes">
              Gérer les groupes et les créneaux
            </Link>
          )}
        </Card>
      )}
      {sections.map(
        ([title, list]) =>
          !!list.length && (
            <section key={title} aria-label={title} className="space-y-3">
              <h2 className="text-lg font-bold">
                {title} · {list.length}
              </h2>
              <ul className="list">
                {list.map((s) => (
                  <SessionRow key={s.id} s={s} onMenu={onMenu(s)}>
                    {button(s)}
                  </SessionRow>
                ))}
              </ul>
            </section>
          ),
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        title={date === current && !office ? "Aujourd’hui" : Day}
        subtitle={date === current && !office ? Day : undefined}
      >
        {!shut && teams.length > 0 && (
          <Button
            className="max-sm:size-11 max-sm:min-h-0 max-sm:rounded-full max-sm:p-0"
            aria-label="Séance ponctuelle"
            onClick={() => setCreating(true)}
          >
            <Icon name="plus" />
            <span className="max-sm:sr-only">Séance</span>
          </Button>
        )}
      </PageHeader>
      <div className="space-y-5">
        {treasurer && <BudgetPanel />}
        {(!treasurer || teams.length > 0) && (
          <>
            {!quiet && (
              <Week
                date={date}
                current={current}
                onChange={(d) => setSelected(d === current ? "" : d)}
              />
            )}
            {periods
              ?.filter((p) => p.startDate <= date && p.endDate >= date)
              .map((p) => (
                <Card key={p.id} className="border-warn">
                  <strong>Fermeture · {p.location || "Tous les sites"}</strong>
                  <p>
                    {p.startTime} – {p.endTime} · {p.reason}
                  </p>
                </Card>
              ))}
            {quiet ? (
              <NoGroupPanel />
            ) : office && beside ? (
              <div className="grid grid-cols-[minmax(0,1fr)_23rem] items-start gap-6">
                <div className="space-y-5">
                  {now}
                  {sessions}
                </div>
                <OfficePanel />
              </div>
            ) : (
              <div className={cn("grid grid-cols-1 gap-5", !office && "max-w-3xl")}>
                {now}
                {office && <OfficePanel />}
                {sessions}
              </div>
            )}
          </>
        )}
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
      {menu.view}
      <AssignSheet
        target={all.find((s) => s.id === assigning) ?? null}
        onClose={() => setAssigning(undefined)}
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
