import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router";
import {
  dayFr,
  uuidv7,
  addDays,
  toParisDate,
  campBoard,
  campInput,
  campPreview,
  type CampBoard,
  type CampInput,
} from "@aquapresence/shared";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { VenueInput } from "../../components/ui/VenueInput";
import { api } from "../../lib/api";
import { Async, CheckRow, ErrorNote } from "./ui";
import { useAdminQuery, useAdminWrite } from "./query";

export function Camps({ back }: { back: () => void }) {
  const q = useAdminQuery(["camps"], "/camps", campBoard);
  const [creating, start] = useState(false),
    [message, notify] = useState("");
  return (
    <div className="space-y-4">
      <Button variant="secondary" onClick={back}>
        Retour aux groupes
      </Button>
      <h2 className="text-xl font-bold">Stages</h2>
      {message && <p role="status">{message}</p>}
      <Async q={q}>
        {(data) => (
          <>
            {!data.seasons.length ? (
              <p>Crée ou ouvre une saison avant de préparer un stage.</p>
            ) : creating ? (
              <Editor
                data={data}
                close={(saved) => {
                  start(false);
                  notify(saved ? "Stage créé. Les appels sont disponibles dans le planning." : "");
                }}
              />
            ) : (
              <Button
                onClick={() => {
                  start(true);
                  notify("");
                }}
              >
                Préparer un stage
              </Button>
            )}
            {data.camps.map((c) => (
              <Card key={c.groupId} className="space-y-2">
                <strong>{c.name}</strong>
                <p>
                  {dayFr(c.startDate)} → {dayFr(c.endDate)} · {c.sessions} séance(s)
                </p>
                <p>
                  {c.count} inscrit(s){c.maximum !== null ? " / " + c.maximum : ""}
                </p>
                <Link
                  className="font-semibold text-brand"
                  to={"/admin/groupes?equipe=" + c.groupId}
                >
                  Gérer le groupe du stage
                </Link>
              </Card>
            ))}
          </>
        )}
      </Async>
    </div>
  );
}

