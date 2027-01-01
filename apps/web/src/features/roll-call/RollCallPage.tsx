import {
  plain,
  registeredOn,
  availableActions,
  canAssign,
  checkAction,
  formatDateFr,
  isAway,
  toParisDate,
  type AttendanceStatus,
  type CreateSwimmerInput,
  type Swimmer,
} from "@aquapresence/shared";
import { useState, type CSSProperties, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { CoachChip } from "../../components/ui/CoachChip";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useContextMenu } from "../../components/ui/ContextMenu";
import { Icon } from "../../components/ui/Icon";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import {
  assignmentInput,
  claimSession,
  createSwimmer,
  setAllPresent,
  takeOverSession,
  toggleMark,
  undoMarks,
  updateSession,
  upsertAttendance,
  useCallView,
  useMembers,
  useTodaySessions,
  type CallView,
  type MarksBefore,
} from "../../db/repository";
import { AssignSheet, type AssignTarget } from "../admin/AssignSheet";
import { CheckRow } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";
import { AwaySheet } from "../groups/AwaySheet";
import { usePdf } from "../exports/usePdf";
import { useSessionMessages } from "../communications/CommunicationsPage";
import { ConflictPanel } from "../sync/ConflictPanel";
import { barButton, PageHeader } from "../layout/PageHeader";
import { SessionTrainingSheet } from "../trainings/SessionTrainingSheet";
import { TrainingFiles } from "../trainings/TrainingFiles";
import { TrialSheet } from "../trials/TrialSheet";
import { usePoolMode } from "./poolMode";
import { StatusSheet } from "./StatusSheet";
import { SwimmerRow } from "./SwimmerRow";

const isHere = (s?: AttendanceStatus) => s === "present" || s === "retard";
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Action impossible.");

type Ask = null | "all" | "finish" | "takeover";

type Newcomer = Pick<CreateSwimmerInput, "firstName" | "lastName" | "sourceId" | "trial">;

