// What the pool looks like, hour by hour: one column per lane, one colour per group.
import {
  busyLanes,
  laneLabel,
  laneParts,
  laneTime,
  type LaneBlock,
  type LaneUse,
} from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";

type Part = LaneBlock & { use: LaneUse };
const SLICE = 5; // minutes per grid row
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const byStart = (a: LaneBlock, b: LaneBlock) =>
  a.startTime.localeCompare(b.startTime) || a.name.localeCompare(b.name, "fr");
const partsOf = (blocks: LaneBlock[]) =>
  blocks
    .filter((b): b is Part => !!b.use)
    .flatMap(laneParts)
    .sort(byStart);

/** Lanes side by side are drawn as one box; a shared lane is split between its groups. */
function boxes(blocks: LaneBlock[], part: Part) {
  const busy = busyLanes(blocks, part);
  const out: { from: number; to: number; share: number; of: number }[] = [];
  for (const n of part.use.lanes) {
    const last = out.at(-1);
    const names = [part.name, ...(busy.get(n) ?? [])].sort((a, b) => a.localeCompare(b, "fr"));
    if (last && last.of === 1 && names.length === 1 && last.to === n) last.to = n + 1;
    else out.push({ from: n, to: n + 1, share: names.indexOf(part.name), of: names.length });
  }
  return out;
}

/** Blocks of one pool on one day. Purely visual: write the same facts next to it. */
export function LaneMap({ blocks }: { blocks: LaneBlock[] }) {
  const parts = partsOf(blocks);
  if (!parts.length) return null;
  // A morning and an evening are drawn apart, without the empty hours between them.
  const stretches: Part[][] = [];
  let end = 0;
  for (const p of parts) {
    if (!stretches.length || minutes(p.startTime) >= end + 60) stretches.push([]);
    stretches.at(-1)!.push(p);
    end = Math.max(end, minutes(p.endTime));
  }
  const count = parts[0]!.use.count;
  return (
    <div aria-hidden className="space-y-4 overflow-x-auto">
      {stretches.map((list) => {
        const from = Math.floor(minutes(list[0]!.startTime) / 30) * 30;
        const to = Math.max(...list.map((p) => minutes(p.endTime)));
        const row = (t: number) => 2 + Math.round((t - from) / SLICE);
        const halves = Array.from({ length: Math.ceil((to - from) / 30) }, (_, i) => from + i * 30);
        return (
          <div
            key={from}
            className="grid text-xs"
            style={{
              gridTemplateColumns: `3rem repeat(${count}, minmax(2.25rem, 1fr))`,
              gridTemplateRows: `1.5rem repeat(${row(to) - 2}, 0.45rem)`,
            }}
          >
            {Array.from({ length: count }, (_, i) => (
              <span
                key={i}
                className="border-l border-line/60 text-center font-bold"
                style={{ gridColumn: i + 2, gridRow: `1 / ${row(to)}` }}
              >
                {i + 1}
              </span>
            ))}
            {halves.map((t) => (
              <span
                key={t}
                className="border-t border-line/60 text-muted"
                style={{ gridColumn: "1 / -1", gridRow: `${row(t)} / span 1` }}
              >
                {laneTime("00:00", t)}
              </span>
            ))}
            {list.flatMap((p) =>
              boxes(blocks, p).map((b) => (
                <span
                  key={p.id + p.startTime + b.from}
                  className="m-px overflow-hidden rounded-md border-l-4 px-1 leading-tight font-semibold"
                  style={{
                    gridColumn: `${b.from + 1} / ${b.to + 1}`,
                    gridRow: `${row(minutes(p.startTime))} / ${row(minutes(p.endTime))}`,
                    backgroundColor: `${p.color ?? "#0a5bb5"}55`,
                    borderColor: p.color ?? "#0a5bb5",
                    width: `${100 / b.of}%`,
                    marginLeft: `${(100 * b.share) / b.of}%`,
                  }}
                >
                  {p.name}
                </span>
              )),
            )}
          </div>
        );
      })}
    </div>
  );
}

/** One day at a time, every pool: the drawing, then the same thing in words. */
export function LaneDays({
  title,
  blocks,
  dayName,
  today,
}: {
  title: string;
  blocks: LaneBlock[];
  dayName(day: LaneBlock["day"]): string;
  today: LaneBlock["day"];
}) {
  const used = blocks.filter((b): b is Part => !!b.use);
  const days = [...new Set(used.map((b) => b.day))].sort();
  const [picked, pick] = useState(today);
  const day = days.includes(picked) ? picked : days[0];
  if (day === undefined) return null;
  const list = used.filter((b) => b.day === day);
  return (
    <section aria-label={title} className="space-y-3">
      <h3 className="text-lg font-bold">{title}</h3>
      <div className="flex flex-wrap gap-2">
        {days.map((d) => (
          <Button
            key={d}
            variant={d === day ? "primary" : "secondary"}
            aria-pressed={d === day}
            onClick={() => pick(d)}
          >
            {dayName(d)}
          </Button>
        ))}
      </div>
      {[...new Set(list.map((b) => b.use.pool))].map((pool) => {
        const here = list.filter((b) => b.use.pool === pool);
        return (
          <Card key={pool} className="space-y-3">
            <h4 className="font-bold">
              {pool} · {dayName(day)}
            </h4>
            <LaneMap blocks={here} />
            <ul className="divide-y divide-line/60 text-sm">
              {partsOf(here).map((p) => {
                const lanes = p.use.lanes;
                const n = p.swimmers ?? 0;
                const busy = busyLanes(here, p);
                const others = new Set(lanes.flatMap((l) => busy.get(l) ?? []));
                return (
                  <li key={p.id + p.startTime} className="py-1.5">
                    <strong>
                      {p.startTime}–{p.endTime} · {p.name}
                    </strong>{" "}
                    <span className={lanes.length ? undefined : "text-warn"}>
                      {laneLabel(lanes) || "Aucune ligne choisie"}
                    </span>
                    {lanes.length > 0 && (
                      <span className="text-muted">
                        {` · ${n} nageur${n > 1 ? "s" : ""}, environ ${Math.ceil(n / lanes.length)} par ligne`}
                      </span>
                    )}
                    {others.size > 0 && (
                      <span className="text-warn"> · partagé avec {[...others].join(", ")}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </section>
  );
}
