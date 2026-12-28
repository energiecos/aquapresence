import { Windows } from "../../components/ui/WeeklyHours";
import { WeeklyGrid, Metrics, PinnedRows, type Comparison } from "./WeeklyGrid";
import { SupervisionPanel } from "./Supervision";
import { PlanLibrary, WithdrawalSummary, checkReferences } from "./PlanLibrary";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  dayFr,
  planInput,
  addDays,
  type PlannerInfo,
  type Proposal,
  type Forecast,
} from "@aquapresence/shared";
import { api } from "../../lib/api";
import { saveBlob } from "../../lib/download";
import { syncNow } from "../../db/sync";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Async, CheckRow } from "./ui";

const url = "/api/admin/planner";
const days = ["", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const field = "mt-1 block w-full min-w-0 rounded-xl bg-surface border border-line p-2 min-h-11";
const presets = {
  Débutant: [1, 45, "19:00"],
  Loisir: [1, 60, "22:00"],
  Confirmé: [2, 75, "21:00"],
  Compétition: [3, 90, "22:00"],
} as const;
type Team = Proposal["teams"][number];
function range(info: PlannerInfo, id: string) {
  const season = info.seasons.find((s) => s.id === id)!;
  const from = season.startDate > info.tomorrow ? season.startDate : info.tomorrow;
  return {
    seasonId: id,
    from,
    to: season.endDate > addDays(from, 365) ? addDays(from, 365) : season.endDate,
  };
}
export function PlannerPage() {
  const q = useQuery({
    queryKey: ["admin", "planner"],
    queryFn: () => api<PlannerInfo>(url),
    retry: false,
    networkMode: "always",
  });
  return (
    <>
      <h2 className="text-2xl font-bold mb-2">Planning prévisionnel</h2>
      <p className="text-muted mb-5">
        Prépare les entraînements de la saison. Par défaut, le calcul conserve les séances et
        créneaux existants.
      </p>
      <SupervisionPanel />
      <Async q={q}>
        {(info) =>
          info.seasons.length ? (
            <Editor info={info} />
          ) : (
            <Card>Crée une saison avec des dates futures dans Saisons.</Card>
          )
        }
      </Async>
    </>
  );
}
function Editor({ info }: { info: PlannerInfo }) {
  const qc = useQueryClient();
  const [p, set] = useState<Proposal>(() => ({
    ...range(info, info.seasons[0]!.id),
    capacity: 30,
    location: "Piscine municipale",
    open: [{ day: 1, start: "17:00", end: "21:00" }],
    teams: [],
    coaches: [],
  }));
  const [title, setTitle] = useState("");
  const [replace, selectBatch] = useState("");
  const [importId, resetLibrary] = useState(0);
  function change(id: string) {
    selectBatch(id);
    show(undefined);
    approve(false);
    done(0);
    warn("");
  }
  const [comparisons, compare] = useState<Comparison[]>([]);
  const [result, show] = useState<Forecast>();
  const [confirm, approve] = useState(false);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [published, done] = useState(0);
  function update(patch: Partial<Proposal>) {
    if (patch.seasonId && patch.seasonId !== p.seasonId) selectBatch("");
    set({ ...p, ...patch });
    show(undefined);
    approve(false);
    warn("");
    done(0);
  }
  async function send(publish: boolean) {
    if (!planInput.safeParse(p).success) {
      warn(
        "Vérifie les plages, les effectifs, les âges et le nombre de créneaux fixes. Sélectionne au moins un groupe et une ouverture.",
      );
      return;
    }
    wait(true);
    warn("");
    done(0);
    try {
      if (publish && result && confirm) {
        const response = await api<{ created: number }>(url + "/publish", {
          body: {
            proposal: p,
            token: result.token,
            replace: replace || undefined,
            title: title.trim() || undefined,
          },
        });
        selectBatch("");
        done(response.created);
        show(undefined);
        approve(false);
        void qc.invalidateQueries();
        void syncNow(true);
      } else {
        show(
          await api<Forecast>(url + "/preview" + (replace ? "?replace=" + replace : ""), {
            body: p,
          }),
        );
        approve(false);
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : "Calcul impossible.");
      show(undefined);
      approve(false);
    } finally {
      wait(false);
    }
  }
  const coach = (id: string) => info.coaches.find((c) => c.id === id)?.displayName ?? "Inactif";
  const total = result?.rows.reduce((n, r) => n + r.dates.length, 0) ?? 0;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send(false);
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <Card className="space-y-3">
          <h3 className="font-bold text-lg">1 · Saison et piscine</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <label>
              Saison
              <select
                className={field}
                value={p.seasonId}
                onChange={(e) => update(range(info, e.target.value))}
              >
                {info.seasons.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Du
              <input
                className={field}
                type="date"
                required
                min={info.tomorrow}
                value={p.from}
                onChange={(e) => update({ from: e.target.value })}
              />
            </label>
            <label>
              Au
              <input
                className={field}
                type="date"
                required
                min={p.from}
                value={p.to}
                onChange={(e) => update({ to: e.target.value })}
              />
            </label>
            <label className="sm:col-span-2">
              Lieu exact des fermetures
              <input
                className={field}
                required
                maxLength={100}
                list="known-venues"
                value={p.location}
                onChange={(e) => update({ location: e.target.value })}
              />
              <datalist id="known-venues">
                {info.venueNames?.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
            <label>
              Capacité simultanée
              <input
                className={field}
                type="number"
                min={1}
                max={2000}
                required
                value={p.capacity || ""}
                onChange={(e) => update({ capacity: +e.target.value })}
              />
            </label>
          </div>
          <p className="text-muted">Ouvertures hebdomadaires, hors fermetures enregistrées.</p>
          <Windows items={p.open} change={(open) => update({ open })} />
        </Card>
        <PlanLibrary
          key={p.seasonId + importId}
          p={p}
          info={info}
          load={update}
          replace={replace}
          change={change}
          wait={wait}
        />
        <Card className="space-y-3">
          <h3 className="text-lg font-bold">2 · Besoins par groupe</h3>
          <p className="text-sm text-muted">
            Le niveau propose une fréquence, une durée et une heure limite modifiables. L’âge est
            calculé par année de naissance au cours de l’année de début de saison. Laisse 0 à 120
            pour accepter les âges inconnus.
          </p>
          {!info.groups.length && <p>Crée des groupes et désigne leurs titulaires.</p>}
          {info.groups.map((g) => {
            const t = p.teams.find((x) => x.id === g.id);
            const patch = (v: Partial<Team>) =>
              update({ teams: p.teams.map((x) => (x.id === g.id ? { ...x, ...v } : x)) });
            return (
              <div key={g.id} className="border-t border-line pt-2">
                <CheckRow
                  label={
                    <>
                      <strong>{g.name}</strong> · {g.size} inscrits · {g.existing} créneaux
                      existants
                    </>
                  }
                  checked={!!t}
                  onChange={(yes) =>
                    update({
                      teams: yes
                        ? [
                            ...p.teams,
                            {
                              id: g.id,
                              count: 1,
                              duration: 60,
                              level: "Loisir",
                              size: Math.max(1, g.size),
                              minAge: 0,
                              maxAge: 120,
                              latest: "22:00",
                            },
                          ]
                        : p.teams.filter((x) => x.id !== g.id),
                    })
                  }
                />
                {t && (
                  <>
                    <p className="mb-3 text-muted">
                      {g.team.map(coach).join(" · ") ||
                        "Aucune équipe. Ajoute un titulaire dans Groupes et créneaux."}
                    </p>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      <label>
                        Niveau
                        <select
                          className={field}
                          value={t.level}
                          onChange={(e) => {
                            const level = e.target.value as Team["level"];
                            const [count, duration, latest] = presets[level];
                            patch({ level, count, duration, latest });
                          }}
                        >
                          {Object.keys(presets).map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                      {(
                        [
                          ["count", "Ajouts / semaine", 1, 7],
                          ["duration", "Durée (min)", 15, 240],
                          ["size", "Effectif prévu", 1, 500],
                          ["minAge", "Âge min.", 0, 120],
                          ["maxAge", "Âge max.", 0, 120],
                        ] as const
                      ).map(([k, label, min, max]) => (
                        <label key={k}>
                          {label}
                          <input
                            required
                            className={field}
                            type="number"
                            min={min}
                            max={max}
                            value={Number.isNaN(t[k]) ? "" : t[k]}
                            onChange={(e) => patch({ [k]: e.target.valueAsNumber })}
                          />
                        </label>
                      ))}
                      <label>
                        Fin au plus tard
                        <input
                          type="time"
                          required
                          className={field}
                          value={t.latest}
                          onChange={(e) => patch({ latest: e.target.value })}
                        />
                      </label>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </Card>
        <Card className="space-y-3">
          <h3 className="text-lg font-bold">3 · Disponibilités des entraîneurs</h3>
          <p className="text-muted text-sm">
            Le calcul privilégie les préférences et le titulaire dans les disponibilités indiquées.
            Les règles du club déterminent les cumuls possibles.
          </p>
          {!p.teams.length && <p>Sélectionne des groupes pour afficher leurs équipes.</p>}
          {info.coaches
            .filter((c) =>
              info.groups.some((g) => p.teams.some((t) => t.id === g.id) && g.team.includes(c.id)),
            )
            .map((c) => {
              const declaration = info.declarations?.find(
                (d) => d.coachId === c.id && d.seasonId === p.seasonId,
              );
              const settings = p.coaches.find((a) => a.id === c.id) ?? { id: c.id, available: [] };
              const items = settings.available;
              const configure = (patch: Partial<Proposal["coaches"][number]>) =>
                update({
                  coaches: [...p.coaches.filter((a) => a.id !== c.id), { ...settings, ...patch }],
                });
              const change = (available: typeof items) => configure({ available });
              return (
                <details key={c.id} className="border-t border-line py-2">
                  <summary className="cursor-pointer font-semibold py-2">
                    {c.displayName} · {items.length} plage(s)
                  </summary>
                  {declaration?.available && (
                    <div className="space-y-2 rounded-lg border border-line p-3">
                      <strong>Déclaration du coach</strong>
                      <p>
                        {declaration.available.length
                          ? declaration.available
                              .map((w) => days[w.day] + " " + w.start + " – " + w.end)
                              .join(" · ")
                          : "Aucune disponibilité cette saison"}
                      </p>
                      <p className="text-sm text-muted">
                        Le serveur limite le calcul aux plages déclarées, même après modification
                        des critères.
                      </p>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          configure({
                            available: declaration.available ?? [],
                            preferred: declaration.preferred,
                          })
                        }
                      >
                        Reprendre la déclaration et ses préférences
                      </Button>
                    </div>
                  )}
                  <Button variant="ghost" onClick={() => change(p.open)}>
                    Reprendre les ouvertures
                  </Button>
                  <Windows items={items} change={change} />
                  <div className="my-3 grid gap-2 sm:grid-cols-2">
                    <label>
                      Pause minimale (min)
                      <input
                        type="number"
                        min={0}
                        max={180}
                        className={field}
                        value={settings.pause ?? ""}
                        onChange={(e) =>
                          configure({ pause: e.target.value ? Number(e.target.value) : undefined })
                        }
                      />
                    </label>
                    <label>
                      Maximum par jour (min)
                      <input
                        type="number"
                        min={15}
                        max={1440}
                        className={field}
                        value={settings.dailyMax ?? ""}
                        onChange={(e) =>
                          configure({
                            dailyMax: e.target.value ? Number(e.target.value) : undefined,
                          })
                        }
                      />
                    </label>
                  </div>
                  <details>
                    <summary className="cursor-pointer py-2 font-semibold">
                      Horaires préférés (facultatif)
                    </summary>
                    <Windows
                      items={settings.preferred ?? []}
                      change={(preferred) => configure({ preferred })}
                    />
                  </details>
                </details>
              );
            })}
        </Card>
        <PinnedRows p={p} info={info} change={(teams) => update({ teams })} />
        {comparisons.length > 0 && (
          <Card className="space-y-2">
            <h3 className="font-bold">Comparaison · {comparisons.length} / 3</h3>
            <p className="text-sm text-muted">
              Instantanés de cet écran uniquement. Reprends les critères et recalcule pour vérifier
              les données actuelles. Enregistre le scénario pour le retrouver ultérieurement.
            </p>
            <div className="grid gap-3 lg:grid-cols-3">
              {comparisons.map((item, i) => (
                <div key={i}>
                  <Metrics item={item} />
                  <Button
                    variant="secondary"
                    onClick={() => {
                      update(item.p);
                      selectBatch("");
                      resetLibrary((n) => n + 1);
                    }}
                  >
                    Reprendre les critères
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => compare(comparisons.filter((_, j) => i !== j))}
                  >
                    Retirer
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}
        <div className="flex flex-wrap gap-2 items-center">
          <Button type="submit" loading={busy}>
            Calculer le planning
          </Button>
          <details className="w-full">
            <summary className="cursor-pointer py-3 font-semibold">Options avancées · JSON</summary>
            <Button
              variant="secondary"
              onClick={() => {
                const v = planInput.safeParse(p);
                if (!v.success) {
                  warn(
                    "Complète les critères avant de les enregistrer. Vérifie les horaires, les âges et les groupes.",
                  );
                  return;
                }
                saveBlob(
                  new Blob([JSON.stringify(v.data)], { type: "application/json" }),
                  "planning.json",
                );
              }}
            >
              Enregistrer les critères
            </Button>
            <label className="cursor-pointer font-semibold text-brand p-2">
              Charger les critères
              <input
                className="sr-only"
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    if (file.size > 500000) throw Error();
                    const v = planInput.parse(JSON.parse(await file.text()));
                    checkReferences(info, v);
                    update(v);
                    selectBatch("");
                    resetLibrary((n) => n + 1);
                  } catch (e) {
                    warn(
                      e instanceof Error && e.message.includes("Corrige ces références")
                        ? e.message
                        : "Fichier incomplet ou incompatible. Vérifie les dates, les horaires, les effectifs et les identifiants.",
                    );
                  }
                }}
              />
            </label>
          </details>
        </div>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        {!!published && (
          <Card>
            <p role="status">{published} séances ajoutées. Retrouve-les dans Planning.</p>
          </Card>
        )}
        {result && (
          <Card className="space-y-4">
            <h3 className="text-xl font-bold" role="status">
              {total} séances proposées
            </h3>
            <Metrics
              item={{
                title: "Estimation de la proposition",
                p,
                metrics: result.metrics,
                fixedMissing: result.fixedMissing,
              }}
            />
            <p className="text-sm text-muted">
              Le coût porte sur les minutes ajoutées au planning conservé. Le remplissage compare
              chaque cours à la capacité saisie, pondéré par sa durée. Résultat approché.
            </p>
            <Button
              variant="secondary"
              disabled={comparisons.length >= 3}
              onClick={() =>
                compare([
                  ...comparisons,
                  {
                    title: title.trim() || "Proposition " + (comparisons.length + 1),
                    p,
                    metrics: result.metrics,
                    fixedMissing: result.fixedMissing,
                  },
                ])
              }
            >
              Garder pour comparer
            </Button>
            {!!total && (
              <WeeklyGrid
                key={result.token}
                p={p}
                info={info}
                rows={result.rows}
                change={(teams) => update({ teams })}
              />
            )}
            {result.withdrawal && <WithdrawalSummary preview={result.withdrawal} />}
            {result.warnings.map((w, i) => (
              <p key={i} className="text-danger">
                {w}
              </p>
            ))}
            {!!total && !result.fixedMissing && (
              <>
                <Preview info={info} rows={result.rows} />
                <label className="block">
                  Nom de publication (facultatif)
                  <input
                    className={field}
                    maxLength={100}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Lieu et période par défaut"
                  />
                </label>
                <CheckRow
                  checked={confirm}
                  onChange={approve}
                  label={
                    result.withdrawal
                      ? "J’ai vérifié les retraits, les exceptions et les nouvelles dates. Remplacer la publication sélectionnée."
                      : "J’ai vérifié les dates et les éventuels manques. Ajouter ces séances sans remplacer l’existant."
                  }
                />
                <Button disabled={!confirm} loading={busy} onClick={() => void send(true)}>
                  Publier les {total} séances
                </Button>
              </>
            )}
          </Card>
        )}
      </fieldset>
    </form>
  );
}
function Preview({ info, rows }: { info: PlannerInfo; rows: Forecast["rows"] }) {
  const [group, selectGroup] = useState("");
  const [coach, selectCoach] = useState("");
  const list = rows
    .filter((r) => (!group || r.groupId === group) && (!coach || r.coachId === coach))
    .sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
  const label = (r: (typeof list)[number]) =>
    info.groups.find((g) => g.id === r.groupId)?.name +
    " · " +
    info.coaches.find((c) => c.id === r.coachId)?.displayName;
  const agenda = list
    .flatMap((r) => r.dates.map((date) => ({ date, r })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.r.start.localeCompare(b.r.start));
  const months = [...new Set(agenda.map((x) => x.date.slice(0, 7)))];
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2">
        <select
          className={field}
          aria-label="Filtrer par groupe"
          value={group}
          onChange={(e) => selectGroup(e.target.value)}
        >
          <option value="">Tous les groupes</option>
          {info.groups
            .filter((g) => rows.some((r) => r.groupId === g.id))
            .map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
        </select>
        <select
          className={field}
          aria-label="Filtrer par entraîneur"
          value={coach}
          onChange={(e) => selectCoach(e.target.value)}
        >
          <option value="">Toute l’équipe</option>
          {info.coaches
            .filter((c) => rows.some((r) => r.coachId === c.id))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
              </option>
            ))}
        </select>
      </div>
      <p className="text-sm text-muted">
        Ces filtres changent uniquement l’aperçu. La publication inclut toute la proposition.
      </p>
      {list.map((r) => (
        <div key={r.day + r.groupId} className="border-l-4 border-brand pl-3">
          <strong>
            {days[r.day]} · {r.start} – {r.end}
          </strong>
          <p>{label(r)}</p>
          <p className="text-muted">
            {r.dates.length} séances · {r.skipped} dates écartées pour fermeture ou conflit
          </p>
        </div>
      ))}
      <h4 className="font-bold">Saison · {agenda.length} séances affichées</h4>
      {months.map((m) => {
        const items = agenda.filter((x) => x.date.startsWith(m));
        return (
          <details key={m}>
            <summary className="cursor-pointer capitalize font-semibold">
              {new Date(m + "-01T12:00:00").toLocaleDateString("fr-FR", {
                month: "long",
                year: "numeric",
              })}{" "}
              · {items.length} séances
            </summary>
            {items.map(({ r, date }) => (
              <p key={date + r.groupId} className="py-2 border-b border-line">
                {dayFr(date)} · {r.start}–{r.end} · {label(r)}
              </p>
            ))}
          </details>
        );
      })}
    </>
  );
}
