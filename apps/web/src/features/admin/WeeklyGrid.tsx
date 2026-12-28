import { useState } from "react";
import type { FixedSlot, Proposal, Forecast, PlannerInfo } from "@aquapresence/shared";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";

const days = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
type Row = Forecast["rows"][number];
type Props = { p: Proposal; info: PlannerInfo; change: (teams: Proposal["teams"]) => void };

export function PinnedRows({ p, info, change }: Props) {
  const pins = p.teams.flatMap((t) => (t.fixed ?? []).map((f) => ({ ...f, id: t.id })));
  if (!pins.length) return null;
  return (
    <div className="space-y-2 rounded-xl border border-line p-3">
      <strong>Créneaux fixes · {pins.length}</strong>
      {pins.map((f) => (
        <div key={f.day + f.id} className="flex flex-wrap items-center justify-between gap-2">
          <p>
            {days[f.day - 1]} · {f.start} · {info.groups.find((g) => g.id === f.id)?.name} ·{" "}
            {info.coaches.find((c) => c.id === f.coachId)?.displayName ?? "Coach indisponible"}
          </p>
          <Button
            variant="ghost"
            onClick={() =>
              change(
                p.teams.map((t) =>
                  t.id === f.id ? { ...t, fixed: t.fixed?.filter((x) => x.day !== f.day) } : t,
                ),
              )
            }
          >
            Libérer ce créneau
          </Button>
        </div>
      ))}
      <p className="text-sm text-muted">
        Un seul entraînement par groupe et par jour. Libère les créneaux concernés avant de réduire
        le nombre demandé.
      </p>
    </div>
  );
}
export function WeeklyGrid({ p, info, change, rows }: Props & { rows: Row[] }) {
  const [edit, set] = useState<{ row: Row; target: FixedSlot } | null>(null);
  function begin(row: Row, day = row.day) {
    set({ row, target: { day, start: row.start, coachId: row.coachId } });
  }
  const name = (id: string) => info.groups.find((g) => g.id === id)?.name;
  function submit() {
    if (!edit) return;
    const { row, target } = edit;
    change(
      p.teams.map((t) =>
        t.id === row.groupId
          ? { ...t, fixed: [...(t.fixed ?? []).filter((f) => f.day !== row.day), target] }
          : t,
      ),
    );
  }
  const clash =
    edit &&
    rows.some((r) => r.groupId === edit.row.groupId && r !== edit.row && r.day === edit.target.day);
  return (
    <section className="space-y-3">
      <h4 className="text-lg font-bold">Semaine type</h4>
      <p className="text-sm text-muted">
        Choisis un cours ou fais-le glisser sur un autre jour. Fixe l’horaire puis relance le
        calcul. Les autres cours restent ajustables.
      </p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
        {days.map((label, i) => {
          const items = rows
            .filter((r) => r.day === i + 1)
            .sort((a, b) => a.start.localeCompare(b.start));
          return (
            <div
              className="min-w-0 rounded-lg border border-line p-2"
              key={label}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("application/x-aqua-slot");
                const row = rows.find((r) => r.groupId + "/" + r.day === id);
                if (row) begin(row, i + 1);
              }}
            >
              <h5 className="mb-1 font-semibold">{label}</h5>
              {!items.length && <p className="text-sm text-muted">Libre</p>}
              {items.map((row) => (
                <button
                  type="button"
                  className="mb-1 block w-full cursor-grab rounded-lg border-l-4 border-brand bg-surface p-2 text-left text-sm break-words hover:underline"
                  key={row.groupId}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData("application/x-aqua-slot", row.groupId + "/" + row.day)
                  }
                  onClick={() => begin(row)}
                >
                  <strong>
                    {row.start} – {row.end}
                  </strong>
                  <br />
                  {name(row.groupId)}
                  <br />
                  {info.coaches.find((c) => c.id === row.coachId)?.displayName}
                  {p.teams
                    .find((t) => t.id === row.groupId)
                    ?.fixed?.some((f) => f.day === row.day) && (
                    <span className="block font-semibold text-brand">Fixé</span>
                  )}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      {edit && (
        <div className="space-y-2 rounded-lg border border-brand p-3">
          <strong>Déplacer ou fixer · {name(edit.row.groupId)}</strong>
          <div className="grid gap-2 md:grid-cols-3">
            <Select
              label="Jour retenu"
              value={edit.target.day}
              onChange={(e) =>
                set({ ...edit, target: { ...edit.target, day: Number(e.target.value) } })
              }
            >
              {days.map((d, i) => (
                <option key={d} value={i + 1}>
                  {d}
                </option>
              ))}
            </Select>
            <Input
              label="Heure retenue"
              type="time"
              value={edit.target.start}
              onChange={(e) => set({ ...edit, target: { ...edit.target, start: e.target.value } })}
            />
            <Select
              label="Coach retenu"
              value={edit.target.coachId}
              onChange={(e) =>
                set({ ...edit, target: { ...edit.target, coachId: e.target.value } })
              }
            >
              {info.coaches
                .filter((c) =>
                  info.groups.find((g) => g.id === edit.row.groupId)?.team.includes(c.id),
                )
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                  </option>
                ))}
            </Select>
          </div>
          {clash && <p className="text-danger">Ce groupe a déjà un cours ce jour.</p>}
          <Button disabled={!!clash || !edit.target.start} onClick={submit}>
            Fixer ce créneau
          </Button>
          <Button variant="ghost" onClick={() => set(null)}>
            Annuler le déplacement
          </Button>
        </div>
      )}
    </section>
  );
}

export type Comparison = {
  title: string;
  p: Proposal;
  metrics: Forecast["metrics"];
  fixedMissing: number;
};
export function Metrics({ item }: { item: Comparison }) {
  const { metrics: m, p, title } = item;
  return (
    <div className="min-w-0 space-y-1 rounded-xl border border-line p-3">
      <strong className="break-words">{title}</strong>
      <p className="text-sm text-muted">
        {p.location} · {p.from} → {p.to}
      </p>
      <p>
        {m.scheduled} / {m.requested} créneaux · {m.dates} séances
      </p>
      <p>
        {m.skipped} dates écartées · {item.fixedMissing} fixes manquants
      </p>
      <p>
        Préférences ·{" "}
        {m.preferences ? m.preferred + " / " + m.preferences : "Aucune exprimée sur ces cours"}
      </p>
      <p>Remplissage moyen par cours · {m.occupancy} %</p>
      <p>
        {Math.floor(m.minutes / 60)} h {String(m.minutes % 60).padStart(2, "0")} supplémentaires ·{" "}
        {(m.cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" })}
      </p>
      {m.missingMinutes > 0 && (
        <p className="text-danger">Coût partiel · {m.missingMinutes} min sans tarif</p>
      )}
    </div>
  );
}
