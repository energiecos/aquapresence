import { SeasonReports } from "./SeasonReports";
import { Watch } from "./Watch";
import { Link, useSearchParams } from "react-router";
import {
  addDays,
  dateSchema,
  idSchema,
  validReportRange,
  statsResponseSchema,
  swimmerStatsResponseSchema,
  toParisDate,
  type SwimmerStat,
} from "@aquapresence/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { useActiveGroups, useCoaches, useHistoryTables } from "../../db/repository";
import { api, ApiError } from "../../lib/api";
import { cn } from "../../lib/cn";
import { useAuth } from "../auth/AuthContext";
import { computeHistory, personalWeeks, weekOf, type Week } from "./compute";
import { PeriodPicker } from "./PeriodPicker";
import { rangeOf, type Period } from "./period";
import { AttendanceReport } from "./AttendanceReport";
import { Matrix, SessionList, SwimmerTable } from "./views";

const LOCAL_DAYS = 30; // the phone keeps J-30 → J+7 (sync.ts); older periods come from the server
const SCOPES = [
  { id: "club", label: "Tout le club" },
  { id: "mine", label: "Mes séances encadrées" },
] as const;
const VIEWS = [
  { id: "sessions", label: "Séances" },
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
  const [scope, setScope] = useState<(typeof SCOPES)[number]["id"]>("club");
  const [params] = useSearchParams();
  const day = dateSchema.safeParse(params.get("day"));
  const group = idSchema.safeParse(params.get("groupId"));
  const [groupId, setGroupId] = useState(group.success ? group.data : "");
  const [coachFilter, setCoachFilter] = useState("");
  const [period, setPeriod] = useState<Period>({
    kind: day.success ? "day" : "month",
    ref: day.success ? day.data : today,
    custom: { from: addDays(today, -30), to: today },
  });
  const [view, setView] = useState<View>("sessions");
  const [threshold, setThreshold] = useState(readThreshold);
  const [selectedId, setSelectedId] = useState("");

  const { from, to } = rangeOf(period);
  const valid = validReportRange({ from, to });
  const coachId = scope === "mine" ? (user?.id ?? "") : coachFilter;
  const isLocal = from >= addDays(today, -LOCAL_DAYS);

  const tables = useHistoryTables(from, to, valid && isLocal);
  const local = useMemo(
    () =>
      tables &&
      computeHistory(tables, {
        from,
        to,
        groupId: groupId || undefined,
        coachId: coachId || undefined,
      }),
    [tables, from, to, groupId, coachId],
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

  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">Historique</h1>
      <Watch />
      <SeasonReports key={user?.id} teamKey={teamKey} />
      {user?.role === "coach" && (
        <p className="mb-4 text-sm text-muted">
          Consultation et export limités aux groupes où tu es titulaire ou remplaçant.
        </p>
      )}
      <div role="tablist" aria-label="Portée" className="mb-4 grid grid-cols-2 gap-2">
        {SCOPES.map((s) => (
          <TabButton key={s.id} active={scope === s.id} onClick={() => setScope(s.id)}>
            {user?.role === "coach" && s.id === "club" ? "Mes groupes" : s.label}
          </TabButton>
        ))}
      </div>

      <Card className="mb-4 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Select label="Groupe" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="">
            {user?.role === "coach" ? "Tous mes groupes" : "Tous les groupes"}
          </option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Select>
        {scope === "club" && (
          <Select
            label="Entraîneur"
            value={coachFilter}
            onChange={(e) => setCoachFilter(e.target.value)}
          >
            <option value="">Tous les entraîneurs</option>
            {coaches.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
              </option>
            ))}
          </Select>
        )}
        <div className="md:col-span-2 xl:col-span-1">
          <PeriodPicker value={period} onChange={setPeriod} />
        </div>
      </Card>

      {valid && (
        <Link
          to={"/exports?" + new URLSearchParams({ from, to, groupId, coachId })}
          className="mb-4 inline-flex min-h-11 items-center font-semibold text-brand"
        >
          Exporter les présences de cette sélection {selected ? "(groupe entier)" : ""} ›
        </Link>
      )}
      {!valid ? null : !isLocal && remote.isError ? (
        <Card role="alert" className="text-danger">
          {offline
            ? "Hors ligne : les périodes de plus de 30 jours demandent une connexion. Choisis une période récente ou reviens en ligne."
            : remote.error.message}
        </Card>
      ) : !weeks ? (
        !isLocal && remote.isPending ? (
          <p className="text-muted">Chargement…</p>
        ) : null
      ) : (
        <div className="space-y-4">
          <Card className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2 md:items-center">
              <div>
                <h2 className="text-xl font-bold">Bilan de présence</h2>
                <p className="text-sm text-muted">
                  Taux calculés sur les appels terminés avec pointages.
                </p>
                {!!provisional && (
                  <p className="text-sm text-warn">
                    {provisional} appel(s) provisoire(s) hors bilan collectif.
                  </p>
                )}
              </div>
              <Select
                label="Suivi de la régularité"
                value={selected?.swimmerId ?? ""}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                <option value="">Bilan collectif</option>
                {swimmers.map((s) => (
                  <option key={s.swimmerId} value={s.swimmerId}>
                    {s.lastName} {s.firstName} · {s.groupName}
                  </option>
                ))}
              </Select>
            </div>
            {selected && !isLocal && personal.isError ? (
              <p role="alert" className="text-danger">
                {personal.error.message}
              </p>
            ) : chartWeeks ? (
              <AttendanceReport weeks={chartWeeks} threshold={threshold} individual={!!selected} />
            ) : (
              <p>Chargement…</p>
            )}
          </Card>

          {!isLocal && (
            <Card className="text-muted">
              Période de plus de 30 jours : chiffres du serveur. La liste des séances et la matrice
              ne sont disponibles que pour les 30 derniers jours.
            </Card>
          )}

          {isLocal ? (
            <div role="tablist" aria-label="Vue" className="grid grid-cols-3 gap-2">
              {VIEWS.map((v) => (
                <TabButton key={v.id} active={view === v.id} onClick={() => setView(v.id)}>
                  {v.label}
                </TabButton>
              ))}
            </div>
          ) : (
            <h2 className="text-xl font-bold">Détail par nageur</h2>
          )}

          <div role={isLocal ? "tabpanel" : undefined}>
            {(!isLocal || view === "swimmers") && (
              <div className="space-y-3">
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
              </div>
            )}
            {view !== "swimmers" &&
              (isLocal && local ? (
                view === "sessions" ? (
                  <SessionList rows={local.rows} today={today} />
                ) : (
                  <Matrix matrix={local.matrix} showGroup={!groupId} />
                )
              ) : null)}
          </div>
        </div>
      )}
    </>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "min-h-12 rounded-xl border-2 px-2 font-semibold",
        active ? "border-brand bg-brand text-on-brand" : "border-line text-fg",
      )}
    >
      {children}
    </button>
  );
}
