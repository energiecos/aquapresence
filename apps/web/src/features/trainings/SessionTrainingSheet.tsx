import { MAX_SESSION_FILES, type TrainingFile } from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { ErrorNote } from "../admin/ui";
import { FileRows, TrainingFiles } from "./TrainingFiles";
import { TrainingText } from "./TrainingText";
import { useTrainings, useTrainingWrite } from "./useTrainings";

/** What this session will do: a copy from the library, or free text. Saved on the device first. */
export function SessionTrainingSheet({
  value,
  attached,
  onSave,
  onClose,
}: {
  value: string;
  attached: TrainingFile[];
  onSave(text: string | null, files: TrainingFile[]): void;
  onClose(): void;
}) {
  const [text, setText] = useState(value);
  const [files, setFiles] = useState(attached);
  const [chosen, choose] = useState("");
  const [title, setTitle] = useState<string | null>(null); // null: not sharing
  const share = useTrainingWrite("POST");
  const q = useTrainings();
  const model = q.data?.trainings.find((t) => t.id === chosen);
  const next = model && [text.trim(), model.content].filter(Boolean).join("\n\n");
  const all = [
    ...files,
    ...(model?.files ?? []).filter((f) => !files.some((known) => known.id === f.id)),
  ];
  const problem =
    next && next.length > 4000
      ? "Le texte dépasserait 4 000 caractères. Raccourcis-le d’abord."
      : all.length > MAX_SESSION_FILES
        ? `Une séance garde ${MAX_SESSION_FILES} documents au maximum. Retires-en d’abord.`
        : "";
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
              disabled={!model || !!problem}
              onClick={() => {
                setText(next!);
                setFiles(all);
                choose("");
              }}
            >
              {text.trim() || files.length ? "Ajouter à la suite" : "Utiliser cette séance type"}
            </Button>
            {problem && (
              <p role="alert" className="text-sm text-danger">
                {problem}
              </p>
            )}
          </div>
        )}
        <TrainingText label="Entraînement" value={text} onChange={setText} />
        {!!files.length && (
          <fieldset className="space-y-2">
            <legend className="font-medium">Documents de la séance</legend>
            <FileRows
              files={files}
              onDrop={(gone) => setFiles(files.filter((f) => f.id !== gone.id))}
            />
          </fieldset>
        )}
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
          <Button onClick={() => onSave(text.trim() || null, files)}>Enregistrer</Button>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
