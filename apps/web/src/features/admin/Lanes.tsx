import {
  addLane,
  busyLanes,
  formatDateFr,
  freedLanes,
  LANE_STEP,
  laneNeighbours,
  laneText,
  laneTime,
  type LaneBlock,
  type LaneSteps,
  type PlanningSession,
} from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { cn } from "../../lib/cn";
import { LaneMap } from "./LaneMap";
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
  color: s.groupColor,
  swimmers: s.swimmerCount,
});

type Value = { lanes: number[]; steps: LaneSteps };
/** Lanes that others give back while `block` is in the water: one tap takes them until the end. */
export function FreedLanes({
  block,
  blocks,
  onChange,
}: {
  block: LaneBlock; // with the lanes being edited
  blocks: LaneBlock[];
  onChange(value: Value): void;
}) {
  const freed = freedLanes(blocks, block);
  if (!freed.length) return null;
  return (
    <div role="group" aria-label={`Lignes qui se libèrent · ${block.name}`} className="space-y-2">
      <p className="text-sm font-semibold">Se libère pendant la séance</p>
      <div className="flex flex-wrap gap-2">
        {freed.map(({ lane, at }) => (
          <Button
            key={lane}
            variant="secondary"
            className="min-h-11 px-3 text-sm"
            onClick={() => onChange(addLane(block.use!, lane, at))}
          >
            Ajouter la ligne {lane} à {laneTime(block.startTime, at)}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** The part of the pool plan around one session, as it would be once saved. */
export function LanesAround({ block, blocks }: { block: LaneBlock; blocks: LaneBlock[] }) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold">Aperçu du bassin</p>
      <LaneMap blocks={[...laneNeighbours(blocks, block), block]} />
    </div>
  );
}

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

/** Lanes at the start, then from any quarter of an hour on. `block` gives the hours and the pool. */
export function LaneTimeline({
  label,
  block,
  blocks,
  value,
  onChange,
}: {
  label: string;
  block: LaneBlock;
  blocks: LaneBlock[];
  value: Value;
  onChange(value: Value): void;
}) {
  const { lanes } = value;
  const time = (at: number) => laneTime(block.startTime, at);
  const quarters: number[] = [];
  for (let at = LANE_STEP; time(at) < block.endTime; at += LANE_STEP) quarters.push(at);
  // A slot made shorter leaves changes after its end: they are not shown, nor saved again.
  const steps = value.steps.filter((s) => quarters.includes(s.at));
  const free = quarters.filter((at) => at > (steps.at(-1)?.at ?? 0));
  const setStep = (i: number, patch: Partial<LaneSteps[number]>) =>
    onChange({ lanes, steps: steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const busy = (from: number, to: number | undefined) =>
    busyLanes(blocks, {
      ...block,
      startTime: time(from),
      endTime: to === undefined ? block.endTime : time(to),
    });
  const count = block.use!.count;
  return (
    <div className="space-y-3">
      {!!steps.length && (
        <p className="text-sm font-semibold">
          De {block.startTime} à {time(steps[0]!.at)}
        </p>
      )}
      <LanePicker
        label={label}
        count={count}
        value={lanes}
        busy={busy(0, steps[0]?.at)}
        onChange={(v) => onChange({ lanes: v, steps })}
      />
      {steps.map((s, i) => {
        const next = steps[i + 1]?.at;
        return (
          <div key={i} className="space-y-2 border-l-2 border-line pl-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-36">
                <Select
                  label="À partir de"
                  value={s.at}
                  onChange={(e) => setStep(i, { at: Number(e.target.value) })}
                >
                  {quarters
                    .filter((at) => at > (steps[i - 1]?.at ?? 0) && at < (next ?? Infinity))
                    .map((at) => (
                      <option key={at} value={at}>
                        {time(at)}
                      </option>
                    ))}
                </Select>
              </div>
              <Button
                variant="ghost"
                aria-label={`Retirer le changement de ${time(s.at)}`}
                onClick={() => onChange({ lanes, steps: steps.filter((_, j) => j !== i) })}
              >
                Retirer
              </Button>
            </div>
            <LanePicker
              label={`${label} · à partir de ${time(s.at)}`}
              count={count}
              value={s.lanes}
              busy={busy(s.at, next)}
              onChange={(v) => setStep(i, { lanes: v })}
            />
          </div>
        );
      })}
      {!!free.length && (
        <Button
          variant="secondary"
          aria-label={`Changer de lignes en cours de séance · ${label}`}
          onClick={() =>
            onChange({
              lanes,
              // Half of what is left: 18:30 for a session from 18:00 to 19:00.
              steps: [
                ...steps,
                { at: free[(free.length - 1) >> 1]!, lanes: steps.at(-1)?.lanes ?? lanes },
              ],
            })
          }
        >
          Changer de lignes en cours de séance
        </Button>
      )}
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
  const [value, setValue] = useState({ lanes: use.lanes, steps: use.steps });
  const block = { ...laneBlock(session), use: { ...use, ...value } };
  const send = (next: typeof value | null) =>
    save.mutate(
      { path: "/lanes/session", body: { sessionId: session.id, ...(next ?? { lanes: null }) } },
      {
        onSuccess: () => {
          onSaved(
            `Séance du ${formatDateFr(`${session.date}T12:00:00Z`)} · ` +
              (next
                ? laneText({ ...use, ...next }, session) || "Aucune ligne"
                : "Lignes habituelles") +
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
      <LaneTimeline
        label={`Lignes du bassin ${use.pool}`}
        block={block}
        blocks={blocks}
        value={value}
        onChange={setValue}
      />
      <FreedLanes block={block} blocks={blocks} onChange={setValue} />
      <LanesAround block={block} blocks={blocks} />
      <p className="text-sm text-muted">
        Cette séance seulement. Les entraîneurs voient le changement à leur prochaine
        synchronisation. En pointillé : ligne déjà prise au même moment.
      </p>
      <ErrorNote error={save.error} />
      <div className="grid gap-3">
        <Button loading={save.isPending} onClick={() => send(value)}>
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
