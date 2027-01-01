import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  coachHoursBoard,
  hourDeclaration,
  type CoachHoursBoard,
  type Proposal,
} from "@aquapresence/shared";
import { api } from "../../lib/api";
import { mayLeave, useUnsaved } from "../../lib/unsaved";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import { Windows } from "../../components/ui/WeeklyHours";
import { Async, CheckRow, ErrorNote } from "../admin/ui";

const path = "/api/coach-hours";
export function CoachHours({ owner }: { owner: string }) {
  const q = useQuery({
    queryKey: ["coach-hours", owner],
    networkMode: "always",
    retry: false,
    gcTime: 0,
    queryFn: ({ signal }) => api(path, { schema: coachHoursBoard, syncOwner: owner, signal }),
  });
  const [season, set] = useState("");
  return (
    <Card>
      <details>
        <summary className="font-semibold">Mes disponibilités pour le planning annuel</summary>
        <Async q={q}>
          {(data) => {
            const id = season || data.seasons[0]?.id;
            if (!id) return <p>Aucune saison ouverte ou planifiée.</p>;
            return (
              <div className="space-y-3">
                <Select
                  label="Saison de disponibilité"
                  value={id}
                  onChange={(e) => mayLeave() && set(e.target.value)}
                >
                  {data.seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </Select>
                <Form
                  key={id}
                  id={id}
                  owner={owner}
                  initial={data.entries.find((d) => d.seasonId === id)}
                />
              </div>
            );
          }}
        </Async>
      </details>
    </Card>
  );
}
function Form({
  owner,
  id,
  initial,
}: {
  owner: string;
  id: string;
  initial?: CoachHoursBoard["entries"][number];
}) {
  const qc = useQueryClient();
  const [revision, save] = useState(initial?.revision ?? null);
  const [available, set] = useState<Proposal["open"]>(initial?.available ?? []);
  const [preferred, prefer] = useState<Proposal["open"]>(initial?.preferred ?? []);
  const [active, enable] = useState(initial?.available != null);
  const body = {
    seasonId: id,
    revision,
    available: active ? available : null,
    preferred: active ? preferred : [],
  };
  const typed = JSON.stringify([body.available, body.preferred]);
  const [saved, keep] = useState(typed);
  useUnsaved(typed !== saved);
  const write = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: () => api(path, { body, schema: coachHoursBoard, syncOwner: owner }),
    onSuccess: (r) => {
      save(r.entries.find((e) => e.seasonId === id)!.revision);
      keep(typed);
      qc.setQueryData(["coach-hours", owner], r);
      void qc.invalidateQueries({ queryKey: ["admin", "planner"] });
    },
  });
  return (
    <fieldset className="min-w-0 space-y-3" disabled={write.isPending}>
      <p>
        Les administrateurs utilisent ces plages pour les simulations. Pour une absence ponctuelle
        ou un remplacement, utilise la déclaration d’indisponibilité.
      </p>
      <CheckRow
        label="Limiter le calcul à mes disponibilités"
        checked={active}
        onChange={(v) => {
          enable(v);
          write.reset();
        }}
      />
      {active ? (
        <>
          <strong>Mes plages disponibles</strong>
          <Windows
            items={available}
            change={(v) => {
              set(v);
              write.reset();
            }}
          />
          {!available.length && (
            <p className="font-semibold text-danger">
              Sans plage, tu ne seras proposé sur aucun créneau de cette saison.
            </p>
          )}
          <strong>Mes préférences (facultatif)</strong>
          <Windows
            items={preferred}
            change={(v) => {
              prefer(v);
              write.reset();
            }}
          />
        </>
      ) : (
        <p>
          Enregistrer sans limitation laisse le bureau choisir les plages et retire tes préférences.
        </p>
      )}
      <ErrorNote error={write.error} />
      {!hourDeclaration.safeParse(body).success && (
        <p className="text-danger">Vérifie les heures de début et de fin.</p>
      )}
      <Button
        disabled={!hourDeclaration.safeParse(body).success}
        loading={write.isPending}
        onClick={() => write.mutate()}
      >
        Enregistrer mes disponibilités
      </Button>
      {write.isSuccess && <p role="status">Disponibilités enregistrées.</p>}
    </fieldset>
  );
}
