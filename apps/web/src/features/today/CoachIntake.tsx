import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { coachIntake, type CoachIntakeBoard } from "@aquapresence/shared";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Select } from "../../components/ui/Select";
import { api } from "../../lib/api";
import { Async, ErrorNote } from "../admin/ui";

const path = "/api/intake/advice";
type Advice = CoachIntakeBoard["members"][number]["advice"];
const labels = {
  none: "Sans avis",
  stay: "Maintien",
  move: "Progression",
  leave: "Départ",
  wait: "Attente",
};

export function CoachIntake({ owner }: { owner: string }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState("");
  const [changes, setChanges] = useState<Record<string, Advice>>({});
  const qc = useQueryClient();
  const queryKey = ["coach-intake", owner];
  const q = useQuery({
    queryKey,
    enabled: open,
    networkMode: "always",
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    queryFn: ({ signal }) => api(path, { signal, schema: coachIntake, syncOwner: owner }),
  });
  const write = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: (revision: string) =>
      api(path, {
        schema: coachIntake,
        syncOwner: owner,
        body: {
          revision,
          updates: Object.entries(changes).map(([id, advice]) => ({ id, advice })),
        },
      }),
    onSuccess: (data) => {
      qc.setQueryData(queryKey, data);
      setChanges({});
    },
  });
  const count = Object.keys(changes).length;
  function reset() {
    if (count && !window.confirm("Abandonner les avis non transmis ?")) return false;
    setChanges({});
    setGroup("");
    write.reset();
    return true;
  }
  return (
    <Card className="space-y-3">
      <Button
        variant="secondary"
        aria-expanded={open}
        disabled={write.isPending}
        onClick={() => {
          if (!reset()) return;
          if (open) qc.removeQueries({ queryKey, exact: true });
          setOpen(!open);
        }}
      >
        {open ? "Fermer les avis" : "Mes avis de rentrée"}
      </Button>
      {open && (
        <Async q={q}>
          {(b) => {
            if (!b)
              return (
                <p>
                  Aucune préparation ouverte pour tes groupes. Le bureau doit enregistrer un
                  brouillon à jour.
                </p>
              );
            const groups = new Map(b.members.map((m) => [m.groupId, m.group]));
            const selected = group || b.members[0]?.groupId;
            return (
              <fieldset disabled={write.isPending || q.isFetching} className="min-w-0 space-y-3">
                <legend className="font-bold">Rentrée · {b.target}</legend>
                <p className="text-sm text-muted">
                  Ton avis est facultatif. Seul le bureau décide des inscriptions. Choisis « Sans
                  avis » pour retirer ton avis.
                </p>
                <Select
                  label="Groupe actuel"
                  value={selected}
                  onChange={(e) => setGroup(e.target.value)}
                >
                  {[...groups].map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </Select>
                <div className="grid gap-3 md:grid-cols-2">
                  {b.members
                    .filter((m) => m.groupId === selected)
                    .map((m) => (
                      <Select
                        key={m.id}
                        label={m.firstName + " " + m.lastName}
                        value={changes[m.id] ?? m.advice}
                        onChange={(e) => {
                          const next = { ...changes };
                          if (e.target.value === m.advice) delete next[m.id];
                          else next[m.id] = e.target.value as Advice;
                          setChanges(next);
                          write.reset();
                        }}
                      >
                        {Object.entries(labels).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </Select>
                    ))}
                </div>
                <ErrorNote error={write.error} />
                {write.isSuccess && <p role="status">Avis transmis au bureau.</p>}
                <div className="flex flex-wrap gap-2">
                  <Button disabled={!count} onClick={() => write.mutate(b.revision)}>
                    Transmettre les modifications ({count})
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      if (reset()) void q.refetch();
                    }}
                  >
                    Recharger
                  </Button>
                </div>
              </fieldset>
            );
          }}
        </Async>
      )}
    </Card>
  );
}
