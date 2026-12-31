import {
  canEditTraining,
  MAX_LIBRARY,
  MAX_TRAINING_FILE,
  MAX_TRAINING_FILES,
  plain,
  trainingFileName,
  TRAINING_FILE_TYPES,
  type Training,
} from "@aquapresence/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { api, ApiError } from "../../lib/api";
import { Async, ErrorNote } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";
import { megabytes, TrainingFiles } from "./TrainingFiles";
import { TrainingText } from "./TrainingText";
import { useTrainings, useTrainingWrite } from "./useTrainings";

export function TrainingsPage() {
  const { user } = useAuth();
  const q = useTrainings();
  const [query, setQuery] = useState("");
  const [editing, edit] = useState<Training | "new" | null>(null);
  const [deleting, remove] = useState<Training | null>(null);
  const del = useTrainingWrite("DELETE");
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Cahier d’entraînement</h1>
        <Button onClick={() => edit("new")}>Nouvelle séance type</Button>
      </div>
      <p className="text-muted">
        Partagé entre tous les entraîneurs. Seuls son auteur et le bureau modifient une séance type.
        Pour l’utiliser, ouvre un appel puis « Préparer l’entraînement ».
      </p>
      <input
        type="search"
        aria-label="Rechercher une séance type"
        placeholder="Titre, contenu ou auteur"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="min-h-12 w-full rounded-xl border border-line bg-surface px-4"
      />
      <ErrorNote error={del.error} />
      <Async q={q}>
        {({ trainings }) => {
          const list = trainings.filter((t) =>
            plain(
              [t.title, t.authorName, t.content, ...t.files.map((f) => f.name)].join(" "),
            ).includes(plain(query.trim())),
          );
          const used = trainings.flatMap((t) => t.files).reduce((n, f) => n + f.size, 0);
          return !list.length ? (
            <Card>{trainings.length ? "Aucun résultat." : "Aucune séance type."}</Card>
          ) : (
            <>
              <ul className="grid gap-3 md:grid-cols-2">
                {list.map((t) => (
                  <li key={t.id}>
                    <Card className="space-y-2">
                      <h2 className="font-bold wrap-anywhere">{t.title}</h2>
                      <p className="text-sm text-muted">{t.authorName}</p>
                      <p className="whitespace-pre-wrap wrap-anywhere">{t.content}</p>
                      <TrainingFiles files={t.files} />
                      {user && canEditTraining(user, t) && (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            aria-label={`Modifier ${t.title}`}
                            onClick={() => edit(t)}
                          >
                            Modifier
                          </Button>
                          <Button
                            variant="ghost"
                            className="text-danger"
                            aria-label={`Supprimer ${t.title}`}
                            onClick={() => remove(t)}
                          >
                            Supprimer
                          </Button>
                        </div>
                      )}
                    </Card>
                  </li>
                ))}
              </ul>
              {used > 0 && (
                <p className="text-sm text-muted">
                  Documents : {megabytes(used)} utilisés sur {megabytes(MAX_LIBRARY)}.
                </p>
              )}
            </>
          );
        }}
      </Async>
      {editing && (
        <Editor item={editing === "new" ? undefined : editing} close={() => edit(null)} />
      )}
      <ConfirmDialog
        open={!!deleting}
        title="Supprimer cette séance type ?"
        message={`« ${deleting?.title ?? ""} » disparaît du cahier pour tout le monde, avec ses documents. Les séances qui l’utilisent gardent leur texte.`}
        danger
        confirmLabel="Supprimer"
        onCancel={() => remove(null)}
        onConfirm={() => {
          if (deleting) del.mutate({ id: deleting.id });
          remove(null);
        }}
      />
    </section>
  );
}

