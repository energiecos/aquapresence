import { Link } from "react-router";
import {
  adminGroupsResponseSchema,
  usersResponseSchema,
  type AssignInput,
  type PlanningSession,
  type User,
} from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { CoachChip } from "../../components/ui/CoachChip";
import { Sheet } from "../../components/ui/Sheet";
import { dayLabel } from "./lib";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, CheckRow, ErrorNote } from "./ui";

export type AssignTarget = Pick<
  PlanningSession,
  "id" | "groupName" | "date" | "startTime" | "endTime" | "coachId" | "coachLocked"
> & { groupId?: string; coachName?: string | null };

type Props = {
  target: AssignTarget | null;
  onClose(): void;
  onDone?(sessionId: string): void;
  onRemove?(sessionId: string): void;
  onEdit?(sessionId: string): void;
  onLanes?(sessionId: string): void;
};

/** « Imposer un entraîneur » / « Libérer » / « Déverrouiller » on one session (POST /admin/sessions/:id/assign). */
export function AssignSheet({ target, onClose, onDone, onRemove, onEdit, onLanes }: Props) {
  return (
    <Sheet open={!!target} onClose={onClose} title="Responsable et verrouillage">
      {target && (
        <>
          <AssignForm key={target.id} target={target} onClose={onClose} onDone={onDone} />
          {onEdit && (
            <Button
              variant="secondary"
              className="mt-3 w-full"
              onClick={() => {
                onClose();
                onEdit(target.id);
              }}
            >
              Modifier l’horaire, le lieu ou la note
            </Button>
          )}
          {onLanes && (
            <Button
              variant="secondary"
              className="mt-3 w-full"
              onClick={() => {
                onClose();
                onLanes(target.id);
              }}
            >
              Lignes d’eau de cette séance
            </Button>
          )}
          {onRemove && (
            <button
              type="button"
              className="mt-3 min-h-12 w-full border-t border-line/60 pt-3 font-semibold text-danger"
              onClick={() => {
                onClose();
                onRemove(target.id);
              }}
            >
              Supprimer la séance
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}

function AssignForm({ target, onClose, onDone }: Props & { target: AssignTarget }) {
  const users = useAdminQuery(["users"], "/users", usersResponseSchema);
  return (
    <Async q={users}>
      {({ users: all }) => (
        <Fields
          target={target}
          coaches={all.filter((u) => u.active)}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </Async>
  );
}

function Fields({
  target,
  coaches,
  onClose,
  onDone,
}: Props & { target: AssignTarget; coaches: User[] }) {
  const assign = useAdminWrite("POST");
  const groups = useAdminQuery(["groups"], "/groups", adminGroupsResponseSchema);
  const team = groups.data?.groups.find((g) => g.id === target.groupId)?.coachIds ?? [];
  const rank = (id: string) => (team.includes(id) ? team.indexOf(id) : 999);
  // a deactivated coach cannot be kept: nothing is preselected then
  const current = coaches.some((c) => c.id === target.coachId) ? target.coachId : null;
  const [coachId, setCoachId] = useState(current);
  const invalid =
    !!coachId &&
    coaches.some((c) => c.id === coachId && c.role === "coach") &&
    !team.includes(coachId);
  const [locked, setLocked] = useState(target.coachId ? target.coachLocked : true);

  const send = (body: AssignInput) =>
    assign.mutate(
      {
        path: `/sessions/${target.id}/assign`,
        body: { ...body, expected: { coachId: target.coachId, locked: target.coachLocked } },
      },
      {
        onSuccess: () => {
          onDone?.(target.id);
          onClose();
        },
      },
    );

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="font-semibold">
          {target.groupName} · {dayLabel(target.date)} · {target.startTime}–{target.endTime}
        </p>
        <CoachChip name={target.coachName ?? null} locked={target.coachLocked} />
      </div>
      <fieldset className="max-h-60 overflow-y-auto">
        <legend className="sr-only">Entraîneur</legend>
        {[...coaches]
          .sort((a, b) => rank(a.id) - rank(b.id))
          .map((c) => (
            <label key={c.id} className="flex min-h-12 items-center gap-3">
              <input
                type="radio"
                name="coach"
                className="size-6"
                checked={coachId === c.id}
                onChange={() => setCoachId(c.id)}
              />
              {c.displayName}{" "}
              {team.includes(c.id) && (
                <span className="text-sm text-brand">
                  {c.id === team[0] ? "Titulaire du groupe" : "Remplaçant"}
                </span>
              )}
              {c.role === "admin" && <span className="text-muted">(admin)</span>}
            </label>
          ))}
      </fieldset>
      {coachId &&
        coaches.some((c) => c.id === coachId && c.role === "coach") &&
        groups.data &&
        !team.includes(coachId) && (
          <p role="alert" className="text-danger">
            Cette affectation ne donne pas accès à l’appel. Ajoute aussi cet entraîneur comme
            titulaire ou remplaçant dans Groupes et créneaux.{" "}
            {target.groupId && (
              <Link className="font-bold underline" to={"/admin/groupes?equipe=" + target.groupId}>
                Modifier l’équipe
              </Link>
            )}
          </p>
        )}
      <CheckRow
        label="Verrouiller : aucun entraîneur ne pourra la prendre, la reprendre ni la rendre"
        checked={locked}
        onChange={setLocked}
      />
      <ErrorNote error={assign.error} />
      <div className="grid gap-3">
        <Button
          disabled={!coachId || invalid}
          loading={assign.isPending}
          onClick={() => send({ coachId, locked })}
        >
          {locked ? "Imposer" : "Assigner"}
        </Button>
        {target.coachId && (
          <Button
            variant="secondary"
            disabled={assign.isPending}
            onClick={() => send({ coachId: null, locked: false })}
          >
            {target.coachLocked ? "Déverrouiller et libérer la séance" : "Libérer la séance"}
          </Button>
        )}
        {target.coachLocked && current === target.coachId && !invalid && (
          <Button
            variant="secondary"
            disabled={assign.isPending}
            onClick={() => send({ coachId: target.coachId, locked: false })}
          >
            {current ? "Déverrouiller en gardant le responsable" : "Déverrouiller la séance"}
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </div>
  );
}