/** Someone new, or a swimmer of another group who tries this one. */
function AddSwimmerSheet({
  session,
  office,
  onAdd,
  onClose,
}: {
  session: CallView["session"];
  office: boolean; // may also register straight away
  onAdd(swimmer: Newcomer): void;
  onClose(): void;
}) {
  const [chosen, choose] = useState("");
  const [trial, setTrial] = useState(true);
  const others = (useMembers() ?? []).filter(
    (s) => s.groupId !== session.groupId && !s.trial && registeredOn(s, session.date),
  );
  const known = others.find((s) => s.id === chosen);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    onAdd(
      known
        ? { firstName: known.firstName, lastName: known.lastName, sourceId: known.id }
        : {
            firstName: String(f.get("firstName")),
            lastName: String(f.get("lastName")),
            ...(office && { trial }),
          },
    );
  };
  return (
    <Sheet open onClose={onClose} title="Ajouter un nageur à l’essai">
      <form onSubmit={submit} className="space-y-4">
        {!!others.length && (
          <Select label="Nageur" value={chosen} onChange={(e) => choose(e.target.value)}>
            <option value="">Nouveau au club</option>
            {[...new Set(others.map((s) => s.groupName))].map((group) => (
              <optgroup key={group} label={group}>
                {others
                  .filter((s) => s.groupName === group)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.lastName} {s.firstName}
                    </option>
                  ))}
              </optgroup>
            ))}
          </Select>
        )}
        {!known && (
          <>
            <Input label="Prénom" name="firstName" required maxLength={100} autoFocus />
            <Input label="Nom" name="lastName" required maxLength={100} />
          </>
        )}
        {office && !known && (
          <CheckRow label="À l’essai, à valider" checked={trial} onChange={setTrial} />
        )}
        <p className="text-sm text-muted">
          {office && !known && !trial
            ? "Il est inscrit tout de suite dans ce groupe."
            : "Il figure dans cet appel tout de suite. Le référent du groupe et le président valident ensuite son inscription."}
        </p>
        <div className="grid gap-3">
          <Button type="submit">Ajouter</Button>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function RollCall({ view }: { view: CallView }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { session, swimmers, marks } = view;
  const documents = session.trainingFiles ?? [];
  const simultaneous =
    useTodaySessions(session.date)?.mine.filter(
      (s) => s.startTime < session.endTime && s.endTime > session.startTime,
    ) ?? [];
  const [query, setQuery] = useState<string | null>(null); // null = closed
  // Who was left when « À pointer » was pressed: a row stays after its tap, or « absent » (two taps)
  // would land on the next swimmer. « here » only reads: counting heads must not change a mark.
  const [only, setOnly] = useState<Set<string> | "here" | null>(null);
  const [history, setHistory] = useState<MarksBefore[]>([]); // entries of this visit, last one first
  const pool = usePoolMode();
  const pdf = usePdf();
  const [details, setDetails] = useState<Swimmer | null>(null);
  const [adding, setAdding] = useState(false);
  const [trying, setTrying] = useState<Swimmer | null>(null);
  const [away, setAway] = useState<Swimmer | null>(null);
  const [planning, setPlanning] = useState(false);
  const [target, setTarget] = useState<AssignTarget | null>(null);
  const [reading, setReading] = useState(false);
  const menu = useContextMenu();
  const messages = useSessionMessages({ ...session, groupName: view.groupName });
  const [ask, setAsk] = useState<Ask>(null);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  // The rules live in assignment.ts: this screen only reads their verdict.
  const input = assignmentInput(user, session, view.group, view.seasonStatus);
  input.session.markedCount = marks.size;
  const write = checkAction("writeAttendance", input);
  const actions = availableActions(input);
  const readOnly = !write.ok;
  const announced = (s: Swimmer) => !marks.has(s.id) && isAway(s, session.date);
  const excused = swimmers.filter(announced);
  const unmarked = swimmers.filter((s) => !marks.has(s.id) && !announced(s));
  const marked = swimmers.length - unmarked.length;
  const here = swimmers.filter((s) => isHere(marks.get(s.id)?.status)).length;
  const shown = swimmers.filter(
    (s) =>
      (only === "here" ? isHere(marks.get(s.id)?.status) : !only || only.has(s.id)) &&
      plain(`${s.lastName} ${s.firstName} ${s.firstName} ${s.lastName}`).includes(
        plain((query ?? "").trim()),
      ),
  );

  const run = async (job: () => Promise<unknown>) => {
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  /** Saves, then remembers how these swimmers were marked before. */
  const save = (job: () => Promise<MarksBefore>) =>
    run(async () => {
      const before = await job();
      setHistory((h) => [before, ...h]);
    });
  const mark = (
    entries: { swimmerId: string; status: AttendanceStatus; comment?: string | null }[],
  ) => save(() => upsertAttendance(user, session.id, entries));
  const everyone = () => void save(() => setAllPresent(user, session.id));
  const undo = () =>
    void run(async () => {
      const [last, ...rest] = history;
      if (!last) return;
      await undoMarks(user, session.id, last);
      setHistory(rest);
    });
  const toggle = (s: Swimmer) => {
    if ("vibrate" in navigator) navigator.vibrate(10);
    void save(() => toggleMark(user, session.id, s.id));
  };
  const allPresent = () =>
    marks.size && [...marks.values()].some((m) => m.status !== "present")
      ? setAsk("all") // would overwrite absences already entered
      : everyone();
  const finish = () =>
    run(async () => {
      await upsertAttendance(
        user,
        session.id,
        swimmers
          .filter((s) => !marks.has(s.id))
          .map((s) => ({ swimmerId: s.id, status: announced(s) ? "excuse" : "absent" })),
      );
      await updateSession(user, session.id, { status: "done" });
      await navigate("/");
    });
  const add = (swimmer: Newcomer) => {
    setAdding(false);
    void run(async () => {
      const id = await createSwimmer(user, { groupId: session.groupId, ...swimmer });
      if (!readOnly)
        await upsertAttendance(user, session.id, [{ swimmerId: id, status: "present" }]);
    });
  };

  const rows = (list: Swimmer[]) => (
    <ul
      className="list md:grid md:grid-flow-col md:grid-cols-2 md:grid-rows-[repeat(var(--rows),auto)]"
      style={{ "--rows": Math.ceil(list.length / 2) } as CSSProperties}
    >
      {list.map((s) => (
        <SwimmerRow
          key={s.id}
          swimmer={s}
          mark={marks.get(s.id)}
          absences={view.absences.get(s.id)}
          away={announced(s) ? s.away?.to : undefined}
          readOnly={readOnly || only === "here"}
          onToggle={() => toggle(s)}
          onDetails={() => setDetails(s)}
        />
      ))}
    </ul>
  );

  const banner = !write.ok && (
    <Card role="status" className="mb-4 space-y-3 border-warn">
      <p className="font-semibold">
        {write.code === "SESSION_LOCKED"
          ? "Délai de correction de sept jours dépassé. Contacte un administrateur."
          : write.code === "NOT_SESSION_COACH"
            ? `Séance encadrée par ${view.coachName ?? "un collègue"} : lecture seule.`
            : write.code === "SESSION_UNASSIGNED"
              ? "Cette séance n'a pas de responsable : lecture seule."
              : write.code === "SEASON_CLOSED"
                ? "Saison clôturée : lecture seule."
                : write.code === "SESSION_CANCELLED"
                  ? "Séance annulée ou lieu fermé : l’appel est bloqué."
                  : write.code === "FORBIDDEN"
                    ? "Hors de ton équipe : lecture seule."
                    : "Lecture seule."}
      </p>
      {actions.includes("claim") && (
        <Button onClick={() => void run(() => claimSession(user, session.id))}>
          Prendre la séance
        </Button>
      )}
      {actions.includes("takeover") && (
        <Button variant="secondary" onClick={() => setAsk("takeover")}>
          Reprendre
        </Button>
      )}
    </Card>
  );

  // One line under the filter: what to know before starting. Everything else opens with it.
  const notes = [
    messages.count > 0 && `${messages.count} consigne${messages.count > 1 ? "s" : ""}`,
    session.notes,
    session.training
      ? "Entraînement : " + session.training.split("\n")[0]
      : !!documents.length && "Entraînement joint",
  ].filter((x) => !!x);
  const place = [view.coachName ?? "Sans responsable", session.location]
    .filter(Boolean)
    .join(" · ");
  const assignable = canAssign(input).ok;
  const actionsMenu = [
    !readOnly && {
      label:
        session.training || documents.length
          ? "Modifier l’entraînement"
          : "Préparer l’entraînement",
      icon: "edit" as const,
      onSelect: () => setPlanning(true),
    },
    messages.team && {
      label: "Transmettre au groupe",
      icon: "messages" as const,
      onSelect: () => messages.write("groupes"),
    },
    {
      label: "Message privé au bureau",
      icon: "account" as const,
      onSelect: () => messages.write("prive"),
    },
    {
      label: "Signaler un problème",
      icon: "season" as const,
      onSelect: () => messages.write("signalements"),
    },
    {
      label: "Feuille d’appel à imprimer",
      icon: "print" as const,
      onSelect: () => pdf.get(`/api/sessions/${session.id}/sheet.pdf`),
    },
    !readOnly && {
      label: "Ajouter un nageur à l’essai",
      icon: "plus" as const,
      onSelect: () => setAdding(true),
    },
    assignable && {
      label: "Responsable et verrouillage",
      icon: "lock" as const,
      onSelect: () =>
        setTarget({ ...session, groupName: view.groupName, coachName: view.coachName }),
    },
  ];

  return (
    <>
      <PageHeader
        title={view.groupName}
        color={view.groupColor}
        search={false}
        back={{ to: "/", label: "Retour à Aujourd'hui" }}
        subtitle={[
          session.date !== toParisDate(new Date().toISOString()) &&
            formatDateFr(`${session.date}T12:00:00Z`),
          `${session.startTime} à ${session.endTime}`,
          view.lanes,
        ]
          .filter(Boolean)
          .join(" · ")}
        below={
          <div
            role="progressbar"
            aria-label="Nageurs pointés"
            aria-valuemin={0}
            aria-valuemax={swimmers.length}
            aria-valuenow={marked}
            className="h-1 bg-line/50"
          >
            <div
              className="h-full bg-ok"
              style={{ width: `${swimmers.length ? (marked / swimmers.length) * 100 : 0}%` }}
            />
          </div>
        }
      >
        <button
          type="button"
          className={barButton + " aria-pressed:bg-soft aria-pressed:text-brand"}
          aria-label="Affichage bassin"
          title="Affichage bassin : grands caractères, fort contraste"
          aria-pressed={pool.on}
          onClick={pool.toggle}
        >
          <Icon name="sun" />
        </button>
        <button
          type="button"
          className={barButton}
          aria-label="Autres actions de l’appel"
          aria-haspopup="menu"
          onClick={(e) => menu.open(e, view.groupName, actionsMenu)}
        >
          <Icon name="more" />
        </button>
      </PageHeader>

      <div className="space-y-4">
        {simultaneous.some((s) => s.id === session.id) && simultaneous.length > 1 && (
          <nav aria-label="Appels simultanés" className="flex flex-wrap gap-2">
            {simultaneous.map((s) => (
              <Link
                aria-current={s.id === session.id ? "page" : undefined}
                key={s.id}
                to={"/appel/" + s.id}
                className={
                  "inline-flex min-h-12 items-center rounded-xl px-3 font-semibold " +
                  (s.id === session.id ? "bg-brand text-on-brand" : "border border-line bg-surface")
                }
              >
                {s.groupName} · {s.markedCount}/{s.swimmerCount}
              </Link>
            ))}
          </nav>
        )}
        <ConflictPanel sessionId={session.id} />
        {banner}
        {messages.sent}
        {error && (
          <p role="alert" className="font-medium text-danger">
            {error}
          </p>
        )}
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Nageurs affichés" className="segments tally">
            <button type="button" aria-pressed={!only} onClick={() => setOnly(null)}>
              Tous <span>{swimmers.length}</span>
            </button>
            <button
              type="button"
              aria-pressed={only instanceof Set}
              disabled={!(only instanceof Set) && !unmarked.length}
              onClick={() => setOnly(new Set(unmarked.map((s) => s.id)))}
            >
              À pointer <span>{unmarked.length}</span>
            </button>
            <button type="button" aria-pressed={only === "here"} onClick={() => setOnly("here")}>
              Présents <span>{here}</span>
            </button>
          </div>
          <button
            type="button"
            aria-label="Rechercher un nageur"
            aria-expanded={query !== null}
            className="ml-auto grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-surface aria-expanded:text-brand"
            onClick={() => setQuery(query === null ? "" : null)}
          >
            <Icon name={query === null ? "search" : "close"} />
          </button>
        </div>
        {query !== null && (
          <input
            type="search"
            autoFocus
            aria-label="Nom du nageur"
            placeholder="Nom ou prénom"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-12 w-full rounded-xl border border-line bg-surface px-4 text-base text-fg"
          />
        )}
        <button
          type="button"
          aria-haspopup="dialog"
          className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-brand"
          onClick={() => setReading(true)}
        >
          <Icon name={notes.length ? "edit" : "account"} className="size-4 shrink-0" />
          <span className="truncate">{notes.length ? notes.join(" · ") : place}</span>
          <Icon name="arrow" className="ml-auto size-4 shrink-0" />
        </button>
        {only === "here" && (
          <p className="text-sm text-muted">
            Liste à lire pour recompter. Une touche ne change rien.
          </p>
        )}
        {rows(shown.filter((s) => !s.trial))}
        {!shown.length && <p className="text-muted">Aucun nageur.</p>}
        {shown.some((s) => s.trial) && (
          <section aria-label="À l’essai" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">
                À l’essai · {shown.filter((s) => s.trial).length}
              </h2>
              <div className="flex items-center gap-2">
                <Link
                  to="/essais"
                  className="inline-flex min-h-11 items-center font-semibold text-brand"
                >
                  Validations ›
                </Link>
                {!readOnly && (
                  <Button variant="ghost" className="px-2" onClick={() => setAdding(true)}>
                    <Icon name="plus" className="size-4" /> Ajouter
                  </Button>
                )}
              </div>
            </div>
            {rows(shown.filter((s) => s.trial))}
          </section>
        )}
        {pdf.busy && <p role="status">Préparation de la feuille d’appel…</p>}
        {pdf.view}
      </div>
      {!readOnly && (
        <>
          <div className="h-16 max-lg:hidden" />
          <div role="toolbar" aria-label="Appel" className="action-bar pb-safe px-safe">
            <div className="app-width flex items-center gap-2 py-2.5">
              <Button
                variant="secondary"
                className="shrink-0 px-3.5"
                aria-label="Annuler la dernière saisie"
                title="Annuler la dernière saisie"
                disabled={!history.length}
                onClick={undo}
              >
                <Icon name="undo" />
              </Button>
              <Button
                variant="secondary"
                className="px-3 wrap-normal max-sm:text-sm max-[22rem]:px-2"
                onClick={allPresent}
              >
                Tous présents
              </Button>
              {session.status === "done" ? (
                <p className="flex-1 text-center font-semibold text-ok">Appel terminé</p>
              ) : (
                <Button
                  className="flex-1 px-2 wrap-normal max-sm:text-sm"
                  aria-label={`Terminer l’appel, ${marked} pointés sur ${swimmers.length}`}
                  disabled={!swimmers.length && !marks.size}
                  onClick={() => (unmarked.length ? setAsk("finish") : void finish())}
                >
                  <span>
                    Terminer{" "}
                    <span className="whitespace-nowrap">
                      {marked} sur {swimmers.length}
                    </span>
                  </span>
                </Button>
              )}
            </div>
          </div>
        </>
      )}

      {menu.view}
      {messages.view}
      <AssignSheet target={target} onClose={() => setTarget(null)} />
      <Sheet open={reading} title={view.groupName} onClose={() => setReading(false)}>
        <div className="space-y-4">
          <p className="flex flex-wrap items-center gap-x-2">
            <CoachChip name={view.coachName} locked={session.coachLocked} />
            {[session.location, view.lanes].filter(Boolean).join(" · ")}
          </p>
          {session.notes && <p className="whitespace-pre-wrap wrap-anywhere">{session.notes}</p>}
          {(session.training || !!documents.length) && (
            <section className="space-y-2">
              <h3 className="font-bold">Entraînement</h3>
              {session.training && (
                <p className="whitespace-pre-wrap wrap-anywhere">{session.training}</p>
              )}
              <TrainingFiles files={documents} />
            </section>
          )}
          {messages.list}
        </div>
      </Sheet>
      {details && (
        <StatusSheet
          swimmer={details}
          mark={marks.get(details.id)}
          readOnly={readOnly || only === "here"}
          onAway={() => {
            setAway(details);
            setDetails(null);
          }}
          onTry={
            details.trial
              ? undefined
              : () => {
                  setTrying(details);
                  setDetails(null);
                }
          }
          onClose={() => setDetails(null)}
          onSave={(status, comment) => {
            void mark([{ swimmerId: details.id, status, comment }]);
            setDetails(null);
          }}
        />
      )}
      {planning && (
        <SessionTrainingSheet
          value={session.training ?? ""}
          attached={documents}
          onClose={() => setPlanning(false)}
          onSave={(training, trainingFiles) => {
            setPlanning(false);
            void run(() => updateSession(user, session.id, { training, trainingFiles }));
          }}
        />
      )}
      {adding && (
        <AddSwimmerSheet
          session={session}
          office={user.role === "admin"}
          onAdd={add}
          onClose={() => setAdding(false)}
        />
      )}
      {trying && <TrialSheet swimmer={trying} onClose={() => setTrying(null)} />}
      {away && <AwaySheet swimmer={away} day={session.date} onClose={() => setAway(null)} />}
      <ConfirmDialog
        open={ask === "all"}
        title="Tout mettre à présent ?"
        message="Les absences, excuses et retards déjà saisis seront remplacés, sauf les absences annoncées."
        confirmLabel="Tous présents"
        onConfirm={() => {
          setAsk(null);
          everyone();
        }}
        onCancel={() => setAsk(null)}
      />
      <ConfirmDialog
        open={ask === "finish"}
        title="Terminer l'appel ?"
        message={`${unmarked.length} nageur${unmarked.length > 1 ? "s" : ""} sans marque ser${unmarked.length > 1 ? "ont notés absents" : "a noté absent"}.${excused.length ? ` Absences annoncées : ${excused.length}, notées excusées.` : ""}`}
        confirmLabel="Terminer"
        onConfirm={() => {
          setAsk(null);
          void finish();
        }}
        onCancel={() => setAsk(null)}
      />
      <ConfirmDialog
        open={ask === "takeover"}
        title="Reprendre la séance ?"
        message={`Tu vas remplacer ${view.coachName ?? "le responsable"} sur cette séance.`}
        confirmLabel="Reprendre"
        onConfirm={() => {
          setAsk(null);
          void run(() => takeOverSession(user, session.id));
        }}
        onCancel={() => setAsk(null)}
      />
    </>
  );
}

export function RollCallPage() {
  const { sessionId = "" } = useParams();
  const view = useCallView(sessionId);
  if (view === undefined) return null; // local read: no spinner, it resolves in a few ms
  if (view === null) {
    return (
      <Card className="space-y-3">
        <PageHeader title="Appel" back={{ to: "/", label: "Retour à Aujourd'hui" }} />
        <p>Cette séance n'est pas sur cet appareil.</p>
        <Link to="/" className="font-semibold text-brand underline">
          Retour à Aujourd'hui
        </Link>
      </Card>
    );
  }
  return <RollCall key={sessionId} view={view} />;
}
