import {
  busyLanes,
  formatDateFr,
  laneLabel,
  type LaneBlock,
  type PlanningSession,
} from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Sheet } from "../../components/ui/Sheet";
import { cn } from "../../lib/cn";
import { dayLabel } from "./lib";
import { useAdminWrite } from "./query";
import { ErrorNote } from "./ui";

export const laneBlock = (s: PlanningSession): LaneBlock => ({
  id: s.id,
  day: s.date,
  startTime: s.startTime,
  endTime: s.endTime,
  name: s.groupName,
  use: s.laneUse ?? null,
});

/** One button per lane. A lane taken by another group stays allowed: two groups may share it. */
export function LanePicker({
  label,
  count,
  value,
  busy,
  onChange,
}: {
  label: string;
  count: number;
  value: readonly number[];
  busy?: Map<number, string[]>;
  onChange(lanes: number[]): void;
}) {
  const shared = value.filter((n) => busy?.has(n));
  return (
    <div role="group" aria-label={label} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: count }, (_, i) => i + 1).map((n) => {
          const on = value.includes(n);
          const taken = busy?.get(n);
          return (
            <button
              key={n}
              type="button"
              aria-pressed={on}
              aria-label={`Ligne ${n}${taken ? `, déjà prise par ${taken.join(", ")}` : ""}`}
              className={cn(
                "size-12 rounded-xl border-2 text-lg font-bold",
                on ? "border-brand bg-brand text-on-brand" : "border-line bg-surface",
                taken && "border-dashed border-warn",
              )}
              onClick={() =>
                onChange(on ? value.filter((x) => x !== n) : [...value, n].sort((a, b) => a - b))
              }
            >
              {n}
            </button>
          );
        })}
      </div>
      {shared.map((n) => (
        <p key={n} className="text-sm font-medium text-warn">
          Ligne {n} partagée avec {busy!.get(n)!.join(", ")}
        </p>
      ))}
    </div>
  );
}

type Props = { blocks: LaneBlock[]; onClose(): void; onSaved(message: string): void };

/** Lanes of one session. The group's usual lanes stay as they are. */
export function LaneSheet({ session, ...rest }: Props & { session: PlanningSession | undefined }) {
  return (
    <Sheet open={!!session?.laneUse} onClose={rest.onClose} title="Lignes d’eau de la séance">
      {session?.laneUse && <Fields key={session.id} session={session} {...rest} />}
    </Sheet>
  );
}
function Fields({ session, blocks, onClose, onSaved }: Props & { session: PlanningSession }) {
  const save = useAdminWrite("POST");
  const use = session.laneUse!;
  const [lanes, setLanes] = useState(use.lanes);
  const send = (value: number[] | null) =>
    save.mutate(
      { path: "/lanes/session", body: { sessionId: session.id, lanes: value } },
      {
        onSuccess: () => {
          onSaved(
            `Séance du ${formatDateFr(`${session.date}T12:00:00Z`)} · ` +
              (value ? laneLabel(value) || "Aucune ligne" : "Lignes habituelles") +
              ".",
          );
          onClose();
        },
      },
    );
  return (
    <div className="space-y-4">
      <p className="font-semibold">
        {session.groupName} · {dayLabel(session.date)} · {session.startTime}–{session.endTime}
      </p>
      <LanePicker
        label={`Lignes du bassin ${use.pool}`}
        count={use.count}
        value={lanes}
        busy={busyLanes(blocks, laneBlock(session))}
        onChange={setLanes}
      />
      <p className="text-sm text-muted">
        Cette séance seulement. Les entraîneurs voient le changement à leur prochaine
        synchronisation. En pointillé : ligne déjà prise au même moment.
      </p>
      <ErrorNote error={save.error} />
      <div className="grid gap-3">
        <Button loading={save.isPending} onClick={() => send(lanes)}>
          Enregistrer
        </Button>
        {use.special && (
          <Button variant="secondary" disabled={save.isPending} onClick={() => send(null)}>
            Revenir aux lignes habituelles
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </div>
  );
}
