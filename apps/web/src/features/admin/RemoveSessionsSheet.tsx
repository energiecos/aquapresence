import {
  removedSessionsSchema,
  restoredSessionsSchema,
  toParisDate,
  type PlanningSession,
} from "@aquapresence/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Sheet } from "../../components/ui/Sheet";
import { syncNow } from "../../db/sync";
import { useClub } from "../club/ClubProvider";
import { cancelledText } from "../planning/message";
import { MessageSheet } from "../planning/MessageSheet";
import { dayLabel } from "./lib";
import { useAdminWrite } from "./query";
import { ErrorNote } from "./ui";

type Removable = Pick<
  PlanningSession,
  "id" | "groupName" | "date" | "startTime" | "endTime" | "status"
> & { marks: number };
const many = (n: number, one: string, more = one + "s") => `${n} ${n > 1 ? more : one}`;

/** Removes sessions without asking why. Empty list = closed. */
export function RemoveSessionsSheet({
  sessions,
  onClose,
  onRemoved,
}: {
  sessions: Removable[];
  onClose(): void;
  onRemoved(sessions: Removable[], message: string): void;
}) {
  const qc = useQueryClient();
  const remove = useAdminWrite("POST", removedSessionsSchema);
  const called = sessions.filter((s) => s.marks || s.status === "done").length;
  const close = () => {
    remove.reset();
    onClose();
  };
  return (
    <Sheet
      open={!!sessions.length}
      onClose={close}
      title={
        sessions.length > 1 ? `Supprimer ${sessions.length} séances ?` : "Supprimer la séance ?"
      }
    >
      <div className="space-y-4">
        <ul className="max-h-48 space-y-1 overflow-y-auto font-semibold">
          {sessions.map((s) => (
            <li key={s.id}>
              {s.groupName} · {dayLabel(s.date)} · {s.startTime}–{s.endTime}
            </li>
          ))}
        </ul>
        <p>
          Aucun motif n’est demandé. Tout disparaît du planning, des statistiques et des heures des
          entraîneurs. Tu peux revenir en arrière depuis la même semaine du planning.
        </p>
        {called > 0 && (
          <p className="font-medium text-warn">
            {many(called, "appel est déjà enregistré", "appels sont déjà enregistrés")}. Les
            présences sont conservées et reviendront si tu rétablis la séance.
          </p>
        )}
        <ErrorNote error={remove.error} />
        <div className="grid gap-3">
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => {
              remove.mutate(
                {
                  path: "/sessions/remove",
                  body: { ids: sessions.map((s) => s.id), withCalls: called > 0 },
                },
                {
                  onSuccess: ({ count, trials }) => {
                    onRemoved(
                      sessions,
                      many(count, "séance supprimée", "séances supprimées") +
                        "." +
                        (trials
                          ? ` ${many(trials, "essai était prévu", "essais étaient prévus")}, à replanifier dans Groupes, Places et essais.`
                          : ""),
                    );
                    close();
                  },
                  // Usually a stale screen: show what changed under the message.
                  onError: () => {
                    void qc.invalidateQueries({ queryKey: ["admin", "planning"] });
                    void syncNow(true);
                  },
                },
              );
            }}
          >
            Supprimer
          </Button>
          <Button variant="secondary" disabled={remove.isPending} onClick={close}>
            Annuler
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

/** The result of the last removal, with its way back; also serves the list of the week's removed sessions. */
export function useRestoreSessions() {
  const restore = useAdminWrite("POST", restoredSessionsSchema);
  const [note, setNote] = useState<{ text: string; removed?: Removable[] } | null>(null);
  const [telling, setTelling] = useState(false);
  const { club } = useClub();
  const today = toParisDate(new Date().toISOString());
  const coming = (note?.removed ?? []).filter((s) => s.date >= today);
  const run = (ids: string[]) =>
    restore.mutate(
      { path: "/sessions/restore", body: { ids } },
      {
        onSuccess: ({ count, unassigned }) =>
          setNote({
            text:
              many(count, "séance rétablie", "séances rétablies") +
              "." +
              (unassigned
                ? ` ${many(unassigned, "séance reste", "séances restent")} sans responsable, l’entraîneur prévu n’est plus disponible.`
                : ""),
          }),
      },
    );
  return {
    run,
    pending: restore.isPending,
    onRemoved: (removed: Removable[], text: string) => {
      restore.reset();
      setNote({ text, removed });
    },
    note: (note || restore.error) && (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {note && (
          <p role="status" className="font-medium text-ok">
            {note.text}
          </p>
        )}
        {note?.removed && (
          <Button
            variant="secondary"
            loading={restore.isPending}
            onClick={() => run((note.removed ?? []).map((s) => s.id))}
          >
            Rétablir
          </Button>
        )}
        {coming.length > 0 && (
          <Button variant="secondary" onClick={() => setTelling(true)}>
            Prévenir
          </Button>
        )}
        {telling && (
          <MessageSheet text={cancelledText(club.name, coming)} onClose={() => setTelling(false)} />
        )}
        <ErrorNote error={restore.error} />
      </div>
    ),
  };
}
