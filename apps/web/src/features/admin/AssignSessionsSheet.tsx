import {
  adminGroupsResponseSchema,
  assignedSessionsSchema,
  usersResponseSchema,
  type PlanningSession,
} from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Sheet } from "../../components/ui/Sheet";
import { dayLabel } from "./lib";
import { useAdminQuery, useAdminWrite } from "./query";
import { Async, CheckRow, ErrorNote } from "./ui";

type Props = { sessions: PlanningSession[]; onClose(): void; onDone(message: string): void };

/** One coach, or nobody, for every selected session. Empty list = closed. */
export function AssignSessionsSheet(props: Props) {
  const n = props.sessions.length;
  return (
    <Sheet
      open={!!n}
      onClose={props.onClose}
      title={n > 1 ? `Affecter ${n} séances` : "Affecter la séance"}
    >
      {!!n && <Fields {...props} />}
    </Sheet>
  );
}

function Fields({ sessions, onClose, onDone }: Props) {
  const users = useAdminQuery(["users"], "/users", usersResponseSchema);
  const groups = useAdminQuery(["groups"], "/groups", adminGroupsResponseSchema);
  const assign = useAdminWrite("POST", assignedSessionsSchema);
  const [coachId, setCoachId] = useState<string>(); // "" = nobody
  const [locked, setLocked] = useState(false);
  const concerned = new Set(sessions.map((s) => s.groupId));
  return (
    <div className="space-y-4">
      <ul className="max-h-36 space-y-1 overflow-y-auto font-semibold">
        {sessions.map((s) => (
          <li key={s.id}>
            {s.groupName} · {dayLabel(s.date)} · {s.startTime}–{s.endTime}
          </li>
        ))}
      </ul>
      <Async q={groups}>
        {({ groups: all }) => (
          <Async q={users}>
            {({ users: people }) => {
              const teams = all.filter((g) => concerned.has(g.id)).map((g) => g.coachIds ?? []);
              const active = people.filter((u) => u.active);
              const able = active.filter(
                (u) => u.role === "admin" || teams.every((t) => t.includes(u.id)),
              );
              return (
                <>
                  <fieldset className="max-h-60 overflow-y-auto">
                    <legend className="sr-only">Responsable</legend>
                    {[...able, { id: "", displayName: "Sans responsable", role: "" }].map((c) => (
                      <label key={c.id} className="flex min-h-12 items-center gap-3">
                        <input
                          type="radio"
                          name="coach"
                          className="size-6"
                          checked={coachId === c.id}
                          onChange={() => setCoachId(c.id)}
                        />
                        {c.displayName}
                        {c.role === "admin" && <span className="text-muted">(admin)</span>}
                      </label>
                    ))}
                  </fieldset>
                  {able.length < active.length && (
                    <p className="text-sm text-muted">
                      Seules les personnes présentes dans l’équipe de{" "}
                      {concerned.size > 1 ? "tous ces groupes" : "ce groupe"} sont proposées.
                    </p>
                  )}
                </>
              );
            }}
          </Async>
        )}
      </Async>
      <CheckRow
        label={
          coachId === ""
            ? "Verrouiller : séances réservées à l’administration"
            : "Verrouiller : aucun entraîneur ne pourra les prendre, les reprendre ni les rendre"
        }
        checked={locked}
        onChange={setLocked}
      />
      <ErrorNote error={assign.error} />
      <div className="grid gap-3">
        <Button
          disabled={coachId === undefined}
          loading={assign.isPending}
          onClick={() =>
            assign.mutate(
              {
                path: "/sessions/assign",
                body: { ids: sessions.map((s) => s.id), coachId: coachId || null, locked },
              },
              {
                onSuccess: ({ count }) => {
                  onDone(
                    count > 1
                      ? `${count} séances mises à jour.`
                      : count
                        ? "1 séance mise à jour."
                        : "Aucun changement nécessaire.",
                  );
                  onClose();
                },
              },
            )
          }
        >
          Appliquer
        </Button>
        <Button variant="secondary" disabled={assign.isPending} onClick={onClose}>
          Annuler
        </Button>
      </div>
    </div>
  );
}
