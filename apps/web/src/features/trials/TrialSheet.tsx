import type { Swimmer } from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { Async, ErrorNote } from "../admin/ui";
import { useProposal, useTrials } from "./useTrials";

/** Sends a swimmer to try another group, whoever coaches it. They keep their own group meanwhile. */
export function TrialSheet({ swimmer, onClose }: { swimmer: Swimmer; onClose(): void }) {
  const q = useTrials();
  const propose = useProposal();
  const [groupId, choose] = useState("");
  const name = `${swimmer.firstName} ${swimmer.lastName}`;
  return (
    <Sheet open onClose={onClose} title={`Tester ${name} dans un autre groupe`}>
      {propose.isSuccess ? (
        <div className="space-y-4">
          <p role="status">
            {name} est à l’essai dans {q.data?.groups.find((g) => g.id === groupId)?.name}. Le
            référent de ce groupe et le président doivent valider. D’ici là, sa place dans son
            groupe ne change pas.
          </p>
          <Button className="w-full" onClick={onClose}>
            Fermer
          </Button>
        </div>
      ) : (
        <Async q={q}>
          {({ groups }) => (
            <div className="space-y-4">
              <Select
                label="Groupe à essayer"
                value={groupId}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">Choisir…</option>
                {groups
                  .filter((g) => g.id !== swimmer.groupId)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
              </Select>
              <p className="text-sm text-muted">
                Il figurera dans l’appel de ce groupe, à l’essai. Il reste dans le sien jusqu’à
                l’accord du référent et du président.
              </p>
              <ErrorNote error={propose.error} />
              <div className="grid gap-3">
                <Button
                  disabled={!groupId}
                  loading={propose.isPending}
                  onClick={() => propose.mutate({ swimmer, groupId })}
                >
                  Mettre à l’essai
                </Button>
                <Button variant="secondary" onClick={onClose}>
                  Annuler
                </Button>
              </div>
            </div>
          )}
        </Async>
      )}
    </Sheet>
  );
}
