import {
  addDays,
  appliesToTeam,
  callLabel,
  canAccess,
  dateSchema,
  laneText,
  sharedLanes,
  planningResponseSchema,
  toParisDate,
  weekRange,
  type PlanningSession,
} from "@aquapresence/shared";
import { useState, type MouseEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { CoachChip } from "../../components/ui/CoachChip";
import { useContextMenu } from "../../components/ui/ContextMenu";
import { Icon } from "../../components/ui/Icon";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { canWriteTeam, useActiveGroups } from "../../db/repository";
import { cn } from "../../lib/cn";
import { useMedia } from "../../lib/useMedia";
import { AssignForm, AssignSheet, type AssignTarget } from "../admin/AssignSheet";
import { AssignSessionsSheet } from "../admin/AssignSessionsSheet";
import { EditSessionSheet } from "../admin/EditSessionSheet";
import { LaneDays } from "../admin/LaneMap";
import { LaneSheet, laneBlock } from "../admin/Lanes";
import { dayLabel, planningGrid } from "../admin/lib";
import { useAdminQuery } from "../admin/query";
import { RemoveSessionsSheet, useRestoreSessions } from "../admin/RemoveSessionsSheet";
import { Async } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";
import { usePdf } from "../exports/usePdf";
import { barButton, PageHeader } from "../layout/PageHeader";
import { useClub } from "../club/ClubProvider";
import { dayName, Week } from "../today/Week";
import { cancelledText } from "./message";
import { MessageSheet } from "./MessageSheet";

const ASSIGN = "Responsable et verrouillage";
const shortFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const short = (d: string) => shortFormat.format(new Date(d)).replace(/^1 /, "1er ");
/** « 28 déc. au 3 janv. » */
const weekLabel = (from: string, to: string) => `${short(from)} au ${short(to)}`;

/** Said only when it says something: a session to come is simply there. */
function State({ s }: { s: PlanningSession }) {
  const label = callLabel(s, s.attendanceCount);
  if (s.status === "cancelled" || label === "Planifiée") return null;
  return <span className="block text-xs text-muted">{label}</span>;
}

export function ClubPlanning({ views }: { views: ReactNode }) {
  const { user } = useAuth();
  const readOnly = user?.role !== "admin";
  const today = toParisDate(new Date().toISOString());
  const [params] = useSearchParams();
  const asked = dateSchema.safeParse(params.get("semaine")).data ?? today;
  const [day, setDay] = useState(asked); // the one shown on a small screen; its week everywhere
  const monday = weekRange(day).from;
  const grid = useMedia("(width >= 80rem)"); // room for the whole week, and a session beside it
  const [dating, setDating] = useState(false);
  const [openId, setOpenId] = useState<string>(); // session detailed beside the grid
  const [changing, setChanging] = useState(false); // its coach
  const [onlyFree, setOnlyFree] = useState(false);
  const [onlyLocked, setOnlyLocked] = useState(false);
  const [target, setTarget] = useState<AssignTarget | null>(null);
  const teams = useActiveGroups();
  const canRemove = canAccess(user, "sessions");
  /** Reading the whole club does not allow to remove the sessions of the others. */
  const removable = (s: PlanningSession) =>
    canRemove &&
    !!user &&
    appliesToTeam(user, s.groupId) &&
    canWriteTeam(user, teams.find((g) => g.id === s.groupId) ?? { coachIds: [] });
  const navigate = useNavigate();
  const menu = useContextMenu();
  const restore = useRestoreSessions();
  const pdf = usePdf();
  const [picked, pick] = useState<string[] | null>(null); // null = not selecting
  const [removing, setRemoving] = useState<string[]>([]);
  const [assigning, setAssigning] = useState<string[]>([]);
  const [editing, setEditing] = useState<string>();
  const [laning, setLaning] = useState<string>();
  const [telling, setTelling] = useState<PlanningSession>();
  const { club } = useClub();
  const [note, setNote] = useState<string>(); // result of the last change
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const q = useAdminQuery(
    ["planning", monday],
    `/planning?from=${days[0]}&to=${days[6]}`,
    planningResponseSchema,
  );
  const show = (date: string) => {
    setNote(undefined);
    setDay(date);
    setOpenId(undefined);
    if (weekRange(date).from !== monday) pick(null);
  };
  const removed = q.data?.removed ?? [];
  // Only what is on screen can be removed: a filter also narrows the selection.
  const shown = planningGrid(
    (q.data?.sessions ?? []).filter((s) => !onlyLocked || s.coachLocked),
    days,
    onlyFree,
  );
  const visible = shown.flatMap((r) => r.days.flat());
  const closed = (q.data?.sessions ?? []).filter((s) => s.facilityClosed).length;
  const chosen = visible.filter((s) => picked?.includes(s.id));
  const live = (q.data?.sessions ?? []).filter((s) => !s.facilityClosed);
  const free = live.filter((s) => !s.coachId && s.status !== "cancelled").length;
  const opened = visible.find((s) => s.id === openId);

  // Every session of the week, whatever the filters: a hidden one still takes its lanes.
  const blocks = (q.data?.sessions ?? [])
    .filter((s) => s.status !== "cancelled" && !s.facilityClosed)
    .map(laneBlock);
  const lanes = (s: PlanningSession) => {
    const words = s.status === "cancelled" ? "" : laneText(s.laneUse, s);
    if (!words) return null;
    const shared = sharedLanes(blocks, laneBlock(s)).length > 0;
    return (
      <span className={cn("block text-xs font-semibold", shared ? "text-warn" : "text-brand")}>
        {words}
        {shared && " · partagé"}
      </span>
    );
  };

  const picking = (label: string, list: PlanningSession[]) => ({
    label,
    icon: "check" as const,
    onSelect: () =>
      pick((now) => [...new Set([...(now ?? []), ...list.filter(removable).map((s) => s.id)])]),
  });
  const actions = (s: PlanningSession) =>
    [
      `${s.groupName} · ${dayLabel(s.date)} · ${s.startTime}`,
      [
        !readOnly &&
          s.status !== "cancelled" && {
            label: ASSIGN,
            icon: "lock" as const,
            onSelect: () => setTarget(s),
          },
        !readOnly &&
          s.status !== "cancelled" && {
            label: "Modifier l’horaire, le lieu ou la note",
            icon: "edit" as const,
            onSelect: () => setEditing(s.id),
          },
        !readOnly &&
          s.status !== "cancelled" &&
          !!s.laneUse && {
            label: "Lignes d’eau de cette séance",
            icon: "lanes" as const,
            onSelect: () => setLaning(s.id),
          },
        // The roll call is read from the device, which only holds this window (services/sync.ts).
        s.status !== "cancelled" &&
          s.date >= addDays(today, -30) &&
          s.date <= addDays(today, 7) && {
            label: "Ouvrir l’appel",
            icon: "check" as const,
            onSelect: () => void navigate(`/appel/${s.id}`),
          },
        !readOnly &&
          s.status !== "cancelled" && {
            label: "Feuille d’appel à imprimer",
            icon: "print" as const,
            onSelect: () => pdf.get(`/api/sessions/${s.id}/sheet.pdf`),
          },
        s.status === "cancelled" && {
          label: "Message à partager",
          icon: "messages" as const,
          onSelect: () => setTelling(s),
        },
        {
          label: "Fiche du groupe",
          icon: "groups" as const,
          onSelect: () => void navigate(`/groupes/${s.groupId}`),
        },
        removable(s) &&
          picking(
            "Sélectionner toute la journée",
            visible.filter((x) => x.date === s.date),
          ),
        removable(s) &&
          picking(
            "Sélectionner la semaine du groupe",
            visible.filter((x) => x.groupId === s.groupId),
          ),
        removable(s) && {
          label: "Supprimer la séance",
          icon: "trash" as const,
          danger: true,
          onSelect: () => setRemoving([s.id]),
        },
      ],
    ] as const;
  /** Everything a session button does, in the list and in the table. */
  const session = (s: PlanningSession) => ({
    type: "button" as const,
    disabled: !!picked && !removable(s),
    "aria-pressed": picked ? picked.includes(s.id) : undefined,
    "aria-current": s.id === openId || undefined,
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (picked)
        pick(picked.includes(s.id) ? picked.filter((id) => id !== s.id) : [...picked, s.id]);
      else if (grid) {
        setOpenId(s.id);
        setChanging(!s.coachId);
      } else menu.open(e, ...actions(s));
    },
    ...menu.on(...actions(s)),
  });

  const filters = (
    <>
      <button
        type="button"
        className="chip"
        aria-pressed={onlyFree}
        onClick={() => setOnlyFree(!onlyFree)}
      >
        Sans responsable
        {free > 0 && (
          <span className="rounded-full bg-warn px-1.5 text-xs font-bold text-bg">{free}</span>
        )}
      </button>
      <button
        type="button"
        className="chip"
        aria-pressed={onlyLocked}
        onClick={() => setOnlyLocked(!onlyLocked)}
      >
        Verrouillées
      </button>
    </>
  );
  const getPdf = () => pdf.get(`/api/admin/planning.pdf?week=${monday}`);
  const thisWeek = monday === weekRange(today).from;
  const arrow = (days: number, label: string) => (
    <button
      type="button"
      aria-label={label}
      className="grid size-11 place-items-center rounded-xl border border-line bg-surface"
      onClick={() => show(addDays(day, days))}
    >
      <Icon name={days < 0 ? "back" : "arrow"} className="size-4" />
    </button>
  );
  // A filter or a selection concerns the whole week: every day is listed.
  const listed = onlyFree || onlyLocked || picked ? days : [day];

  return (
    <>
      <PageHeader>
        {!grid && (
          <button
            type="button"
            className={barButton}
            aria-label="Autres actions du planning"
            aria-haspopup="menu"
            onClick={(e) =>
              menu.open(e, "Planning", [
                { label: "Aller à une date", icon: "calendar", onSelect: () => setDating(true) },
                canRemove && {
                  label: "Sélectionner plusieurs séances",
                  icon: "check",
                  onSelect: () => pick([]),
                },
                { label: "Semaine en PDF", icon: "print", onSelect: getPdf },
              ])
            }
          >
            <Icon name="more" />
          </button>
        )}
      </PageHeader>
      {grid ? (
        <div className="flex flex-wrap items-center gap-2">
          {arrow(-7, "Semaine précédente")}
          <button
            type="button"
            className="min-h-11 px-1 font-bold"
            title="Aller à une date"
            onClick={() => setDating(true)}
          >
            {weekLabel(days[0]!, days[6]!)}
          </button>
          {arrow(7, "Semaine suivante")}
          {!thisWeek && (
            <Button variant="ghost" onClick={() => show(today)}>
              Cette semaine
            </Button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {views}
            {filters}
            {canRemove && (
              <button
                type="button"
                className="chip"
                aria-pressed={!!picked}
                onClick={() => pick(picked ? null : [])}
              >
                Sélectionner
              </button>
            )}
            <button type="button" className="chip" disabled={pdf.busy} onClick={getPdf}>
              <Icon name="print" className="size-4" /> {pdf.busy ? "Préparation…" : "PDF"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {views}
            {!thisWeek && (
              <Button variant="ghost" onClick={() => show(today)}>
                Cette semaine
              </Button>
            )}
          </div>
          <Week current={today} week={day} date={day} onChange={show} />
          <div className="flex flex-wrap gap-2">{filters}</div>
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 flex-1 font-bold first-letter:uppercase">
              {listed.length > 1 ? weekLabel(days[0]!, days[6]!) : dayName(day)}
            </h2>
            {arrow(
              listed.length > 1 ? -7 : -1,
              listed.length > 1 ? "Semaine précédente" : "Jour précédent",
            )}
            {arrow(
              listed.length > 1 ? 7 : 1,
              listed.length > 1 ? "Semaine suivante" : "Jour suivant",
            )}
          </div>
          {pdf.busy && <p role="status">Préparation du PDF…</p>}
        </div>
      )}
      {pdf.view && <div className="mt-2">{pdf.view}</div>}
      {picked && (
        <Card
          role="group"
          aria-label="Séances sélectionnées"
          className="sticky top-18 z-10 mt-2 flex flex-wrap items-center gap-3 border-brand"
        >
          <p role="status" className="flex-1 basis-full font-semibold sm:basis-40">
            {chosen.length
              ? `${chosen.length} séance${chosen.length > 1 ? "s" : ""} sélectionnée${chosen.length > 1 ? "s" : ""}`
              : "Touche les séances à choisir"}
          </p>
          {!readOnly && (
            <Button
              disabled={!chosen.length || chosen.length > 200}
              onClick={() => setAssigning(chosen.map((s) => s.id))}
            >
              Affecter
            </Button>
          )}
          <Button
            variant="danger"
            disabled={!chosen.length || chosen.length > 200}
            onClick={() => setRemoving(chosen.map((s) => s.id))}
          >
            Supprimer
          </Button>
          <Button variant="secondary" onClick={() => pick(null)}>
            Terminer
          </Button>
        </Card>
      )}
      {restore.note && <div className="mt-3">{restore.note}</div>}
      {note && (
        <p role="status" className="mt-3 font-medium text-ok">
          {note}
        </p>
      )}
      {closed > 0 && (
        <p className="mt-3 text-sm text-muted">
          {closed > 1 ? `${closed} séances masquées` : "1 séance masquée"} : lieu fermé.{" "}
          {canAccess(user, "closures") && (
            <Link className="font-semibold text-brand" to="/admin/fermetures">
              Voir les fermetures ›
            </Link>
          )}
        </p>
      )}
      <div className="mt-3">
        <Async q={q}>
          {() => {
            const rows = shown;
            if (!rows.length) {
              return (
                <Card className="text-muted">
                  {onlyLocked
                    ? "Aucune séance verrouillée ne correspond aux filtres cette semaine."
                    : onlyFree
                      ? "Aucune séance sans responsable cette semaine."
                      : "Aucune séance cette semaine."}
                </Card>
              );
            }
            if (!grid)
              return (
                <div className="space-y-5">
                  {listed.map((d) => {
                    const list = rows
                      .flatMap((r) => r.days[days.indexOf(d)] ?? [])
                      .sort((a, b) => a.startTime.localeCompare(b.startTime));
                    if (!list.length && listed.length > 1) return null;
                    return (
                      <section className="space-y-2" key={d} aria-label={dayLabel(d)}>
                        {listed.length > 1 && <h3 className="font-bold">{dayLabel(d)}</h3>}
                        <ul className="list">
                          {!list.length && (
                            <li className="line text-muted">Aucune séance ce jour.</li>
                          )}
                          {list.map((s) => (
                            <li key={s.id} className="flex items-center">
                              <button
                                {...session(s)}
                                className="line min-w-0 flex-1 focus-visible:-outline-offset-4 disabled:opacity-50 aria-pressed:bg-soft"
                              >
                                <time className="w-11 shrink-0 font-bold">{s.startTime}</time>
                                <span
                                  className="h-9 w-1 shrink-0 rounded-full"
                                  style={{ backgroundColor: s.groupColor }}
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="block font-semibold wrap-anywhere">
                                    {s.groupName}
                                  </span>
                                  {s.status === "cancelled" ? (
                                    <span className="text-sm text-muted">Annulée</span>
                                  ) : (
                                    <>
                                      <CoachChip
                                        name={s.coachName}
                                        locked={s.coachLocked}
                                        className="min-h-0"
                                      />
                                      {lanes(s)}
                                    </>
                                  )}
                                </span>
                                <State s={s} />
                                {(readOnly || !!s.coachId || !!picked) && (
                                  <Icon name="arrow" className="size-4 shrink-0 text-muted" />
                                )}
                              </button>
                              {!readOnly && !s.coachId && !picked && s.status !== "cancelled" && (
                                <Button
                                  variant="secondary"
                                  className="mr-3 shrink-0"
                                  aria-label={`Affecter ${s.groupName}, ${dayLabel(s.date)} à ${s.startTime}`}
                                  onClick={() => setTarget(s)}
                                >
                                  Affecter
                                </Button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              );
            return (
              <div
                className={cn(
                  "grid items-start gap-4",
                  opened && "grid-cols-[minmax(0,1fr)_19rem]",
                )}
              >
                <div className="overflow-x-auto pb-2">
                  <table className="w-full table-fixed border-separate border-spacing-1 text-sm">
                    <thead>
                      <tr>
                        <th className="w-[16%] bg-bg text-left">
                          <span className="sr-only">Groupe</span>
                        </th>
                        {days.map((d) => (
                          <th
                            key={d}
                            className={cn("py-2", d === today && "text-brand")}
                            {...(canRemove &&
                              menu.on(dayLabel(d), [
                                picking(
                                  "Sélectionner toute la journée",
                                  visible.filter((s) => s.date === d),
                                ),
                              ]))}
                          >
                            {dayLabel(d)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.groupId}>
                          <th
                            scope="row"
                            className="sticky left-0 z-10 border-l-4 bg-bg pl-2 text-left"
                            style={{ borderLeftColor: r.color }}
                            {...menu.on(r.name, [
                              {
                                label: "Fiche du groupe",
                                icon: "groups",
                                onSelect: () => void navigate(`/groupes/${r.groupId}`),
                              },
                              canRemove && picking("Sélectionner sa semaine", r.days.flat()),
                            ])}
                          >
                            {r.name}
                          </th>
                          {r.days.map((cell, i) => (
                            <td
                              key={days[i]}
                              className="space-y-1.5 rounded-lg bg-surface/60 align-top"
                            >
                              {cell.map((s) => (
                                <button
                                  key={s.id}
                                  {...session(s)}
                                  className={cn(
                                    "block min-h-12 w-full rounded-lg border bg-surface px-2 py-1 text-left active:opacity-80 disabled:opacity-50 aria-pressed:border-brand aria-pressed:bg-soft aria-[current]:ring-2 aria-[current]:ring-brand",
                                    s.status === "cancelled"
                                      ? "border-line text-muted line-through"
                                      : s.coachId
                                        ? "border-line"
                                        : "border-warn/50 bg-warn/5 text-warn",
                                  )}
                                >
                                  <span className="block font-semibold">{s.startTime}</span>
                                  {lanes(s)}
                                  <State s={s} />
                                  {s.status === "cancelled" ? (
                                    "Annulée"
                                  ) : (
                                    <CoachChip
                                      name={s.coachName ?? "À affecter"}
                                      locked={s.coachLocked}
                                      className={cn(
                                        "min-h-5 max-w-full text-xs",
                                        !s.coachName && "font-semibold text-warn",
                                      )}
                                    />
                                  )}
                                </button>
                              ))}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {opened && (
                  <Card
                    role="region"
                    aria-label="Séance choisie"
                    className="sticky top-20 max-h-[calc(100dvh-6rem)] space-y-3 overflow-y-auto"
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <h2 className="text-lg font-bold wrap-anywhere">{opened.groupName}</h2>
                        <p className="text-sm text-muted">
                          {dayLabel(opened.date)} · {opened.startTime} à {opened.endTime}
                        </p>
                        <p className="text-sm text-muted">{opened.location}</p>
                        {lanes(opened)}
                        {opened.notes && (
                          <p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere">
                            {opened.notes}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        className="-mt-1 -mr-1 grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-bg"
                        aria-label="Fermer le détail"
                        onClick={() => setOpenId(undefined)}
                      >
                        <Icon name="close" />
                      </button>
                    </div>
                    {opened.status === "cancelled" ? (
                      <p className="font-semibold">Annulée</p>
                    ) : (
                      <div className="space-y-2">
                        <h3 className="font-semibold">Responsable</h3>
                        {!readOnly && changing ? (
                          <AssignForm
                            key={opened.id + (opened.coachId ?? "")}
                            target={opened}
                            onClose={() => setChanging(false)}
                          />
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <CoachChip name={opened.coachName} locked={opened.coachLocked} />
                            {!readOnly && (
                              <Button variant="secondary" onClick={() => setChanging(true)}>
                                {opened.coachId ? "Changer" : "Affecter"}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    <ul className="border-t border-line/60 pt-2">
                      {actions(opened)[1]
                        .filter((a) => !!a)
                        .filter((a) => a.label !== ASSIGN)
                        .map((a) => (
                          <li key={a.label}>
                            <button
                              type="button"
                              className={cn(
                                "flex min-h-11 w-full items-center gap-3 rounded-lg text-left font-medium hover:bg-bg",
                                "danger" in a && "mt-1 border-t border-line/60 text-danger",
                              )}
                              onClick={a.onSelect}
                            >
                              <Icon name={a.icon} className="size-4 shrink-0" /> {a.label}
                            </button>
                          </li>
                        ))}
                    </ul>
                  </Card>
                )}
              </div>
            );
          }}
        </Async>
      </div>
      {q.data && (
        <div className="mt-5">
          <LaneDays
            title="Aperçu des lignes d’eau"
            blocks={blocks}
            dayName={(d) => dayLabel(String(d))}
            today={today}
          />
        </div>
      )}
      {removed.length > 0 && (
        <details className="mt-5 rounded-2xl border border-line/65 bg-surface p-4">
          <summary className="font-semibold">
            Séances supprimées cette semaine ({removed.length})
          </summary>
          <ul className="mt-2 divide-y divide-line/60">
            {removed.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {s.groupName} · {dayLabel(s.date)} · {s.startTime}–{s.endTime}
                </span>
                <Button
                  variant="secondary"
                  disabled={restore.pending}
                  aria-label={`Rétablir ${s.groupName}, ${dayLabel(s.date)} à ${s.startTime}`}
                  onClick={() => restore.run([s.id])}
                >
                  Rétablir
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {menu.view}
      <Sheet open={dating} title="Aller à une date" onClose={() => setDating(false)}>
        <Input
          label="Date"
          type="date"
          value={day}
          onChange={(e) => {
            if (!e.target.value || !e.target.validity.valid) return;
            show(e.target.value);
          }}
        />
        <Button className="mt-4 w-full" onClick={() => setDating(false)}>
          Voir cette semaine
        </Button>
      </Sheet>
      <RemoveSessionsSheet
        sessions={visible
          .filter((s) => removing.includes(s.id))
          .map((s) => ({ ...s, marks: s.attendanceCount }))}
        onClose={() => setRemoving([])}
        onRemoved={(sessions, text) => {
          pick(null);
          restore.onRemoved(sessions, text);
        }}
      />
      {telling && (
        <MessageSheet
          text={cancelledText(club.name, [telling])}
          onClose={() => setTelling(undefined)}
        />
      )}
      {!readOnly && <AssignSheet target={target} onClose={() => setTarget(null)} />}
      <LaneSheet
        session={q.data?.sessions.find((s) => s.id === laning)}
        blocks={blocks}
        onClose={() => setLaning(undefined)}
        onSaved={setNote}
      />
      <EditSessionSheet
        session={q.data?.sessions.find((s) => s.id === editing)}
        onClose={() => setEditing(undefined)}
        onSaved={setNote}
      />
      <AssignSessionsSheet
        sessions={visible.filter((s) => assigning.includes(s.id))}
        onClose={() => setAssigning([])}
        onDone={(text) => {
          pick(null);
          setNote(text);
        }}
      />
    </>
  );
}
