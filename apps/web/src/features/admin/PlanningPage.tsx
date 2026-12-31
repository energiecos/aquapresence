import {
  dayFr,
  addDays,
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
import { useState, type MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { CoachChip } from "../../components/ui/CoachChip";
import { useContextMenu } from "../../components/ui/ContextMenu";
import { cn } from "../../lib/cn";
import { useAuth } from "../auth/AuthContext";
import { usePdf } from "../exports/usePdf";
import { AssignSessionsSheet } from "./AssignSessionsSheet";
import { AssignSheet, type AssignTarget } from "./AssignSheet";
import { EditSessionSheet } from "./EditSessionSheet";
import { LaneDays } from "./LaneMap";
import { LaneSheet, laneBlock } from "./Lanes";
import { dayLabel, planningGrid } from "./lib";
import { useAdminQuery } from "./query";
import { RemoveSessionsSheet, useRestoreSessions } from "./RemoveSessionsSheet";
import { Async, CheckRow } from "./ui";

export function PlanningPage() {
  const { user } = useAuth();
  const readOnly = user?.role !== "admin";
  const today = toParisDate(new Date().toISOString());
  const [params] = useSearchParams();
  const asked = dateSchema.safeParse(params.get("semaine")).data ?? today;
  const [monday, setMonday] = useState(weekRange(asked).from);
  const [onlyFree, setOnlyFree] = useState(false);
  const [onlyLocked, setOnlyLocked] = useState(false);
  const [target, setTarget] = useState<AssignTarget | null>(null);
  const canRemove = canAccess(user, "sessions");
  const navigate = useNavigate();
  const menu = useContextMenu();
  const restore = useRestoreSessions();
  const pdf = usePdf();
  const [picked, pick] = useState<string[] | null>(null); // null = not selecting
  const [removing, setRemoving] = useState<string[]>([]);
  const [assigning, setAssigning] = useState<string[]>([]);
  const [editing, setEditing] = useState<string>();
  const [laning, setLaning] = useState<string>();
  const [note, setNote] = useState<string>(); // result of the last change
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const q = useAdminQuery(
    ["planning", monday],
    `/planning?from=${days[0]}&to=${days[6]}`,
    planningResponseSchema,
  );
  const show = (week: string) => {
    setNote(undefined);
    setMonday(week);
    pick(null);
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
    onSelect: () => pick((now) => [...new Set([...(now ?? []), ...list.map((s) => s.id)])]),
  });
  const actions = (s: PlanningSession) =>
    [
      `${s.groupName} · ${dayLabel(s.date)} · ${s.startTime}`,
      [
        !readOnly &&
          s.status !== "cancelled" && {
            label: "Responsable et verrouillage",
            icon: "account" as const,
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
            icon: "download" as const,
            onSelect: () => pdf.get(`/api/sessions/${s.id}/sheet.pdf`),
          },
        {
          label: "Fiche du groupe",
          icon: "groups" as const,
          onSelect: () => void navigate(`/groupes/${s.groupId}`),
        },
        canRemove &&
          picking(
            "Sélectionner toute la journée",
            visible.filter((x) => x.date === s.date),
          ),
        canRemove &&
          picking(
            "Sélectionner la semaine du groupe",
            visible.filter((x) => x.groupId === s.groupId),
          ),
        canRemove && {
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
    disabled: readOnly && !canRemove,
    "aria-pressed": picked ? picked.includes(s.id) : undefined,
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (picked)
        pick(picked.includes(s.id) ? picked.filter((id) => id !== s.id) : [...picked, s.id]);
      else if (readOnly || s.status === "cancelled") menu.open(e, ...actions(s));
      else setTarget(s);
    },
    ...menu.on(...actions(s)),
  });

  return (
    <>
      <h2 className="mb-5 hidden text-2xl font-bold lg:block">Planning de la semaine</h2>
      {readOnly && (
        <p className="mb-4 text-sm text-muted">
          {canRemove ? "Suppression de séances" : "Lecture seule"} · Groupes autorisés uniquement
        </p>
      )}
      <div className="grid items-center gap-3 md:grid-cols-2">
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            aria-label="Semaine précédente"
            onClick={() => show(addDays(monday, -7))}
          >
            ‹
          </Button>
          <p className="flex-1 text-center font-semibold">
            {dayFr(days[0]!).slice(0, 5)} → {dayFr(days[6]!).slice(0, 5)}
          </p>
          <Button
            variant="secondary"
            aria-label="Semaine suivante"
            onClick={() => show(addDays(monday, 7))}
          >
            ›
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CheckRow label="Verrouillées" checked={onlyLocked} onChange={setOnlyLocked} />
          <CheckRow label="Sans responsable" checked={onlyFree} onChange={setOnlyFree} />
          {monday !== weekRange(today).from && (
            <Button variant="ghost" onClick={() => show(weekRange(today).from)}>
              Cette semaine
            </Button>
          )}
        </div>
      </div>

      <label className="mt-2 flex flex-wrap items-center gap-3">
        Semaine du
        <input
          className="min-h-12 rounded-xl border border-line bg-surface px-3"
          type="date"
          value={monday}
          onChange={(e) => {
            if (e.target.value && e.target.validity.valid) show(weekRange(e.target.value).from);
          }}
        />
      </label>
      <div className="mt-2 space-y-2">
        <Button
          variant="secondary"
          loading={pdf.busy}
          onClick={() => pdf.get(`/api/admin/planning.pdf?week=${monday}`)}
        >
          Semaine en PDF
        </Button>
        {pdf.view}
      </div>
      {canRemove && !picked && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button variant="secondary" onClick={() => pick([])}>
            Sélectionner des séances
          </Button>
          <p className="text-sm text-muted">
            Clic droit ou appui long sur une séance, un jour ou un groupe pour plus d’actions.
          </p>
        </div>
      )}
      {picked && (
        <Card
          role="group"
          aria-label="Séances sélectionnées"
          className="sticky top-2 z-20 mt-2 flex flex-wrap items-center gap-3 border-brand"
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
            return (
              <>
                <div className="space-y-5 xl:hidden">
                  {days.map((day, index) => {
                    const list = rows
                      .flatMap((r) => r.days[index] ?? [])
                      .sort((a, b) => a.startTime.localeCompare(b.startTime));
                    return list.length ? (
                      <section className="space-y-2" key={day}>
                        <h2 className="font-bold">
                          {dayLabel(day)} {day === today && "· Aujourd’hui"}
                        </h2>
                        {list.map((s) => (
                          <button
                            {...session(s)}
                            className="flex min-h-16 w-full flex-wrap items-center gap-3 rounded-xl border border-line/60 border-l-4 bg-surface px-3 py-2 text-left aria-pressed:bg-soft"
                            key={s.id}
                            style={{ borderLeftColor: s.groupColor }}
                          >
                            <span className="min-w-0 flex-1 basis-36">
                              <span className="block font-semibold">{s.groupName}</span>
                              <span className="text-sm text-muted">
                                {s.startTime} – {s.endTime}
                              </span>
                              {lanes(s)}
                            </span>
                            {s.status !== "cancelled" && (
                              <span className="block text-xs text-muted">
                                {callLabel(s, s.attendanceCount)}
                              </span>
                            )}
                            {s.status === "cancelled" ? (
                              "Annulée"
                            ) : (
                              <CoachChip name={s.coachName} locked={s.coachLocked} />
                            )}
                          </button>
                        ))}
                      </section>
                    ) : null;
                  })}
                </div>
                <div className="hidden overflow-x-auto pb-2 xl:block">
                  <table className="w-full table-fixed border-separate border-spacing-1.5 text-sm">
                    <thead>
                      <tr>
                        <th className="w-[15%] bg-bg text-left">Groupe</th>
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
                                    "block min-h-12 w-full rounded-lg border bg-surface px-2 py-1 text-left active:opacity-80 aria-pressed:border-brand aria-pressed:bg-soft",
                                    s.status === "cancelled"
                                      ? "border-line text-muted line-through"
                                      : s.coachId
                                        ? "border-line"
                                        : "border-warn/50 text-warn",
                                  )}
                                >
                                  <span className="block font-semibold">{s.startTime}</span>
                                  {lanes(s)}
                                  {s.status !== "cancelled" && (
                                    <span className="block text-xs text-muted">
                                      {callLabel(s, s.attendanceCount)}
                                    </span>
                                  )}
                                  {s.status === "cancelled" ? (
                                    "Annulée"
                                  ) : (
                                    <CoachChip
                                      name={s.coachName}
                                      locked={s.coachLocked}
                                      className="min-h-6 max-w-full border-0 px-0 text-sm"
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
              </>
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
          <summary className="cursor-pointer font-semibold">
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
      <RemoveSessionsSheet
        sessions={visible
          .filter((s) => removing.includes(s.id))
          .map((s) => ({ ...s, marks: s.attendanceCount }))}
        onClose={() => setRemoving([])}
        onRemoved={(ids, text) => {
          pick(null);
          restore.onRemoved(ids, text);
        }}
      />
      {!readOnly && (
        <AssignSheet
          target={target}
          onClose={() => setTarget(null)}
          onRemove={(id) => setRemoving([id])}
          onEdit={setEditing}
          onLanes={
            q.data?.sessions.find((s) => s.id === target?.id)?.laneUse ? setLaning : undefined
          }
        />
      )}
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
