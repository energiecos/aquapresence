import { formatDateFr, type PlanningSession } from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { PrivacyHint } from "../../components/ui/PrivacyHint";
import { Sheet } from "../../components/ui/Sheet";
import { VenueInput } from "../../components/ui/VenueInput";
import { dayLabel } from "./lib";
import { useAdminWrite } from "./query";
import { ErrorNote } from "./ui";

type Props = { onClose(): void; onSaved(message: string): void };

/** Time, place and note of one session. Its slot and the other weeks stay as they are. */
export function EditSessionSheet({
  session,
  ...rest
}: Props & { session: PlanningSession | undefined }) {
  return (
    <Sheet open={!!session} onClose={rest.onClose} title="Modifier la séance">
      {session && <Fields key={session.id} session={session} {...rest} />}
    </Sheet>
  );
}

function Fields({ session, onClose, onSaved }: Props & { session: PlanningSession }) {
  const save = useAdminWrite("PATCH");
  const [f, setF] = useState({
    startTime: session.startTime,
    endTime: session.endTime,
    location: session.location ?? "",
    notes: session.notes ?? "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.value }));
  const late = f.endTime <= f.startTime;
  function submit(e: FormEvent) {
    e.preventDefault();
    // Only what changed: the rest may have moved since the planning was displayed.
    const body = Object.fromEntries(
      Object.entries(f)
        .map(([k, v]) => [k, v.trim() || null] as const)
        .filter(([k, v]) => v !== (session[k as keyof typeof f] ?? null)),
    );
    if (!Object.keys(body).length) return onClose();
    save.mutate(
      { path: `/api/sessions/${session.id}`, body },
      {
        onSuccess: () => {
          onSaved(`Séance du ${formatDateFr(`${session.date}T12:00:00Z`)} modifiée.`);
          onClose();
        },
      },
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="font-semibold">
        {session.groupName} · {dayLabel(session.date)}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Input label="Début" type="time" required value={f.startTime} onChange={set("startTime")} />
        <Input label="Fin" type="time" required value={f.endTime} onChange={set("endTime")} />
      </div>
      {late && (
        <p role="alert" className="font-medium text-danger">
          La fin doit suivre le début.
        </p>
      )}
      <VenueInput
        label="Lieu (facultatif)"
        maxLength={100}
        value={f.location}
        onChange={set("location")}
      />
      <Input
        label="Note pour l’entraîneur (facultatif)"
        maxLength={500}
        value={f.notes}
        onChange={set("notes")}
      />
      <PrivacyHint value={f.notes} />
      <p className="text-sm text-muted">
        Cette séance seulement. Le lieu et la note s’affichent sur l’appel. Pour changer toutes les
        semaines, modifie le créneau du groupe.
      </p>
      <ErrorNote error={save.error} />
      <div className="grid gap-3">
        <Button type="submit" disabled={late} loading={save.isPending}>
          Enregistrer
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