function Editor({ item, close }: { item?: Training; close(): void }) {
  const qc = useQueryClient();
  const [id, setId] = useState(item?.id);
  const [removed, setRemoved] = useState<string[]>([]);
  const [added, setAdded] = useState<File[]>([]);
  const [refused, refuse] = useState("");
  const [title, setTitle] = useState(item?.title ?? "");
  const [content, setContent] = useState(item?.content ?? "");
  const kept = (item?.files ?? []).filter((f) => !removed.includes(f.id));
  // The text first, then each document: after a failure, saving again resumes where it stopped.
  const save = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const body = { title, content };
      let training = id;
      if (training) await api("/api/trainings/" + training, { method: "PATCH", body });
      else {
        training = (await api<{ id: string }>("/api/trainings", { body })).id;
        setId(training);
      }
      for (const file of removed)
        await api("/api/training-files/" + file, { method: "DELETE", body: {} }).catch((e) => {
          if (!(e instanceof ApiError && e.is("NOT_FOUND"))) throw e; // already gone
        });
      for (const file of added) {
        await api(`/api/trainings/${training}/files?name=${encodeURIComponent(file.name)}`, {
          body: new Blob([file], { type: "application/octet-stream" }),
        });
        setAdded((list) => list.filter((f) => f !== file));
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["trainings"] }),
    onSuccess: close,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const add = (files: File[]) => {
    const bad = files.find(
      (f) => f.size > MAX_TRAINING_FILE || !trainingFileName.safeParse(f.name).success,
    );
    const problem = bad
      ? bad.size > MAX_TRAINING_FILE
        ? `${bad.name} dépasse ${megabytes(MAX_TRAINING_FILE)}.`
        : `${bad.name} n’est pas accepté. Enregistre-le en PDF.`
      : kept.length + added.length + files.length > MAX_TRAINING_FILES
        ? `${MAX_TRAINING_FILES} documents au maximum par séance type.`
        : "";
    refuse(problem);
    if (!problem) setAdded([...added, ...files]);
  };
  return (
    <Sheet open onClose={close} title={item ? "Modifier la séance type" : "Nouvelle séance type"}>
      <form onSubmit={submit} className="space-y-4">
        <Input
          label="Titre"
          required
          maxLength={100}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <TrainingText label="Contenu" value={content} onChange={setContent} />
        <fieldset className="space-y-2">
          <legend className="font-medium">Documents</legend>
          {[
            ...kept.map((f) => ({
              ...f,
              drop: () => setRemoved([...removed, f.id]),
            })),
            ...added.map((f, i) => ({
              id: `new-${i}`,
              name: f.name,
              size: f.size,
              drop: () => setAdded(added.filter((x) => x !== f)),
            })),
          ].map((f) => (
            <div key={f.id} className="flex items-center justify-between gap-2">
              <span className="wrap-anywhere">
                {f.name} <span className="text-sm text-muted">{megabytes(f.size)}</span>
              </span>
              <Button
                variant="ghost"
                className="shrink-0 text-danger"
                aria-label={`Retirer ${f.name}`}
                disabled={save.isPending}
                onClick={f.drop}
              >
                Retirer
              </Button>
            </div>
          ))}
          {kept.length + added.length < MAX_TRAINING_FILES && (
            <input
              type="file"
              multiple
              aria-label="Ajouter des documents"
              accept={Object.keys(TRAINING_FILE_TYPES)
                .map((e) => "." + e)
                .join()}
              disabled={save.isPending}
              className="block w-full min-w-0 truncate text-sm text-muted file:mr-3 file:min-h-11 file:rounded-lg file:bg-bg file:px-3 file:font-semibold file:text-brand"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                add(files);
              }}
            />
          )}
          {refused && (
            <p role="alert" className="text-sm text-danger">
              {refused}
            </p>
          )}
          <p className="text-sm text-muted">
            PDF, image, Word, Excel, PowerPoint ou LibreOffice, {megabytes(MAX_TRAINING_FILE)} au
            maximum. Pas de document avec des noms de nageurs ou des informations de santé.
          </p>
        </fieldset>
        <ErrorNote error={save.error} />
        <div className="grid gap-3">
          <Button
            type="submit"
            loading={save.isPending}
            disabled={!title.trim() || !(content.trim() || kept.length || added.length)}
          >
            Enregistrer
          </Button>
          <Button variant="secondary" onClick={close}>
            Annuler
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
