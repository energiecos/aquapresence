import { useAuth } from "../auth/AuthContext";
import { Timesheet } from "./Timesheet";
import {
  dayFr,
  isBaseRate,
  payrollResponse,
  seasonsResponseSchema,
  validReportRange,
  type CoachRate,
  type PayrollReport,
  type Season,
} from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { apiFile } from "../../lib/api";
import { saveBlob, canShareFile, shareFile } from "../../lib/download";
import { isIos, isStandalone } from "../../lib/install";
import { mayLeave } from "../../lib/unsaved";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, ErrorNote } from "./ui";

const currency = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
export const money = (cents: number) => currency.format(cents / 100);
const hours = (minutes: number) =>
  Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0");
type Coach = PayrollReport["coaches"][number];
interface Editing {
  coach: Coach;
  rate?: CoachRate;
}

function RateEditor({ coach, rate, season, close }: { season: Season; close(): void } & Editing) {
  const save = useAdminWrite(rate ? "PATCH" : "POST");
  const [special, setSpecial] = useState(!!rate && !isBaseRate(rate));
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key));
    const startDate = text("startDate"),
      endDate = text("endDate");
    const startTime = special ? text("startTime") : "00:00",
      endTime = special ? text("endTime") : "23:59";
    if (endDate < startDate || endTime <= startTime)
      return setError("Vérifie l’ordre des dates et des horaires.");
    if (special && startTime === "00:00" && endTime === "23:59")
      return setError("Choisis un taux de base pour une journée entière.");
    setError("");
    save.mutate(
      {
        path: "/payroll/rates" + (rate ? "/" + rate.id : ""),
        body: {
          coachId: coach.id,
          startDate,
          endDate,
          startTime,
          endTime,
          cents: Math.round(Number(text("euros")) * 100),
        },
      },
      { onSuccess: close },
    );
  }
  return (
    <Sheet open title={rate ? "Modifier le taux" : "Ajouter un taux"} onClose={close}>
      <form className="space-y-4" onSubmit={submit}>
        <p className="font-bold">{coach.displayName}</p>
        <Input
          required
          label="Taux horaire en euros"
          name="euros"
          type="number"
          step="0.01"
          min="0"
          max="9999.99"
          inputMode="decimal"
          defaultValue={rate ? rate.cents / 100 : undefined}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            required
            label="Du"
            type="date"
            name="startDate"
            defaultValue={rate?.startDate ?? season.startDate}
            min={season.startDate}
            max={season.endDate}
          />
          <Input
            required
            label="Au inclus"
            type="date"
            name="endDate"
            defaultValue={rate?.endDate ?? season.endDate}
            min={season.startDate}
            max={season.endDate}
          />
        </div>
        <Select
          label="Application du taux"
          value={special ? "custom" : "base"}
          onChange={(e) => setSpecial(e.target.value === "custom")}
        >
          <option value="base">Taux de base</option>
          <option value="custom">Plage horaire prioritaire</option>
        </Select>
        {special && (
          <div className="grid grid-cols-2 gap-3">
            <Input
              required
              label="Début"
              name="startTime"
              type="time"
              defaultValue={rate?.startTime ?? "18:00"}
            />
            <Input
              required
              label="Fin"
              name="endTime"
              type="time"
              defaultValue={rate?.endTime ?? "21:00"}
            />
          </div>
        )}
        <p className="text-sm text-muted">
          Une plage prioritaire remplace le taux de base pendant ces heures chaque jour. Toute
          modification recalcule aussi les séances passées de la période.
        </p>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <ErrorNote error={save.error} />
        <div className="grid gap-2">
          <Button type="submit" loading={save.isPending}>
            Enregistrer
          </Button>
          <Button variant="secondary" disabled={save.isPending} onClick={close}>
            Annuler
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function Excel({ query }: { query: string }) {
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<Awaited<ReturnType<typeof apiFile>>>();
  const [error, setError] = useState<Error | null>(null);
  async function download() {
    setBusy(true);
    setError(null);
    try {
      const f = await apiFile("/api/admin/payroll.xlsx?" + query);
      if (isIos() && isStandalone() && canShareFile(f.blob, f.name)) setFile(f);
      else saveBlob(f.blob, f.name);
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <Button variant="secondary" loading={busy} onClick={() => void download()}>
        Exporter en Excel
      </Button>
      {file && (
        <Button onClick={() => void shareFile(file.blob, file.name).catch(setError)}>
          Partager le fichier
        </Button>
      )}
      <ErrorNote error={error} />
    </div>
  );
}

function Summary({ data, season, query }: { data: PayrollReport; season: Season; query: string }) {
  const { user } = useAuth();
  const [editing, setEditing] = useState<Editing>();
  const [removing, setRemoving] = useState<CoachRate>();
  const remove = useAdminWrite("DELETE");
  const { coaches, rates } = data;
  const actual = coaches.reduce((sum, c) => sum + c.done.cents, 0);
  const future = coaches.reduce((sum, c) => sum + c.remaining.cents, 0);
  const missing = coaches.reduce(
    (sum, c) => sum + c.done.missingMinutes + c.remaining.missingMinutes,
    0,
  );
  return (
    <div className="space-y-4">
      <h2 className="sr-only">Budget de la période</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ["Réalisé", actual],
            ["À venir", future],
            ["Budget estimé", actual + future],
          ] as const
        ).map(([label, value]) => (
          <Card key={label}>
            <h3 className="text-sm text-muted">{label}</h3>
            <p className="text-2xl font-bold tabular-nums">{money(value)}</p>
          </Card>
        ))}
      </div>
      <Timesheet coaches={coaches} />
      {missing > 0 && (
        <p className="rounded-xl bg-warn/10 p-3 font-medium text-warn">
          Estimation partielle. {hours(missing)} sans taux horaire.
        </p>
      )}
      <p className="text-sm text-muted">
        Seules les séances terminées comptent dans le réalisé. La projection ajoute les séances à
        venir et les créneaux récurrents. Deux groupes encadrés simultanément comptent une seule
        fois par entraîneur.
      </p>
      {(data.unassigned > 0 || data.unfinished > 0) && (
        <p className="text-sm">
          Séances exclues · {data.unassigned} sans responsable · {data.unfinished} échues à vérifier
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Heures et taux par entraîneur</h2>
        <Excel query={query} />
      </div>
      <ErrorNote error={remove.error} />
      {coaches.map((coach) => {
        const canEdit = user?.role === "admin" || coach.id !== user?.id;
        const own = rates.filter((r) => r.coachId === coach.id);
        if (!coach.active && !own.length && !coach.done.minutes && !coach.remaining.minutes)
          return null;
        return (
          <Card key={coach.id} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold wrap-anywhere">{coach.displayName}</h3>
                <p className="text-sm text-muted">
                  {!canEdit && "Ton taux est géré par un autre responsable."}
                  {!coach.active && " · Inactif"}
                </p>
              </div>
              <Button disabled={!canEdit} variant="secondary" onClick={() => setEditing({ coach })}>
                Ajouter un taux
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  ["Réalisé", coach.done],
                  ["À venir", coach.remaining],
                  [
                    "Budget estimé",
                    {
                      minutes: coach.done.minutes + coach.remaining.minutes,
                      cents: coach.done.cents + coach.remaining.cents,
                      missingMinutes: 0,
                    },
                  ],
                ] as const
              ).map(([label, amount]) => (
                <div key={label}>
                  <p className="text-sm text-muted">{label}</p>
                  <p className="font-semibold tabular-nums">
                    {hours(amount.minutes)} · {money(amount.cents)}
                  </p>
                  {amount.missingMinutes > 0 && (
                    <p className="text-sm font-semibold text-warn">
                      {hours(amount.missingMinutes)} sans taux
                    </p>
                  )}
                </div>
              ))}
            </div>
            {own.map((rate) => (
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2"
                key={rate.id}
              >
                <div>
                  <p className="font-semibold">
                    {money(rate.cents)}/h ·{" "}
                    {isBaseRate(rate) ? "Base" : rate.startTime + " – " + rate.endTime}
                  </p>
                  <p className="text-sm text-muted">
                    {dayFr(rate.startDate)} – {dayFr(rate.endDate)}
                  </p>
                </div>
                <div className="flex">
                  <Button
                    disabled={!canEdit}
                    variant="ghost"
                    onClick={() => setEditing({ coach, rate })}
                  >
                    Modifier
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-danger"
                    disabled={!canEdit || remove.isPending}
                    onClick={() => setRemoving(rate)}
                  >
                    Retirer
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        );
      })}
      {editing && <RateEditor {...editing} season={season} close={() => setEditing(undefined)} />}
      {removing && (
        <ConfirmDialog
          open
          danger
          title="Retirer ce taux ?"
          message={
            "Les montants des séances du " +
            dayFr(removing.startDate) +
            " au " +
            dayFr(removing.endDate) +
            " seront recalculés sans ce taux de " +
            money(removing.cents) +
            "/h."
          }
          confirmLabel="Retirer"
          onCancel={() => setRemoving(undefined)}
          onConfirm={() => {
            remove.mutate({ path: "/payroll/rates/" + removing.id });
            setRemoving(undefined);
          }}
        />
      )}
    </div>
  );
}

function PeriodReport({ season, query }: { season: Season; query: string }) {
  const q = useAdminQuery(["payroll", query], "/payroll?" + query, payrollResponse);
  return <Async q={q}>{(data) => <Summary data={data} season={season} query={query} />}</Async>;
}

function Period({ season }: { season: Season }) {
  const [from, setFrom] = useState(season.startDate);
  const [to, setTo] = useState(season.endDate);
  const query = new URLSearchParams({ seasonId: season.id, from, to }).toString();
  return (
    <>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Input
          type="date"
          label="Du"
          min={season.startDate}
          max={season.endDate}
          value={from}
          onChange={(e) => mayLeave() && setFrom(e.target.value)}
        />
        <Input
          type="date"
          label="Au inclus"
          min={season.startDate}
          max={season.endDate}
          value={to}
          onChange={(e) => mayLeave() && setTo(e.target.value)}
        />
        <Button
          variant="secondary"
          onClick={() => {
            if (!mayLeave()) return;
            setFrom(season.startDate);
            setTo(season.endDate);
          }}
        >
          Saison entière
        </Button>
      </div>
      {validReportRange({ from, to }) && from >= season.startDate && to <= season.endDate ? (
        <PeriodReport key={query} query={query} season={season} />
      ) : (
        <p role="alert">Choisis une période comprise dans la saison, de cinq ans maximum.</p>
      )}
    </>
  );
}

export function PayrollPage() {
  const seasons = useAdminQuery(["seasons"], "/seasons", seasonsResponseSchema);
  const [id, setId] = useState("");
  return (
    <div className="space-y-4">
      <Async q={seasons}>
        {({ seasons }) => {
          const season =
            seasons.find((s) => s.id === id) ??
            seasons.find((s) => s.status === "active") ??
            seasons.at(-1);
          if (!season) return <Card>Crée une saison pour estimer les rémunérations.</Card>;
          return (
            <>
              <Select
                label="Saison"
                value={season.id}
                onChange={(e) => mayLeave() && setId(e.target.value)}
              >
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </Select>
              <Period key={season.id} season={season} />
            </>
          );
        }}
      </Async>
    </div>
  );
}
