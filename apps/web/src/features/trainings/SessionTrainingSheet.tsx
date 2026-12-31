import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { ErrorNote } from "../admin/ui";
import { TrainingFiles } from "./TrainingFiles";
import { TrainingText } from "./TrainingText";
import { useTrainings, useTrainingWrite } from "./useTrainings";

/** What this session will do: a copy from the library, or free text. Saved on the device first. */
export function SessionTrainingSheet({
  value,
  onSave,
  onClose,
}: {
  value: string;
  onSave(text: string | null): void;
  onClose(): void;
}) {
  const [text, setText] = useState(value);
  const [chosen, choose] = useState("");
  const [title, setTitle] = useState<string | null>(null); // null: not sharing
  const share = useTrainingWrite("POST");
  const q = useTrainings();
  const model = q.data?.trainings.find((t) => t.id === chosen);
  // A document stays in the library: the session says where to find it.
  const pointer = model?.files.length && `Document dans le cahier : ${model.title}`;
  const next = model && [text.trim(), model.content, pointer].filter(Boolean).join("\n\n");
  const tooLong = !!next && next.length > 4000;
  return (
    <Sheet open onClose={onClose} title="Entraînement de la séance">
      <div className="space-y-4">
        {q.isError ? (
          <p role="status" className="text-sm text-muted">
            Cahier indisponible hors ligne. Tu peux écrire l’entraînement à la main.
          </p>
        ) : (
          <div className="space-y-2">
            <Select
              label="Séance type du cahier"
              value={chosen}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Choisir…</option>
              {q.data?.trainings.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} · {t.authorName}
                </option>
              ))}
            </Select>
            {model && <TrainingFiles files={model.files} />}
            <Button
              variant="secondary"
              className="w-full"
              disabled={!next || tooLong}
              onClick={() => {
                setText(next!);
                choose("");
              }}
            >
              {text.trim() ? "Ajouter à la suite" : "Utiliser cette séance type"}
            </Button>
            {tooLong && (
              <p role="alert" className="text-sm text-danger">
                Le texte dépasserait 4 000 caractères. Raccourcis-le d’abord.
              </p>
            )}
          </div>
        )}
        <TrainingText label="Entraînement" value={text} onChange={setText} />
        {!q.isError &&
          !!text.trim() &&
          (title === null ? (
            <Button variant="ghost" className="w-full" onClick={() => setTitle("")}>
              Garder ce texte dans le cahier
            </Button>
          ) : (
            <div className="space-y-2 rounded-xl border border-line p-3">
              <Input
                label="Titre dans le cahier"
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <p className="text-sm text-muted">Tous les entraîneurs pourront le lire.</p>
              <Button
                variant="secondary"
                className="w-full"
                loading={share.isPending}
                disabled={!title.trim()}
                onClick={() =>
                  share.mutate(
                    { body: { title, content: text } },
                    { onSuccess: () => setTitle(null) },
                  )
                }
              >
                Ajouter au cahier
              </Button>
              <ErrorNote error={share.error} />
            </div>
          ))}
        {share.isSuccess && title === null && (
          <p role="status" className="font-medium text-ok">
            Ajouté au cahier.
          </p>
        )}
        <div className="grid gap-3">
          <Button onClick={() => onSave(text.trim() || null)}>Enregistrer</Button>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
