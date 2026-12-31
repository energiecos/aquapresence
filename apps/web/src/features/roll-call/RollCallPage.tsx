import {
  plain,
  registeredOn,
  availableActions,
  canAssign,
  checkAction,
  formatDateFr,
  type AttendanceStatus,
  type CreateSwimmerInput,
  type Swimmer,
} from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { CoachChip } from "../../components/ui/CoachChip";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import {
  assignmentInput,
  claimSession,
  createSwimmer,
  setAllPresent,
  takeOverSession,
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
import { usePdf } from "../exports/usePdf";
import { SessionMessages } from "../communications/CommunicationsPage";
import { ConflictPanel } from "../sync/ConflictPanel";
import { SyncIndicator } from "../sync/SyncIndicator";
import { SessionTrainingSheet } from "../trainings/SessionTrainingSheet";
import { TrainingFiles } from "../trainings/TrainingFiles";
import { TrialSheet } from "../trials/TrialSheet";
import { usePoolMode } from "./poolMode";
import { StatusSheet } from "./StatusSheet";
import { SwimmerRow } from "./SwimmerRow";

const isHere = (s?: AttendanceStatus) => s === "present" || s === "retard";
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Action impossible.");

const toggled = "grow text-sm aria-pressed:border-brand aria-pressed:bg-soft";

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
  const [query, setQuery] = useState("");
  // Who was left when the filter was pressed: a row stays after its tap, or « absent » (two taps)
  // would land on the next swimmer.
  const [left, setLeft] = useState<Set<string> | null>(null);
  const [history, setHistory] = useState<MarksBefore[]>([]); // entries of this visit, last one first
  const pool = usePoolMode();
  const pdf = usePdf();
  const [details, setDetails] = useState<Swimmer | null>(null);
  const [adding, setAdding] = useState(false);
  const [trying, setTrying] = useState<Swimmer | null>(null);
  const [planning, setPlanning] = useState(false);
  const [target, setTarget] = useState<AssignTarget | null>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  // The rules live in assignment.ts: this screen only reads their verdict.
  const input = assignmentInput(user, session, view.seasonStatus);
  input.session.markedCount = marks.size;
  const write = checkAction("writeAttendance", input);
  const actions = availableActions(input);
  const readOnly = !write.ok;
  const unmarked = swimmers.filter((s) => !marks.has(s.id));
  const here = swimmers.filter((s) => isHere(marks.get(s.id)?.status)).length;
  const shown = swimmers.filter(
    (s) =>
      (!left || left.has(s.id)) &&
      plain(`${s.lastName} ${s.firstName} ${s.firstName} ${s.lastName}`).includes(
        plain(query.trim()),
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
  const save = (ids: string[], job: () => Promise<unknown>) => {
    const before = ids.map((swimmerId) => ({ swimmerId, mark: marks.get(swimmerId) }));
    return run(async () => {
      await job();
      setHistory((h) => [before, ...h]);
    });
  };
  const mark = (
    entries: { swimmerId: string; status: AttendanceStatus; comment?: string | null }[],
  ) =>
    save(
      entries.map((e) => e.swimmerId),
      () => upsertAttendance(user, session.id, entries),
    );
  const everyone = () =>
    void save(
      swimmers.map((s) => s.id),
      () => setAllPresent(user, session.id),
    );
  const undo = () =>
    void run(async () => {
      const [last, ...rest] = history;
      if (!last) return;
      await undoMarks(user, session.id, last);
      setHistory(rest);
    });
  const toggle = (s: Swimmer) => {
    if ("vibrate" in navigator) navigator.vibrate(10);
    void mark([
      { swimmerId: s.id, status: marks.get(s.id)?.status === "present" ? "absent" : "present" },
    ]);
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
        unmarked.map((s) => ({ swimmerId: s.id, status: "absent" as const })),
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
    <ul className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
      {list.map((s) => (
        <SwimmerRow
          key={s.id}
          swimmer={s}
          mark={marks.get(s.id)}
          absences={view.absences.get(s.id)}
          readOnly={readOnly}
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

  // Below the list in the pool display: there, the names come first.
  const messages = <SessionMessages session={{ ...session, groupName: view.groupName }} />;
  const office = canAssign(input).ok && (
    <>
      <Button
        variant="secondary"
        className="w-full"
        onClick={() =>
          setTarget({ ...session, groupName: view.groupName, coachName: view.coachName })
        }
      >
        Gérer le responsable et le verrouillage
      </Button>
      <AssignSheet target={target} onClose={() => setTarget(null)} />
    </>
  );

  return (
    <>
      <header className="sticky top-0 z-10 -mx-4 -mt-[env(safe-area-inset-top)] mb-3 space-y-2 border-b border-line/60 bg-bg px-4 pt-safe pb-2">
        <div className="flex items-center gap-2">
          <Link
            to="/"
            aria-label="Retour à Aujourd'hui"
            className="inline-flex min-h-12 min-w-12 items-center justify-center text-2xl"
          >
            ←
          </Link>
          <div className="min-w-0 flex-1">
            <h1
              className="truncate border-l-4 pl-2 text-xl font-bold"
              style={{ borderColor: view.groupColor }}
            >
              {view.groupName}
            </h1>
            <p className="text-sm text-muted">
              {formatDateFr(`${session.date}T12:00:00Z`)} · {session.startTime}–{session.endTime}
            </p>
          </div>
          <p className="text-xl font-bold" aria-label={`${here} présents sur ${swimmers.length}`}>
            {here}/{swimmers.length}
          </p>
        </div>
        <div className="flex items-center justify-between gap-2">
          <CoachChip name={view.coachName} locked={session.coachLocked} />
          <SyncIndicator className="ml-auto" />
          {!readOnly && (
            <Button
              variant="secondary"
              className="min-h-11 shrink-0 px-3 text-sm"
              aria-label="Annuler la dernière saisie"
              disabled={!history.length}
              onClick={undo}
            >
              Annuler
            </Button>
          )}
        </div>
        {(session.location || view.lanes || session.notes) && (
          <p className="text-sm">
            {view.lanes && <strong>{view.lanes}</strong>}
            {view.lanes && (session.location || session.notes) && " · "}
            {[session.location, session.notes].filter(Boolean).join(" · ")}
          </p>
        )}
      </header>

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
        {!pool.on && office}
        <ConflictPanel sessionId={session.id} />
        {banner}
        {!pool.on && messages}
        {(session.training || !!documents.length) && (
          <details className="rounded-2xl border border-line/65 bg-surface px-4 py-3">
            <summary className="min-h-8 cursor-pointer font-semibold">Entraînement</summary>
            {session.training && (
              <p className="mt-2 whitespace-pre-wrap wrap-anywhere">{session.training}</p>
            )}
            <TrainingFiles files={documents} />
          </details>
        )}
        {error && (
          <p role="alert" className="font-medium text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            aria-label="Rechercher un nageur"
            placeholder="Rechercher un nageur"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-12 min-w-32 flex-1 rounded-xl border border-line bg-surface px-4 text-base text-fg"
          />
          {!readOnly && <Button onClick={allPresent}>Tous présents</Button>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            className={toggled}
            aria-pressed={!!left}
            disabled={!left && !unmarked.length}
            onClick={() => setLeft(left ? null : new Set(unmarked.map((s) => s.id)))}
          >
            Reste à pointer ({unmarked.length})
          </Button>
          <Button
            variant="secondary"
            className={toggled}
            aria-pressed={pool.on}
            onClick={pool.toggle}
          >
            Affichage bassin
          </Button>
        </div>
        {rows(shown.filter((s) => !s.trial))}
        {!shown.length && <p className="text-muted">Aucun nageur.</p>}
        {shown.some((s) => s.trial) && (
          <section aria-label="À l’essai" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">À l’essai</h2>
              <Link
                to="/essais"
                className="inline-flex min-h-11 items-center font-semibold text-brand"
              >
                Validations ›
              </Link>
            </div>
            {rows(shown.filter((s) => s.trial))}
          </section>
        )}
        {!readOnly && (
          <Button variant="secondary" className="w-full" onClick={() => setAdding(true)}>
            Ajouter un nageur à l’essai
          </Button>
        )}
        {!readOnly &&
          (session.status === "done" ? (
            <Badge tone="ok">Appel terminé</Badge>
          ) : (
            <Button
              className="w-full"
              disabled={!swimmers.length && !marks.size}
              onClick={() => (unmarked.length ? setAsk("finish") : void finish())}
            >
              Terminer l'appel
            </Button>
          ))}
        {!readOnly && (
          <Button variant="secondary" className="w-full" onClick={() => setPlanning(true)}>
            {session.training || documents.length
              ? "Modifier l’entraînement"
              : "Préparer l’entraînement"}
          </Button>
        )}
        <Button
          variant="secondary"
          className="w-full"
          loading={pdf.busy}
          onClick={() => pdf.get(`/api/sessions/${session.id}/sheet.pdf`)}
        >
          Feuille d’appel à imprimer
        </Button>
        {pdf.view}
        {pool.on && messages}
        {pool.on && office}
      </div>

      {details && (
        <StatusSheet
          swimmer={details}
          mark={marks.get(details.id)}
          readOnly={readOnly}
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
      <ConfirmDialog
        open={ask === "all"}
        title="Tout mettre à présent ?"
        message="Les absences, excuses et retards déjà saisis seront remplacés."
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
        message={`${unmarked.length} nageur${unmarked.length > 1 ? "s" : ""} sans marque ser${unmarked.length > 1 ? "ont notés absents" : "a noté absent"}.`}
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
        <p>Cette séance n'est pas sur cet appareil.</p>
        <Link to="/" className="font-semibold text-brand underline">
          Retour à Aujourd'hui
        </Link>
      </Card>
    );
  }
  return <RollCall key={sessionId} view={view} />;
}