function Editor({ data, close }: { data: CampBoard; close: (saved: boolean) => void }) {
  const today = toParisDate(new Date().toISOString());
  const [p, set] = useState<CampInput>(() => {
    const season = data.seasons.find((x) => x.status === "active") ?? data.seasons[0]!;
    return {
      name: "",
      id: uuidv7(),
      seasonId: season.id,
      maximum: 12,
      participants: [],
      blocks: [
        {
          date: season.startDate > today ? season.startDate : addDays(today, 1),
          startTime: "10:00",
          endTime: "11:00",
          coachId: "",
          location: "",
        },
      ],
    };
  });
  const [group, filter] = useState(""),
    [text, search] = useState(""),
    [confirmed, confirm] = useState(false);
  const preview = useMutation({
    networkMode: "always",
    mutationFn: () => api("/api/admin/camps/preview", { body: p, schema: campPreview }),
  });
  const write = useAdminWrite("POST", campBoard);
  const season = data.seasons.find((s) => s.id === p.seasonId);
  function update(patch: Partial<CampInput>) {
    set({ ...p, ...patch });
    confirm(false);
    write.reset();
    preview.reset();
  }
  const dates = p.blocks.map((b) => b.date).sort();
  const eligible = data.members.filter((m) =>
    m.seasonId === p.seasonId
      ? m.start! <= dates[0]! && m.end! >= dates.at(-1)!
      : !m.seasonId && season?.status === "active",
  );
  const selected = data.members.filter((m) => p.participants.includes(m.id));
  const matches = eligible.filter(
    (m) =>
      (!group || m.groupId === group) && m.name.toLowerCase().includes(text.trim().toLowerCase()),
  );
  const outdated = p.participants.some((id) => !eligible.some((m) => m.id === id));
  const check = preview.data;
  return (
    <fieldset disabled={preview.isPending || write.isPending} className="min-w-0 space-y-3">
      <Card className="space-y-3">
        <h3 className="font-bold">1 · Groupe temporaire</h3>
        <p>
          Un appel commun sera créé par séance. Chaque nageur conservera son groupe habituel. Les
          intervenants désignés formeront l’équipe du stage.
        </p>
        <Input
          label="Nom du stage"
          maxLength={85}
          value={p.name}
          onChange={(e) => update({ name: e.target.value })}
        />
        <div className="grid gap-3 md:grid-cols-2">
          <Select
            label="Saison du stage"
            value={p.seasonId}
            onChange={(e) => update({ seasonId: e.target.value, participants: [] })}
          >
            {data.seasons.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
          <Input
            type="number"
            label="Places du stage"
            min={1}
            max={500}
            value={p.maximum || ""}
            onChange={(e) => update({ maximum: Number(e.target.value) })}
          />
        </div>
      </Card>
      <Card className="space-y-3">
        <h3 className="font-bold">2 · Séances et intervenants</h3>
        {p.blocks.map((b, i) => {
          const change = (patch: Partial<typeof b>) =>
            update({ blocks: p.blocks.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
          return (
            <div
              key={i}
              className="grid items-end gap-3 border-t border-line pt-3 sm:grid-cols-2 xl:grid-cols-3"
            >
              <Input
                type="date"
                label="Date du cours"
                value={b.date}
                min={season?.startDate}
                max={season?.endDate}
                onChange={(e) => change({ date: e.target.value })}
              />
              <Input
                type="time"
                label="Début du cours"
                value={b.startTime}
                onChange={(e) => change({ startTime: e.target.value })}
              />
              <Input
                type="time"
                label="Fin du cours"
                value={b.endTime}
                onChange={(e) => change({ endTime: e.target.value })}
              />
              <VenueInput
                label="Lieu du cours"
                maxLength={100}
                value={b.location}
                onChange={(e) => change({ location: e.target.value })}
              />
              <Select
                label="Intervenant"
                value={b.coachId}
                onChange={(e) => change({ coachId: e.target.value })}
              >
                <option value="">Choisir</option>
                {data.coaches.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {p.blocks.length > 1 && (
                <Button
                  variant="ghost"
                  onClick={() => update({ blocks: p.blocks.filter((_, j) => j !== i) })}
                >
                  Retirer le cours
                </Button>
              )}
            </div>
          );
        })}
        <Button
          variant="secondary"
          disabled={!p.blocks.at(-1)?.date || p.blocks.length >= 60}
          onClick={() =>
            update({
              blocks: [
                ...p.blocks,
                { ...p.blocks.at(-1)!, date: addDays(p.blocks.at(-1)!.date, 1) },
              ],
            })
          }
        >
          Ajouter le lendemain
        </Button>
      </Card>
      <Card className="space-y-2">
        <h3 className="font-bold">
          3 · Inscriptions · {p.participants.length} / {p.maximum}
        </h3>
        <p>
          Seules les inscriptions couvrant toute la période sont proposées. Les fiches sans dates
          sont proposées en saison active. Changer de saison efface la sélection.
        </p>
        <Select label="Groupe d’origine" value={group} onChange={(e) => filter(e.target.value)}>
          <option value="">Tous les groupes</option>
          {[...new Map(data.members.map((m) => [m.groupId, m.group])).entries()].map(
            ([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ),
          )}
        </Select>
        <Input
          label="Rechercher un participant"
          value={text}
          onChange={(e) => search(e.target.value)}
        />
        <div className="max-h-64 overflow-auto">
          {matches.map((m) => (
            <CheckRow
              key={m.id}
              checked={p.participants.includes(m.id)}
              label={
                m.name +
                " · " +
                m.group +
                (m.year ? " · " + m.year : "") +
                (m.seasonId ? "" : " · Sans dates")
              }
              onChange={(v) =>
                update({
                  participants: v
                    ? [...p.participants, m.id]
                    : p.participants.filter((x) => x !== m.id),
                })
              }
            />
          ))}
          {!matches.length && <p>Aucun participant correspondant à ces critères.</p>}
        </div>
        <p>{selected.map((m) => m.name).join(", ")}</p>
        {outdated && (
          <Button
            variant="secondary"
            onClick={() =>
              update({
                participants: p.participants.filter((id) => eligible.some((m) => m.id === id)),
              })
            }
          >
            Retirer les fiches hors période
          </Button>
        )}
        {p.participants.length > p.maximum && (
          <p className="text-danger">Nombre de places dépassé.</p>
        )}
      </Card>
      <ErrorNote error={preview.error ?? write.error} />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={outdated || !campInput.safeParse(p).success}
          onClick={() => preview.mutate()}
        >
          Vérifier le stage
        </Button>
        <Button variant="ghost" onClick={() => close(false)}>
          Annuler
        </Button>
      </div>
      {check && (
        <Card className="space-y-3">
          <h3 className="font-bold">Bilan prévisionnel · {check.days} jour(s)</h3>
          <p>
            {p.blocks.length} séance(s) · {check.minutes} min ·{" "}
            {(check.cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" })}
          </p>
          {check.missingMinutes > 0 && (
            <p className="text-danger">Montant partiel · {check.missingMinutes} min sans tarif</p>
          )}
          <CheckRow
            checked={confirmed}
            onChange={confirm}
            label={
              "Je confirme les participants et les intervenants." +
              (check.legacy
                ? " Je confirme que les " +
                  check.legacy +
                  " fiches sans dates couvrent toute la saison active."
                : "")
            }
          />
          <Button
            disabled={!confirmed}
            onClick={() =>
              write.mutate(
                { path: "/camps", body: { proposal: p, token: check.token, confirmed } },
                { onSuccess: () => close(true) },
              )
            }
          >
            Créer le stage et les appels
          </Button>
        </Card>
      )}
    </fieldset>
  );
}
