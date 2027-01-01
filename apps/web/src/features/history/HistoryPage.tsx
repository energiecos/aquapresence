import { useSearchParams } from "react-router";
import {
  addDays,
  canAccess,
  dateSchema,
  idSchema,
  overviewSchema,
  validReportRange,
  statsResponseSchema,
  swimmerStatsResponseSchema,
  toParisDate,
  type SwimmerStat,
} from "@aquapresence/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Icon } from "../../components/ui/Icon";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { useActiveGroups, useCoaches, useHistoryTables } from "../../db/repository";
import { api, ApiError } from "../../lib/api";
import { useAdminQuery } from "../admin/query";
import { useAuth } from "../auth/AuthContext";
import { ExportSheet } from "../exports/ExportSheet";
import { PageHeader } from "../layout/PageHeader";
import { byGroup, computeHistory, personalWeeks, summarize, weekOf, type Week } from "./compute";
import { PeriodPicker } from "./PeriodPicker";
import { rangeOf, type Period } from "./period";
import { AttendanceReport, pct } from "./AttendanceReport";
import { Matrix, SessionList, SwimmerTable } from "./views";

const LOCAL_DAYS = 30; // the phone keeps J-30 → J+7 (sync.ts); older periods come from the server
const VIEWS = [
  { id: "sessions", label: "Liste" },
  { id: "matrix", label: "Matrice" },
  { id: "swimmers", label: "Nageurs" },
] as const;
type View = (typeof VIEWS)[number]["id"];

const THRESHOLD_KEY = "aq.alertThreshold";
const readThreshold = () => {
  try {
    const n = Number(localStorage.getItem(THRESHOLD_KEY));
    return Number.isFinite(n) && n > 0 && n <= 100 ? n : 50;
  } catch {
    return 50;
  }
};

type Remote = { provisional: number; weeks: Week[]; swimmers: SwimmerStat[] };

/** Periods older than the phone's window: aggregates from the server (online only). */
function useRemote(
  from: string,
  to: string,
  groupId: string,
  coachId: string,
  enabled: boolean,
  teamKey: string,
) {
  return useQuery({
    queryKey: ["history", teamKey, from, to, groupId, coachId],
    gcTime: 0,
    enabled,
    retry: false,
    networkMode: "always", // offline must fail fast with a clear message, not stay paused
    queryFn: async ({ signal }): Promise<Remote> => {
      const q = (extra: Record<string, string>) =>
        new URLSearchParams({
          from,
          to,
          ...(groupId && { groupId }),
          ...(coachId && { coachId }),
          ...extra,
        }).toString();
      const stats = await api(`/api/stats?${q({ granularity: "week" })}`, {
        signal,
        schema: statsResponseSchema,
      });
      const swimmers = (
        await api(`/api/stats/swimmers?${q({})}`, { signal, schema: swimmerStatsResponseSchema })
      ).swimmers;
      return { provisional: stats.provisional ?? 0, weeks: stats.buckets.map(weekOf), swimmers };
    },
  });
}

