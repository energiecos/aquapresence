import { PrivacyHint } from "../../components/ui/PrivacyHint";
import { createSwimmerInput, formatDateFr, parseBirth, type Swimmer } from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { createSwimmer, updateSwimmer } from "../../db/repository";
import { CheckRow } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";

// Same limits as the server: the shared schema, minus what the form does not ask for.
const form = createSwimmerInput.pick({
  firstName: true,
  lastName: true,
  birthYear: true,
  birthDate: true,
  notes: true,
  emergency: true,
});
const MESSAGES: Record<string, string> = {
  firstName: "Prénom obligatoire (100 caractères max).",
  lastName: "Nom obligatoire (100 caractères max).",
  birthYear: "Année entre 1930 et aujourd’hui.",
  notes: "500 caractères max.",
  emergency: "Indique un nom et un numéro valide, ou laisse les deux champs vides.",
};

type Props = { groupId: string; swimmer?: Swimmer; onClose(): void };

/** Add (no `swimmer`) or edit a swimmer. Always mounted fresh by the parent, so the form starts clean. */
export function SwimmerSheet({ groupId, swimmer, onClose }: Props) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [trial, setTrial] = useState(false);
  const [note, updateNote] = useState(swimmer?.notes ?? "");
  const privateDate = !isAdmin && !!swimmer?.birthDatePrivate;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user || saving) return;
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const birth = parseBirth(text("birthYear"));
    if (!birth || (!isAdmin && birth.birthDate))
      return setErrors({
        birthYear: isAdmin
          ? "Date invalide. Saisis une date réelle entre 1930 et aujourd’hui ou une année seule."
          : MESSAGES.birthYear,
      });
    const parsed = form.safeParse({
      firstName: text("firstName"),
      lastName: text("lastName"),
      ...(privateDate ? {} : isAdmin ? birth : { birthYear: birth.birthYear }),
      notes: text("notes") || null,
      ...(isAdmin && {
        emergency:
          text("emergencyName") || text("emergencyPhone")
            ? { name: text("emergencyName"), phone: text("emergencyPhone") }
            : null,
      }),
    });
    if (!parsed.success) {
      return setErrors(
        Object.fromEntries(
          parsed.error.issues.map((i) => [
            String(i.path[0]),
            MESSAGES[String(i.path[0])] ?? i.message,
          ]),
        ),
      );
    }
    try {
      setSaving(true);
      if (swimmer) {
        // An offline name correction must not overwrite a date changed meanwhile.
        const changes = Object.fromEntries(
          Object.entries(parsed.data).filter(
            ([key, value]) =>
              JSON.stringify(swimmer[key as keyof Swimmer] ?? null) !== JSON.stringify(value),
          ),
        );
        if (Object.keys(changes).length) {
          if ("birthDate" in changes) changes.birthYear = birth.birthYear;
          await updateSwimmer(user, swimmer.id, changes);
        }
      } else await createSwimmer(user, { groupId, ...parsed.data, ...(trial && { trial }) });
      onClose();
    } catch (err) {
      setSaving(false);
      setFailure(err instanceof Error ? err.message : "Action impossible.");
    }
  };

  return (
    <Sheet open onClose={onClose} title={swimmer ? "Modifier le nageur" : "Ajouter un nageur"}>
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        <Input
          label="Prénom"
          required
          maxLength={100}
          name="firstName"
          defaultValue={swimmer?.firstName}
          error={errors.firstName}
        />
        <Input
          label="Nom"
          required
          maxLength={100}
          name="lastName"
          defaultValue={swimmer?.lastName}
          error={errors.lastName}
        />
        <Input
          label={isAdmin ? "Date de naissance (facultatif)" : "Année de naissance (facultatif)"}
          name="birthYear"
          inputMode={isAdmin ? "text" : "numeric"}
          placeholder={isAdmin ? "JJ/MM/AAAA ou année seule" : "AAAA"}
          disabled={privateDate}
          defaultValue={
            isAdmin && swimmer?.birthDate
              ? formatDateFr(swimmer.birthDate)
              : (swimmer?.birthYear ?? "")
          }
          error={errors.birthYear}
        />
        {privateDate && (
          <p className="text-sm text-muted">L’administrateur gère la date complète.</p>
        )}
        {isAdmin && (
          <fieldset className="space-y-3">
            <legend className="font-bold">Contact d’urgence (facultatif)</legend>
            <Input
              label="Nom et lien"
              placeholder="Anne, mère"
              name="emergencyName"
              maxLength={80}
              defaultValue={swimmer?.emergency?.name}
            />
            <Input
              label="Téléphone du contact"
              name="emergencyPhone"
              type="tel"
              maxLength={25}
              defaultValue={swimmer?.emergency?.phone}
              error={errors.emergency}
            />
            <p className="text-sm text-muted">
              Lisible par les entraîneurs du groupe, même sans réseau. Préviens la personne citée.
            </p>
          </fieldset>
        )}
        <Input
          label="Note courte (facultatif)"
          maxLength={500}
          name="notes"
          value={note}
          onChange={(e) => updateNote(e.target.value)}
          error={errors.notes}
        />
        <PrivacyHint value={note} />
        <p className="text-muted">Aucune information médicale dans les notes.</p>
        {!swimmer &&
          (isAdmin ? (
            <CheckRow label="À l’essai, à valider" checked={trial} onChange={setTrial} />
          ) : (
            <p>Il sera à l’essai jusqu’à la validation du référent du groupe et du président.</p>
          ))}
        {failure && (
          <p role="alert" className="font-medium text-danger">
            {failure}
          </p>
        )}
        <div className="grid gap-3">
          <Button type="submit" loading={saving}>
            Enregistrer
          </Button>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Annuler
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
