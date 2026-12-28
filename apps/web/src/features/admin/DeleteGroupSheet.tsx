import { groupDeletionSchema, type GroupDeletion } from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, ErrorNote } from "./ui";

type Props = { groupId: string; onClose(): void };

export function DeleteGroupSheet({ groupId, onClose }: Props) {
  const preview = useAdminQuery(
    ["group-deletion", groupId],
    "/groups/" + groupId + "/deletion",
    groupDeletionSchema,
  );
  const remove = useAdminWrite("DELETE");
  const close = () => {
    if (!remove.isPending) onClose();
  };
  return (
    <Sheet open title="Mettre ce groupe à la corbeille ?" onClose={close}>
      <Async q={preview}>
        {(plan) => (
          <DeletionForm
            key={plan.confirmation}
            plan={plan}
            busy={remove.isPending}
            refreshing={preview.isFetching}
            error={remove.error}
            onClose={close}
            onDelete={(name) =>
              remove.mutate(
                {
                  path: "/groups/" + groupId,
                  body: plan.forceRequired
                    ? { force: true, name, confirmation: plan.confirmation }
                    : {},
                },
                { onSuccess: onClose },
              )
            }
          />
        )}
      </Async>
    </Sheet>
  );
}

function DeletionForm({
  plan,
  busy,
  refreshing,
  error,
  onClose,
  onDelete,
}: {
  plan: GroupDeletion;
  busy: boolean;
  refreshing: boolean;
  error: Error | null;
  onClose(): void;
  onDelete(name: string): void;
}) {
  const [typed, setTyped] = useState("");
  const rows = [
    ["Nageurs actifs", plan.activeSwimmers],
    ["Demandes et essais", plan.applicants ?? 0],
    ["Nageurs archivés", plan.archivedSwimmers],
    ["Créneaux", plan.slots],
    ["Séances", plan.sessions],
    ["Pointages", plan.marks],
  ] as const;
  return (
    <div className="space-y-4">
      <p className="wrap-anywhere">
        Le groupe <strong>« {plan.name} »</strong> et les données ci-dessous seront placés dans la
        corbeille du bureau. Les séances ne figureront plus au planning.
      </p>
      <dl className="divide-y divide-line rounded-xl border border-line px-3">
        {rows.map(([label, count]) => (
          <div key={label} className="flex items-center justify-between gap-2 py-2">
            <dt>{label}</dt>
            <dd className="font-bold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>
      {plan.closedSessions > 0 && (
        <p className="font-medium text-danger">
          Séances incluses dans des saisons clôturées ({plan.closedSessions}). Les statistiques
          seront recalculées. Les fichiers d’archives déjà générés garderont leurs chiffres
          d’origine.
        </p>
      )}
      {plan.externalMarks > 0 && (
        <p>
          Pointages dans d’autres groupes ({plan.externalMarks}) conservés sous « Nageur supprimé ».
          Les commentaires seront masqués pendant le retrait.
        </p>
      )}
      {plan.forceRequired && (
        <>
          <p>Pour conserver des nageurs, déplace-les dans un autre groupe avant le retrait.</p>
          <Input
            label={"Recopie « " + plan.name + " » pour confirmer"}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            disabled={busy}
          />
        </>
      )}
      <ErrorNote error={error} />
      <div className="grid gap-3">
        <Button
          variant="danger"
          loading={busy}
          disabled={refreshing || (plan.forceRequired && typed.trim() !== plan.name)}
          onClick={() => onDelete(typed.trim())}
        >
          Mettre à la corbeille
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Annuler
        </Button>
      </div>
    </div>
  );
}
