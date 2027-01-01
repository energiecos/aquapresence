import { useLiveQuery } from "dexie-react-hooks";
import { VenueInput } from "../../components/ui/VenueInput";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { canWriteTeam, closedReason, createSession, useActiveGroups } from "../../db/repository";
import { useAuth } from "../auth/AuthContext";

type Props = {
  open: boolean;
  date: string;
  onClose(): void;
  onCreated(id: string, date: string): void;
};

const read = (form: HTMLFormElement) => {
  const f = new FormData(form);
  const text = (k: string) => String(f.get(k) ?? "").trim();
  return {
    groupId: text("groupId"),
    date: text("date"),
    startTime: text("startTime"),
    endTime: text("endTime"),
    location: text("location") || null,
  };
};

/** One-off session: its creator becomes the coach (the repository applies the same rule as the server). */
export function NewSessionSheet({ open, date, onClose, onCreated }: Props) {
  const { user } = useAuth();
  const groups = useActiveGroups().filter((g) => user && canWriteTeam(user, g));
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReturnType<typeof read>>();
  // Said while the form is being filled in: a closed time is not something to try.
  const closed = useLiveQuery(
    async () =>
      user && draft?.date && draft.startTime < draft.endTime && draft.startTime
        ? closedReason(user, draft)
        : null,
    [user, draft],
  );

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const session = read(e.currentTarget);
    if (!user) return;
    if (session.endTime <= session.startTime) return setError("La fin doit suivre le début.");
    try {
      const id = await createSession(user, session);
      setError(null);
      onCreated(id, session.date);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action impossible.");
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Séance ponctuelle">
      <form
        onSubmit={(e) => void submit(e)}
        onChange={(e) => {
          setError(null);
          setDraft(read(e.currentTarget));
        }}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <label htmlFor="ns-group" className="block font-medium">
            Groupe
          </label>
          <select
            id="ns-group"
            name="groupId"
            required
            className="min-h-12 w-full rounded-xl border-2 border-line bg-surface px-4 text-base text-fg"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
        <Input label="Date" name="date" type="date" required defaultValue={date} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Début" name="startTime" type="time" required />
          <Input label="Fin" name="endTime" type="time" required />
        </div>
        <VenueInput label="Lieu (facultatif)" name="location" maxLength={100} />
        {(closed || error) && (
          <p role="alert" className="font-medium text-danger">
            {closed || error}
          </p>
        )}
        <div className="grid gap-3">
          <Button type="submit" disabled={!!closed}>
            Créer et en être responsable
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
