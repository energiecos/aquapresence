import {
  busyLanes,
  laneBoard,
  isoWeekday,
  laneParts,
  laneSettings,
  laneText,
  laneUse,
  MAX_LANES,
  toParisDate,
  type LaneBlock,
  type LaneBoard,
  type LaneSettings,
  type LaneSteps,
  type Slot,
} from "@aquapresence/shared";
import { useId, useState } from "react";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { cn } from "../../lib/cn";
import { LaneDays } from "./LaneMap";
import { FreedLanes, LanePicker, LanesAround, LaneTimeline } from "./Lanes";
import { WEEKDAYS } from "./lib";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, CheckRow, ErrorNote } from "./ui";

export function LanesPage() {
  const q = useAdminQuery(["lanes"], "/lanes", laneBoard);
  return (
    <>
      <h2 className="mb-5 hidden text-2xl font-bold lg:block">Lignes d’eau</h2>
      <Async q={q}>{(data) => <Editor data={data} />}</Async>
    </>
  );
}

function Editor({ data }: { data: LaneBoard }) {
  // A plan saved before 2.36 has no slotSteps: without them, undoing a change would still look unsaved.
  const [base, setBase] = useState<Pick<LaneBoard, "revision" | "plan">>({
    revision: data.revision,
    plan: { ...data.plan, slotSteps: data.plan.slotSteps ?? {} },
  });
  const [plan, setPlan] = useState<LaneSettings>(base.plan);
  const write = useAdminWrite("POST", laneBoard);
  const places = useId();
  const change = (patch: Partial<LaneSettings>) => {
    write.reset();
    setPlan((p) => ({ ...p, ...patch }));
  };
  const valid = laneSettings.safeParse(plan).success;
  const dirty = JSON.stringify(plan) !== JSON.stringify(base.plan);
  const useOf = (s: Slot) =>
    laneUse({ ...plan, enabled: true, sessions: {} }, data.venues, {
      groupId: s.groupId,
      slotId: s.id,
      location: s.location,
    });
  const groups = new Map(data.groups.map((g) => [g.id, g]));
  const blocks: LaneBlock[] = data.slots.map((s) => ({
    id: s.id,
    day: s.weekday,
    startTime: s.startTime,
    endTime: s.endTime,
    name: groups.get(s.groupId)?.name ?? "",
    use: useOf(s),
    color: groups.get(s.groupId)?.color,
    swimmers: s.swimmers,
  }));
  const pool = (i: number, patch: Partial<LaneSettings["pools"][number]>) =>
    change({ pools: plan.pools.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const nextPlace = () =>
    data.places.find((p) => !plan.pools.some((x) => x.name === p)) ??
    (plan.pools.length ? "" : "Bassin");

  return (
    <fieldset className="min-w-0 space-y-5" disabled={write.isPending}>
      <Card className="space-y-2">
        <CheckRow
          label={<strong>Utiliser les lignes d’eau</strong>}
          checked={plan.enabled}
          onChange={(enabled) =>
            change({
              enabled,
              ...(enabled && !plan.pools.length
                ? { pools: [{ name: nextPlace(), count: 6 }] }
                : {}),
            })
          }
        />
        <p className="text-sm text-muted">
          Une fois l’option enregistrée, les lignes s’affichent sur l’appel, dans les plannings et
          sur les PDF. Sans elle, rien n’apparaît nulle part. Tes réglages sont gardés si tu la
          coupes.
        </p>
      </Card>

      {plan.enabled && (
        <>
          <Card className="space-y-3">
            <h3 className="text-lg font-bold">Bassins</h3>
            <datalist id={places}>
              {data.places.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
            {plan.pools.map((p, i) => (
              <div key={i} className="grid grid-cols-[1fr_7rem] items-end gap-3 sm:max-w-xl">
                <Input
                  label="Nom du bassin"
                  list={places}
                  maxLength={100}
                  value={p.name}
                  onChange={(e) => pool(i, { name: e.target.value })}
                />
                <Input
                  label="Lignes"
                  type="number"
                  min={1}
                  max={MAX_LANES}
                  value={p.count || ""}
                  onChange={(e) => pool(i, { count: Number(e.target.value) })}
                />
                {plan.pools.length > 1 && (
                  <Button
                    variant="ghost"
                    className="col-span-2 justify-self-start"
                    onClick={() => change({ pools: plan.pools.filter((_, j) => j !== i) })}
                  >
                    Retirer {p.name || "ce bassin"}
                  </Button>
                )}
              </div>
            ))}
            <p className="text-sm text-muted">
              Reprends le lieu écrit sur les créneaux. Avec un seul bassin, un créneau sans lieu
              l’utilise d’office.
            </p>
            <Button
              variant="secondary"
              disabled={plan.pools.length >= 10}
              onClick={() => change({ pools: [...plan.pools, { name: nextPlace(), count: 6 }] })}
            >
              Ajouter un bassin
            </Button>
          </Card>

          <section className="space-y-3">
            <h3 className="text-lg font-bold">Groupes et jours d’entraînement</h3>
            <p className="text-sm text-muted">
              Choisis les lignes habituelles du groupe, puis change seulement les jours différents.
              Un jour changé peut avoir d’autres lignes en cours de séance, au quart d’heure près.
              En pointillé : ligne déjà prise au même moment.
            </p>
            {!data.groups.length && (
              <Card>
                <Link className="font-semibold text-brand" to="/admin/groupes">
                  Crée d’abord un groupe et ses créneaux ›
                </Link>
              </Card>
            )}
            <ul className="grid items-start gap-4 xl:grid-cols-2">
              {data.groups.map((g) => (
                <li key={g.id}>
                  <GroupLanes
                    name={g.name}
                    color={g.color}
                    slots={data.slots.filter((s) => s.groupId === g.id)}
                    blocks={blocks}
                    usual={plan.groups[g.id] ?? []}
                    count={Math.max(1, ...plan.pools.map((p) => p.count || 0))}
                    special={plan.slots}
                    onUsual={(lanes) => change({ groups: { ...plan.groups, [g.id]: lanes } })}
                    steps={plan.slotSteps ?? {}}
                    onSpecial={(id, value) => {
                      const slots = { ...plan.slots };
                      const slotSteps = { ...plan.slotSteps };
                      if (value) slots[id] = value.lanes;
                      else delete slots[id];
                      if (value?.steps.length) slotSteps[id] = value.steps;
                      else delete slotSteps[id];
                      change({ slots, slotSteps });
                    }}
                  />
                </li>
              ))}
            </ul>
          </section>

          <LaneDays
            title="Aperçu de la semaine"
            blocks={blocks}
            dayName={(d) => WEEKDAYS[Number(d) - 1]!}
            today={isoWeekday(toParisDate(new Date().toISOString()))}
          />
        </>
      )}

      <div className="sticky bottom-20 z-10 space-y-2 rounded-2xl border border-line bg-surface p-3 lg:bottom-2">
        {plan.enabled && !valid && (
          <p role="alert" className="text-danger">
            Donne un nom différent à chaque bassin et entre 1 et {MAX_LANES} lignes.
          </p>
        )}
        <ErrorNote error={write.error} />
        <p role="status" className="text-sm font-medium">
          {dirty
            ? "Modifications non enregistrées"
            : write.isSuccess
              ? base.plan.enabled
                ? "Lignes d’eau enregistrées."
                : "Option désactivée. Tes réglages sont gardés."
              : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!dirty || !valid}
            loading={write.isPending}
            onClick={() =>
              write.mutate(
                { path: "/lanes", body: { revision: base.revision, plan } },
                {
                  onSuccess: (r) => {
                    setBase(r);
                    setPlan(r.plan);
                  },
                },
              )
            }
          >
            Enregistrer
          </Button>
          <Button
            variant="secondary"
            disabled={!dirty}
            onClick={() => {
              write.reset();
              setPlan(base.plan);
            }}
          >
            Annuler mes changements
          </Button>
        </div>
      </div>
    </fieldset>
  );
}

function GroupLanes({
  name,
  color,
  slots,
  blocks,
  usual,
  count,
  special,
  steps,
  onUsual,
  onSpecial,
}: {
  name: string;
  color: string;
  slots: Slot[];
  blocks: LaneBlock[];
  usual: number[];
  count: number;
  special: Record<string, number[]>;
  steps: Record<string, LaneSteps>;
  onUsual(lanes: number[]): void;
  onSpecial(slotId: string, value: { lanes: number[]; steps: LaneSteps } | null): void;
}) {
  return (
    <Card className="space-y-3">
      <h4 className="border-l-4 pl-2 text-lg font-bold" style={{ borderColor: color }}>
        {name}
      </h4>
      <p className="text-sm font-semibold">Lignes habituelles</p>
      <LanePicker
        label={`Lignes habituelles · ${name}`}
        count={count}
        value={usual}
        onChange={onUsual}
      />
      {!slots.length && <p className="text-sm text-muted">Aucun créneau.</p>}
      <ul className="divide-y divide-line/60">
        {slots.map((s) => {
          const own = blocks.find((b) => b.id === s.id)!;
          const when = `${WEEKDAYS[s.weekday - 1]} · ${s.startTime}–${s.endTime}`;
          const shared = laneParts(own).flatMap((part) => {
            const busy = busyLanes(blocks, part);
            return (part.use?.lanes ?? []).flatMap((n) => busy.get(n) ?? []);
          });
          const lanes = special[s.id];
          if (!own.use)
            return (
              <li key={s.id} className="py-2 text-muted">
                {when} · {s.location || "Lieu non précisé"} · sans lignes d’eau
              </li>
            );
          return (
            <li key={s.id} className="space-y-2 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>
                  <strong>{when}</strong>
                  <span className={cn("block text-sm", shared.length ? "text-warn" : "text-muted")}>
                    {laneText(own.use, s) || "Aucune ligne"}
                    {!!shared.length && ` · avec ${[...new Set(shared)].join(", ")}`}
                  </span>
                </p>
                <Button
                  variant="secondary"
                  aria-label={`${lanes ? "Lignes habituelles" : "Changer ce jour"} · ${name} · ${when}`}
                  onClick={() =>
                    onSpecial(s.id, lanes ? null : { lanes: own.use!.lanes, steps: [] })
                  }
                >
                  {lanes ? "Lignes habituelles" : "Changer ce jour"}
                </Button>
              </div>
              {lanes && (
                <LaneTimeline
                  label={`${name} · ${when}`}
                  block={own}
                  blocks={blocks}
                  value={{ lanes, steps: steps[s.id] ?? [] }}
                  onChange={(v) => onSpecial(s.id, v)}
                />
              )}
              <FreedLanes block={own} blocks={blocks} onChange={(v) => onSpecial(s.id, v)} />
              {lanes && <LanesAround block={own} blocks={blocks} />}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