export function HistoryPage() {
  const [query] = useSearchParams();
  return <HistoryContent key={query.toString()} />;
}
function HistoryContent() {
  const { user } = useAuth();
  const today = toParisDate(new Date().toISOString());
  const groups = useActiveGroups();
  const coaches = useCoaches();
  const club = canAccess(user, "club");
  const [own, setOwn] = useState(false); // only the sessions this account ran
  const [exporting, setExporting] = useState(false);
  const [params] = useSearchParams();
  const day = dateSchema.safeParse(params.get("day"));
  const group = idSchema.safeParse(params.get("groupId"));
  const [groupId, setGroupId] = useState(group.success ? group.data : "");
  const [coachFilter, setCoachFilter] = useState("");
  const [period, setPeriod] = useState<Period>({
    kind: day.success ? "day" : "season",
    ref: day.success ? day.data : today,
    custom: { from: addDays(today, -30), to: today },
  });
  const [view, setView] = useState<View>("sessions");
  const [threshold, setThreshold] = useState(readThreshold);
  const [selectedId, setSelectedId] = useState("");

  const { from, to } = rangeOf(period);
  const valid = validReportRange({ from, to });
  const coachId = own ? (user?.id ?? "") : coachFilter;
  const isLocal = from >= addDays(today, -LOCAL_DAYS);

  // The device only holds the last days: an older period still lists those it covers.
  const listFrom = isLocal ? from : addDays(today, -LOCAL_DAYS);
  const listed = valid && to >= listFrom;
  const tables = useHistoryTables(listFrom, to, listed);
  const local = useMemo(
    () =>
      tables &&
      computeHistory(tables, {
        from: listFrom,
        to,
        groupId: groupId || undefined,
        coachId: coachId || undefined,
      }),
    [tables, listFrom, to, groupId, coachId],
  );
  const teamKey = [user?.id, user?.role, ...groups.map((g) => g.id)].join("|");
  const remote = useRemote(from, to, groupId, coachId, valid && !isLocal, teamKey);

  const provisional = isLocal
    ? local?.rows.filter((r) => r.status === "planned" && r.marked > 0).length
    : remote.data?.provisional;
  const weeks = isLocal ? local?.weeks : remote.data?.weeks;
  const swimmers = (isLocal ? local?.swimmers : remote.data?.swimmers) ?? [];
  const selected = swimmers.find((s) => s.swimmerId === selectedId);
  const personal = useQuery({
    queryKey: [
      "history",
      "individual",
      teamKey,
      from,
      to,
      selected?.groupId,
      coachId,
      selected?.swimmerId,
    ],
    enabled: valid && !isLocal && !!selected && !remote.isError,
    gcTime: 0,
    retry: false,
    networkMode: "always",
    queryFn: async ({ signal }) => {
      const q = new URLSearchParams({
        from,
        to,
        groupId: selected!.groupId,
        ...(coachId && { coachId }),
        swimmerId: selected!.swimmerId,
        granularity: "week",
      });
      return (await api("/api/stats?" + q, { signal, schema: statsResponseSchema })).buckets.map(
        weekOf,
      );
    },
  });
  const chartWeeks = selected
    ? isLocal && local
      ? personalWeeks(local.matrix, selected)
      : personal.data
    : weeks;
  const offline = remote.error instanceof ApiError && remote.error.is("NETWORK");

  const changeThreshold = (v: string) => {
    const n = Math.min(100, Math.max(1, Math.round(Number(v)) || 1));
    setThreshold(n);
    try {
      localStorage.setItem(THRESHOLD_KEY, String(n));
    } catch {
      /* use the current value in memory */
    }
  };

  const { rate, sessions: calls } = summarize(weeks ?? []);
  const board = useAdminQuery(["overview"], "/overview", overviewSchema, club);
  const teams = byGroup(swimmers);

  return (
    <>
      <PageHeader>
        <Button
          variant="secondary"
          className="max-sm:min-h-11 max-sm:px-3 max-sm:text-sm"
          onClick={() => setExporting(true)}
        >
          <Icon name="download" /> Exporter
        </Button>
      </PageHeader>
      <div className="mb-4 space-y-2 lg:flex lg:flex-wrap lg:items-center lg:gap-2 lg:space-y-0">
        <div className="flex flex-wrap items-center gap-2">
          <PeriodPicker value={period} onChange={setPeriod} />
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:px-0">
          <select
            className="chip max-w-full"
            aria-label="Groupe"
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
          >
            <option value="">{club ? "Tous les groupes" : "Tous mes groupes"}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          {!own && (
            <select
              className="chip max-w-full"
              aria-label="Entraîneur"
              value={coachFilter}
              onChange={(e) => setCoachFilter(e.target.value)}
            >
              <option value="">Tous les entraîneurs</option>
              {coaches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="chip" aria-pressed={own} onClick={() => setOwn(!own)}>
            Mes séances encadrées
          </button>
        </div>
      </div>

      {!valid ? null : !isLocal && remote.isError ? (
        <Card role="alert" className="space-y-3">
          <p className="font-medium text-danger">
            {offline
              ? "Hors ligne : les périodes de plus de 30 jours demandent une connexion."
              : remote.error.message}
          </p>
          <Button
            variant="secondary"
            onClick={() =>
              setPeriod({
                ...period,
                kind: "custom",
                custom: { from: addDays(today, -LOCAL_DAYS), to: today },
              })
            }
          >
            Voir les 30 derniers jours
          </Button>
        </Card>
      ) : !weeks ? (
        !isLocal && remote.isPending ? (
          <p className="text-muted">Chargement…</p>
        ) : null
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            <Card className="space-y-4">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h2 className="text-sm text-muted">Taux de présence</h2>
                  <p className="text-4xl font-bold tabular-nums">{pct(rate)}</p>
                </div>
                <p className="text-right text-sm text-muted">
                  {calls} appel{calls > 1 ? "s" : ""} terminé{calls > 1 ? "s" : ""}
                  {!!provisional && (
                    <span className="block text-warn">{provisional} en cours, non compté(s)</span>
                  )}
                </p>
              </div>
              {teams.length > 1 && (
                <ul className="space-y-2" aria-label="Taux par groupe">
                  {teams.map((g) => (
                    <li key={g.id} className="flex items-center gap-3">
                      <button
                        type="button"
                        className="min-h-8 min-w-0 flex-1 truncate text-left font-medium hover:text-brand"
                        onClick={() => setGroupId(g.id)}
                      >
                        {g.name}
                      </button>
                      <span className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-soft sm:w-40">
                        <span
                          className="block h-full bg-brand"
                          style={{ width: `${g.rate * 100}%` }}
                        />
                      </span>
                      <span className="w-12 shrink-0 text-right font-semibold tabular-nums">
                        {pct(g.rate)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-sm text-muted">
                Appels terminés avec pointages. Les retards comptent comme présences.
              </p>
            </Card>
            <Card className="space-y-4">
              <Select
                label="Régularité"
                value={selected?.swimmerId ?? ""}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                <option value="">Tous ensemble</option>
                {swimmers.map((s) => (
                  <option key={s.swimmerId} value={s.swimmerId}>
                    {s.lastName} {s.firstName} · {s.groupName}
                  </option>
                ))}
              </Select>
              {selected && !isLocal && personal.isError ? (
                <p role="alert" className="text-danger">
                  {personal.error.message}
                </p>
              ) : chartWeeks ? (
                <AttendanceReport
                  weeks={chartWeeks}
                  threshold={threshold}
                  individual={!!selected}
                />
              ) : (
                <p>Chargement…</p>
              )}
            </Card>
          </div>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">{view === "swimmers" ? "Nageurs" : "Séances"}</h2>
              <div role="group" aria-label="Affichage du détail" className="segments">
                {VIEWS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={view === v.id}
                    onClick={() => setView(v.id)}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
            {view === "swimmers" ? (
              <>
                <div className="max-w-48">
                  <Input
                    label="Seuil d'alerte (%)"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100}
                    value={threshold}
                    onChange={(e) => changeThreshold(e.target.value)}
                  />
                </div>
                <SwimmerTable swimmers={swimmers} threshold={threshold} showGroup={!groupId} />
              </>
            ) : (
              <>
                {!isLocal && (
                  <p className="text-sm text-muted">
                    Le détail des séances couvre les 30 derniers jours, conservés sur cet appareil.
                  </p>
                )}
                {!listed || !local ? null : view === "sessions" ? (
                  <SessionList rows={local.rows} today={today} />
                ) : (
                  <Matrix matrix={local.matrix} showGroup={!groupId} />
                )}
              </>
            )}
          </section>

          {!!board.data?.coaches.length && (
            <details>
              <summary className="cursor-pointer py-2 text-lg font-bold">
                Séances encadrées par entraîneur · saison {board.data.season?.label}
              </summary>
              <ul className="list mt-2">
                {board.data.coaches.map((c) => (
                  <li key={c.coachId} className="line justify-between">
                    <span className="font-semibold">{c.displayName}</span>
                    <span className="text-sm text-muted">
                      {c.sessions} séance(s) · {c.rollCallsDone} appel(s) fait(s)
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {exporting && (
        <ExportSheet
          groupId={groupId}
          coachId={coachId}
          period={period}
          onClose={() => setExporting(false)}
        />
      )}
    </>
  );
}
