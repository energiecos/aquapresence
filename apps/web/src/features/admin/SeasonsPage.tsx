import { Intake } from "./Intake";
import {
  dayFr,
  addDays,
  archivesResponseSchema,
  closeSeasonResponseSchema,
  seasonOf,
  seasonsResponseSchema,
  toParisDate,
  type Season,
} from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { apiFile } from "../../lib/api";
import { canShareFile, saveBlob, shareFile } from "../../lib/download";
import { isIos, isStandalone } from "../../lib/install";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, ErrorNote } from "./ui";

const STATUS = {
  active: ["Active", "ok"],
  planned: ["Planifiée", "neutral"],
  closed: ["Clôturée", "warn"],
} as const;

function SeasonSheet({
  seasons,
  open,
  onClose,
}: {
  seasons: Season[];
  open: boolean;
  onClose(): void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Nouvelle saison">
      {open && <SeasonForm seasons={seasons} onClose={onClose} />}
    </Sheet>
  );
}

function SeasonForm({ seasons, onClose }: { seasons: Season[]; onClose(): void }) {
  const create = useAdminWrite("POST");
  // default: the sports season (1 Sept → 31 Aug) following the last one, or the current one
  const last = seasons
    .map((s) => s.endDate)
    .sort()
    .at(-1);
  const suggested = seasonOf(last ? addDays(last, 1) : toParisDate(new Date().toISOString()));
  const [label, setLabel] = useState(suggested.label);
  const [startDate, setStart] = useState(suggested.from);
  const [endDate, setEnd] = useState(suggested.to);

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(
      { path: "/seasons", body: { label, startDate, endDate } },
      { onSuccess: onClose },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Input label="Nom" value={label} onChange={(e) => setLabel(e.target.value)} required />
      <Input
        label="Début"
        type="date"
        value={startDate}
        onChange={(e) => setStart(e.target.value)}
        required
      />
      <Input
        label="Fin"
        type="date"
        value={endDate}
        onChange={(e) => setEnd(e.target.value)}
        required
      />
      <ErrorNote error={create.error} />
      <div className="grid gap-3">
        <Button type="submit" loading={create.isPending}>
          Créer
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

type Closed = ReturnType<typeof closeSeasonResponseSchema.parse>;

function ReopenForm({
  season,
  active,
  onClose,
}: {
  season: Season;
  active?: Season;
  onClose(): void;
}) {
  const write = useAdminWrite("POST");
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-4">
      <p>
        <strong>{season.label}</strong> redeviendra active. Les entraîneurs retrouveront leurs
        droits habituels sur les séances.
      </p>
      {active && (
        <p>
          <strong>{active.label}</strong> repassera en « Planifiée ». La génération automatique de
          ses séances sera suspendue.
        </p>
      )}
      <p>
        Les archives existantes seront conservées. Clôture à nouveau la saison après correction pour
        générer une nouvelle archive.
      </p>
      <Input
        label="Motif de réouverture"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={250}
        required
      />
      <ErrorNote error={write.error} />
      <div className="grid gap-3">
        <Button
          disabled={!reason.trim()}
          loading={write.isPending}
          onClick={() =>
            write.mutate(
              {
                path: "/seasons/" + season.id + "/reopen",
                body: { activeId: active?.id ?? null, closedAt: season.closedAt, reason },
              },
              { onSuccess: onClose },
            )
          }
        >
          Confirmer la réouverture
        </Button>
        <Button variant="secondary" disabled={write.isPending} onClick={onClose}>
          Annuler
        </Button>
      </div>
    </div>
  );
}
function CloseSheet({
  season,
  onClose,
  onClosed,
}: {
  season: Season | null;
  onClose(): void;
  onClosed(r: Closed): void;
}) {
  return (
    <Sheet open={!!season} onClose={onClose} title="Clôturer la saison">
      {season && (
        <CloseForm key={season.id} season={season} onClose={onClose} onClosed={onClosed} />
      )}
    </Sheet>
  );
}

function CloseForm({
  season,
  onClose,
  onClosed,
}: {
  season: Season;
  onClose(): void;
  onClosed(r: Closed): void;
}) {
  const close = useAdminWrite("POST", closeSeasonResponseSchema);
  const [typed, setTyped] = useState("");
  return (
    <div className="space-y-4">
      <p>
        La saison <strong>{season.label}</strong> passera en <strong>lecture seule</strong>{" "}
        (séances, affectations, présences) et ses archives seront générées sur le serveur. La saison
        suivante sera activée. La rentrée validée sera appliquée. Un brouillon en attente bloque la
        clôture. Un administrateur pourra rouvrir cette saison avec un motif.
      </p>
      <Input
        label={`Tape « ${season.label} » pour confirmer`}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoCapitalize="none"
        autoCorrect="off"
      />
      <ErrorNote error={close.error} />
      <div className="grid gap-3">
        <Button
          variant="danger"
          disabled={typed.trim() !== season.label}
          loading={close.isPending}
          onClick={() =>
            close.mutate(
              { path: `/seasons/${season.id}/close` },
              {
                onSuccess: (r) => {
                  onClosed(r);
                  onClose();
                },
              },
            )
          }
        >
          Confirmer la clôture
        </Button>
        <Button variant="secondary" disabled={close.isPending} onClick={onClose}>
          Annuler
        </Button>
      </div>
    </div>
  );
}

function Archives() {
  const q = useAdminQuery(["archives"], "/archives", archivesResponseSchema);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<{ blob: Blob; name: string } | null>(null);

  async function download(season: string, name: string) {
    setBusy(`${season}/${name}`);
    setError(null);
    setFile(null);
    try {
      const f = await apiFile(
        `/api/admin/archives/${encodeURIComponent(season)}/${encodeURIComponent(name)}`,
      );
      setFile(f);
      // an installed iOS app handles <a download> badly: « Partager » below is a fresh tap
      if (!(isIos() && isStandalone())) saveBlob(f.blob, f.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Téléchargement impossible.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Archives</h2>
      <Async q={q}>
        {({ archives }) => (
          <>
            {!archives.length && (
              <Card className="text-muted">
                Aucune archive : elles sont créées à la clôture d'une saison.
              </Card>
            )}
            {archives.map((a) => (
              <Card key={a.season} className="space-y-2">
                <p className="font-semibold">{a.season}</p>
                <ul className="divide-y divide-line/60">
                  {a.files.map((f) => (
                    <li key={f.name} className="flex items-center justify-between gap-3 py-1">
                      <span className="min-w-0 break-all">
                        {f.name}
                        <span className="block text-sm text-muted">
                          {Math.max(1, Math.round(f.size / 1024))} Ko
                        </span>
                      </span>
                      <Button
                        variant="secondary"
                        loading={busy === `${a.season}/${f.name}`}
                        disabled={busy !== null}
                        onClick={() => void download(a.season, f.name)}
                      >
                        Télécharger
                      </Button>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </>
        )}
      </Async>
      {error && (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      )}
      {file && (
        <Card className="space-y-3">
          <p className="font-semibold break-all">Fichier prêt : {file.name}</p>
          <div className="grid gap-2">
            <Button variant="secondary" onClick={() => saveBlob(file.blob, file.name)}>
              Enregistrer
            </Button>
            {canShareFile(file.blob, file.name) && (
              <Button
                variant="secondary"
                onClick={() =>
                  shareFile(file.blob, file.name).catch(() => setError("Partage impossible."))
                }
              >
                Partager
              </Button>
            )}
          </div>
        </Card>
      )}
    </section>
  );
}

export function SeasonsPage() {
  const q = useAdminQuery(["seasons"], "/seasons", seasonsResponseSchema);
  const activate = useAdminWrite("POST");
  const [intake, setIntake] = useState(false);
  const [creating, setCreating] = useState(false);
  const [reopening, setReopening] = useState<{ season: Season; active?: Season } | null>(null);
  const [closing, setClosing] = useState<Season | null>(null);
  const [closed, setClosed] = useState<Closed | null>(null);
  if (intake)
    return (
      <div className="space-y-4">
        <Intake back={() => setIntake(false)} />
      </div>
    );

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Saisons</h2>
          <Button onClick={() => setCreating(true)}>Nouvelle</Button>
        </div>
        <ErrorNote error={activate.error} />
        {closed && (
          <Card className="space-y-2 border-ok">
            <p className="font-semibold">Saison {closed.season.label} clôturée.</p>
            <p>
              {closed.archive.files.length} fichier(s) d'archive généré(s). Saison{" "}
              {closed.nextSeason.label} {closed.nextSeasonCreated ? "créée et activée" : "activée"}.
            </p>
            <Button variant="ghost" onClick={() => setClosed(null)}>
              Fermer
            </Button>
          </Card>
        )}
        <Async q={q}>
          {({ seasons }) => {
            const hasActive = seasons.some((s) => s.status === "active");
            return (
              <>
                {!hasActive && (
                  <Card className="border-warn">
                    Aucune saison active : aucune séance n'est générée. Active ou crée une saison.
                  </Card>
                )}
                {hasActive &&
                  (seasons.some(
                    (s) =>
                      s.status === "planned" &&
                      s.startDate > seasons.find((x) => x.status === "active")!.endDate,
                  ) ? (
                    <Button variant="secondary" onClick={() => setIntake(true)}>
                      Préparer la rentrée
                    </Button>
                  ) : (
                    <p className="text-muted">Crée la saison suivante pour préparer la rentrée.</p>
                  ))}
                <ul className="space-y-3">
                  {[...seasons].reverse().map((s) => (
                    <li key={s.id}>
                      <Card className="space-y-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold">{s.label}</p>
                            <p className="text-muted">
                              {dayFr(s.startDate)} → {dayFr(s.endDate)}
                            </p>
                          </div>
                          <Badge tone={STATUS[s.status][1]}>{STATUS[s.status][0]}</Badge>
                        </div>
                        {s.status === "active" && (
                          <Button variant="danger" className="w-full" onClick={() => setClosing(s)}>
                            Clôturer…
                          </Button>
                        )}
                        {s.status === "closed" && (
                          <Button
                            variant="secondary"
                            className="w-full"
                            onClick={() =>
                              setReopening({
                                season: s,
                                active: seasons.find((x) => x.status === "active"),
                              })
                            }
                          >
                            Rouvrir la saison
                          </Button>
                        )}
                        {s.status === "planned" && (
                          <Button
                            variant="secondary"
                            className="w-full"
                            disabled={hasActive}
                            loading={activate.isPending}
                            onClick={() => activate.mutate({ path: `/seasons/${s.id}/activate` })}
                          >
                            {hasActive ? "Activer (clôture d'abord la saison active)" : "Activer"}
                          </Button>
                        )}
                      </Card>
                    </li>
                  ))}
                </ul>
                <SeasonSheet seasons={seasons} open={creating} onClose={() => setCreating(false)} />
              </>
            );
          }}
        </Async>
      </section>
      <Archives />
      <Sheet title="Rouvrir la saison" open={!!reopening} onClose={() => setReopening(null)}>
        {reopening && (
          <ReopenForm
            {...reopening}
            onClose={() => {
              setReopening(null);
              setClosed(null);
            }}
          />
        )}
      </Sheet>
      <CloseSheet season={closing} onClose={() => setClosing(null)} onClosed={setClosed} />
    </div>
  );
}
