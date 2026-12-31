import { useAuth } from "../auth/AuthContext";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  dayFr,
  daysLabel,
  formatDateFr,
  toParisDate,
  type EnrollmentPeriod,
  type EnrollmentWrite,
  type PersonalHistory,
  type Swimmer,
} from "@aquapresence/shared";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import { syncNow } from "../../db/sync";
import { Async } from "../admin/ui";
import { Button } from "../../components/ui/Button";
import { Sheet } from "../../components/ui/Sheet";
import { Select } from "../../components/ui/Select";
import { Input } from "../../components/ui/Input";

const WEEK = [1, 2, 3, 4, 5, 6, 7];
export const range = (p: EnrollmentPeriod) =>
  formatDateFr(p.startDate) +
  " – " +
  formatDateFr(p.endDate) +
  (p.days ? ` · ${daysLabel(p.days)} seulement` : "");

export function PersonalRecord({
  swimmer,
  admin,
  adding,
  close,
}: {
  swimmer: Swimmer;
  admin: boolean;
  adding?: boolean; // opens straight on the form for another group
  close: () => void;
}) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["individual", swimmer.id, user?.id, user?.role],
    queryFn: ({ signal }) =>
      api<PersonalHistory>("/api/swimmers/" + swimmer.id + "/history", {
        signal,
        syncOwner: user?.id,
      }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [saved, tell] = useState(false);
  return (
    <Sheet open onClose={close} title="Dossier individuel">
      <div className="space-y-5">
        <h2 className="text-xl font-bold wrap-anywhere">
          {swimmer.firstName} {swimmer.lastName}
        </h2>
        {saved && <p role="status">Inscriptions enregistrées.</p>}
        <Async q={q}>
          {(data) => (
            <>
              <section className="space-y-2">
                <h3 className="font-bold">Inscriptions visibles</h3>
                {data.memberships.map((m) => (
                  <div key={m.id} className="border-l-4 border-brand pl-3">
                    <strong>{m.group}</strong>
                    {m.archived && " · archivée"}
                    {m.id === swimmer.id && " · fiche ouverte"}
                    <p>{m.period ? range(m.period) : "Dates à confirmer"}</p>
                  </div>
                ))}
              </section>
              <section className="space-y-3">
                <h3 className="font-bold">Régularité par mois</h3>
                <p className="text-sm text-muted">
                  Présences et retards rapportés aux pointages des appels terminés. Les absences
                  excusées figurent au total.
                </p>
                {!data.history.length && <p>Aucun pointage validé.</p>}
                <div className="max-h-64 space-y-3 overflow-y-auto">
                  {data.history.map((h, i) => {
                    const present = h.present + h.late,
                      total = present + h.absent + h.excused;
                    const rate = Math.round((100 * present) / total);
                    return (
                      <div key={i}>
                        <div className="flex items-start justify-between gap-2">
                          <strong>
                            {dayFr(h.month)} · {h.group}
                          </strong>
                          <b>{rate} %</b>
                        </div>
                        <progress
                          className="w-full accent-brand"
                          value={present}
                          max={total}
                          aria-label={h.month + " " + h.group}
                        />
                        <p className="text-sm text-muted">
                          {h.season} · {present}/{total} présences · {h.late} retards · {h.excused}{" "}
                          excuses
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>
              {admin && !swimmer.archived && data.seasons.length > 0 && (
                <Edit
                  key={data.updatedAt}
                  data={data}
                  swimmer={swimmer}
                  adding={!!adding && !saved}
                  done={() => {
                    tell(true);
                    void q.refetch();
                  }}
                />
              )}
            </>
          )}
        </Async>
      </div>
    </Sheet>
  );
}

type Season = PersonalHistory["seasons"][number];
const dates = (s: Season): EnrollmentPeriod => ({
  seasonId: s.id,
  startDate: s.startDate,
  endDate: s.endDate,
});
function Period({
  value,
  seasons,
  change,
  fixed,
}: {
  value: EnrollmentPeriod;
  seasons: Season[];
  change: (p: EnrollmentPeriod) => void;
  fixed?: boolean;
}) {
  const season = seasons.find((s) => s.id === value.seasonId);
  if (!season) return <p>Saison clôturée · {range(value)}</p>;
  return (
    <>
      <Select
        label="Saison"
        disabled={fixed}
        value={value.seasonId}
        onChange={(e) => change(dates(seasons.find((s) => s.id === e.target.value)!))}
      >
        {seasons.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </Select>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label="Premier jour"
          required
          min={season.startDate}
          max={season.endDate}
          value={value.startDate}
          onChange={(e) => change({ ...value, startDate: e.target.value })}
        />
        <Input
          type="date"
          label="Dernier jour inclus"
          required
          min={value.startDate || season.startDate}
          max={season.endDate}
          value={value.endDate}
          onChange={(e) => change({ ...value, endDate: e.target.value })}
        />
      </div>
    </>
  );
}
/** The weekdays this swimmer comes on. Nothing chosen = every session of the group. */
function Days({
  label,
  trained,
  value,
  change,
}: {
  label: string;
  trained: number[];
  value: EnrollmentPeriod;
  change: (p: EnrollmentPeriod) => void;
}) {
  const days = value.days ?? [];
  const offered = trained.length
    ? WEEK.filter((d) => trained.includes(d) || days.includes(d))
    : WEEK;
  const toggle = (d: number) => {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort();
    change({ ...value, days: next.length ? next : null });
  };
  return (
    <div role="group" aria-label={"Jours · " + label} className="space-y-2">
      <p className="font-semibold">Jours dans {label}</p>
      <div className="flex flex-wrap gap-2">
        {offered.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={days.includes(d)}
            className={cn(
              "min-h-11 rounded-xl border-2 px-3 font-semibold capitalize",
              days.includes(d) ? "border-brand bg-brand text-on-brand" : "border-line bg-surface",
            )}
            onClick={() => toggle(d)}
          >
            {daysLabel([d]).slice(3)}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted">
        {days.length
          ? `Dans l’appel ${daysLabel(days)} seulement.`
          : "Aucun jour choisi : dans tous les appels du groupe."}
      </p>
    </div>
  );
}
function Edit({
  data,
  swimmer,
  adding,
  done,
}: {
  data: PersonalHistory;
  swimmer: Swimmer;
  adding: boolean;
  done: () => void;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [period, change] = useState(data.period ?? dates(data.seasons[0]!));
  const [extra, enable] = useState(adding);
  const [second, adjust] = useState(() => {
    const p = dates(data.seasons[0]!);
    const today = toParisDate(new Date().toISOString());
    // From today: past roll calls of the other group must not wait for this swimmer.
    return today > p.startDate && today <= p.endDate ? { ...p, startDate: today } : p;
  });
  const [groupId, choose] = useState("");
  const [other, link] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const matches = data.candidates.filter((c) => c.groupId === groupId);
  const candidate = matches.find((c) => c.id === other);
  const closed = !data.seasons.some((s) => s.id === period.seasonId);
  const [detach, ask] = useState(false);
  const trained = (id: string) => data.groups.find((g) => g.id === id)?.days ?? [];
  const own = data.memberships.find((m) => m.id === swimmer.id)?.group ?? "Son groupe";
  // Without this, the swimmer is awaited twice that day.
  const twice =
    groupId === swimmer.groupId || candidate?.period
      ? []
      : (period.days ?? trained(swimmer.groupId)).filter((d) =>
          (second.days ?? trained(groupId)).includes(d),
        );
  async function separate() {
    wait(true);
    warn("");
    try {
      await api("/api/swimmers/" + swimmer.id + "/separate", {
        syncOwner: user?.id,
        body: { updatedAt: data.updatedAt, confirm: "SEPARER" },
      });
      void syncNow(true);
      void qc.invalidateQueries({ queryKey: ["admin"] });
      done();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Séparation impossible.");
    } finally {
      wait(false);
    }
  }
  async function save() {
    if (busy) return;
    wait(true);
    warn("");
    try {
      const body: EnrollmentWrite = {
        updatedAt: data.updatedAt,
        period,
        extra: extra
          ? {
              groupId,
              period: candidate?.period ?? second,
              existing: candidate
                ? {
                    id: candidate.id,
                    updatedAt: candidate.updatedAt,
                    ...(candidate.period && { keepPeriod: true as const }),
                  }
                : undefined,
            }
          : undefined,
      };
      await api("/api/swimmers/" + swimmer.id + "/enrollments", { body, syncOwner: user?.id });
      enable(false);
      link("");
      choose("");
      void syncNow(true);
      void qc.invalidateQueries({ queryKey: ["admin"] });
      done();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally {
      wait(false);
    }
  }
  return (
    <details open={adding} className="border-t border-line pt-3">
      <summary className="cursor-pointer font-bold min-h-11">Gérer les inscriptions</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={busy} className="space-y-3 min-w-0">
          <h4 className="font-semibold">Période de la fiche ouverte</h4>
          <p className="text-sm">
            Vérifie les dates avant de valider. Les inscriptions datées limitent les appels à leur
            période. Pour un transfert, fixe le dernier jour dans ce groupe puis ajoute la nouvelle
            période.
          </p>
          <Period value={period} seasons={data.seasons} change={change} fixed={!!data.period} />
          {!closed && (
            <Days label={own} trained={trained(swimmer.groupId)} value={period} change={change} />
          )}
          <label className="flex items-center gap-3 min-h-11">
            <input
              className="size-5 shrink-0"
              type="checkbox"
              checked={extra}
              onChange={(e) => enable(e.target.checked)}
            />
            Ajouter une inscription ou un autre groupe
          </label>
          {extra && (
            <div className="space-y-3 border-l-4 border-brand pl-3">
              <Select
                label="Groupe de destination"
                required
                value={groupId}
                onChange={(e) => {
                  choose(e.target.value);
                  link("");
                }}
              >
                <option value="">Choisir un groupe</option>
                {data.groups.map((g) => (
                  <option value={g.id} key={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
              {candidate?.period ? (
                <p className="font-semibold">Dates conservées · {range(candidate.period)}</p>
              ) : (
                <>
                  <Period value={second} seasons={data.seasons} change={adjust} />
                  {groupId && (
                    <Days
                      label={data.groups.find((g) => g.id === groupId)?.name ?? ""}
                      trained={trained(groupId)}
                      value={second}
                      change={adjust}
                    />
                  )}
                </>
              )}
              {twice.length > 0 && (
                <p className="text-sm font-medium text-warn">
                  Attendu dans les deux groupes {daysLabel(twice)}. Si ce n’est pas voulu, choisis
                  aussi ses jours dans {own}, plus haut.
                </p>
              )}
              {matches.length > 0 && (
                <Select
                  label="Fiches de même nom à vérifier"
                  required
                  value={other}
                  onChange={(e) => link(e.target.value)}
                >
                  <option value="">Choisir après vérification</option>
                  <option value="new">Créer une nouvelle fiche dans le groupe</option>
                  {matches.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.year ?? "Année inconnue"} · {c.id.slice(-6)}
                      {c.period ? " · " + range(c.period) : " · Dates à confirmer"}
                    </option>
                  ))}
                </Select>
              )}
              {candidate && (
                <label key={candidate.id} className="flex gap-2">
                  <input type="checkbox" className="size-5 shrink-0" required />
                  Je confirme que ces deux fiches désignent la même personne. Les données d’identité
                  seront partagées. Les notes resteront propres au groupe.
                </label>
              )}
              {groupId && groupId !== swimmer.groupId && (
                <p className="text-sm">
                  Les coachs de destination verront ce membre dans leur groupe. Les périodes peuvent
                  se chevaucher entre groupes différents.
                </p>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          <Button type="submit" loading={busy} disabled={closed && !extra}>
            Enregistrer les inscriptions
          </Button>
        </fieldset>
      </form>
      {!closed && data.memberships.length > 1 && (
        <div className="space-y-2 mt-4 border-t border-line pt-3">
          <Button variant="secondary" disabled={busy} onClick={() => ask(!detach)}>
            {detach ? "Annuler la séparation" : "Séparer cette fiche"}
          </Button>
          {detach && (
            <>
              <p>
                Cette fiche gardera ses dates et ses pointages mais deviendra indépendante. Vérifie
                ensuite les noms et naissances de chaque fiche. Les anciennes valeurs ne sont pas
                rétablies.
              </p>
              <Button variant="danger" loading={busy} onClick={() => void separate()}>
                Confirmer la séparation
              </Button>
            </>
          )}
        </div>
      )}
    </details>
  );
}
