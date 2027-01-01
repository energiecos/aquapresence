import { awayPeriod, toParisDate, type AwayPeriod, type Swimmer } from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { updateSwimmer } from "../../db/repository";
import { useAuth } from "../auth/AuthContext";

/** « I will be away from the 10th to the 20th »: one period at a time, never why. Works offline. */
export function AwaySheet({
  swimmer,
  day = toParisDate(new Date().toISOString()),
  onClose,
}: {
  swimmer: Swimmer;
  day?: string; // of the call it is opened from
  onClose(): void;
}) {
  const { user } = useAuth();
  const known = swimmer.away && swimmer.away.to >= day ? swimmer.away : null;
  const [from, setFrom] = useState(known?.from ?? day);
  const [to, setTo] = useState(known?.to ?? day);
  const [error, setError] = useState<string>();
  const save = async (away: AwayPeriod | null) => {
    if (!user) return;
    try {
      await updateSwimmer(user, swimmer.id, { away });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action impossible.");
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const period = awayPeriod.safeParse({ from, to });
    if (!period.success)
      return setError("Choisis une fin après le début, dans la limite d’une année.");
    void save(period.data);
  };
  return (
    <Sheet open onClose={onClose} title="Absence annoncée">
      <form noValidate className="space-y-4" onSubmit={submit}>
        <p className="font-semibold wrap-anywhere">
          {swimmer.firstName} {swimmer.lastName}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            type="date"
            label="Premier jour"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              if (to < e.target.value) setTo(e.target.value);
            }}
          />
          <Input
            type="date"
            label="Dernier jour"
            min={from}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <p className="text-sm text-muted">
          Ces jours-là, l’appel l’affiche déjà « Excusé ». S’il vient quand même, une touche le met
          présent. Aucun motif n’est demandé.
        </p>
        {error && (
          <p role="alert" className="font-medium text-danger">
            {error}
          </p>
        )}
        <div className="grid gap-3">
          <Button type="submit">Enregistrer</Button>
          {known && (
            <Button variant="secondary" onClick={() => void save(null)}>
              Retirer l’absence
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
