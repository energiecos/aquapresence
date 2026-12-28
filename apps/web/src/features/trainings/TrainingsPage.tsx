import { plain, canEditTraining, type Training } from "@aquapresence/shared";
import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { Async, ErrorNote } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";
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
            plain(`${t.title} ${t.authorName} ${t.content}`).includes(plain(query.trim())),
          );
          return !list.length ? (
            <Card>{trainings.length ? "Aucun résultat." : "Aucune séance type."}</Card>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {list.map((t) => (
                <li key={t.id}>
                  <Card className="space-y-2">
                    <h2 className="font-bold wrap-anywhere">{t.title}</h2>
                    <p className="text-sm text-muted">{t.authorName}</p>
                    <p className="whitespace-pre-wrap wrap-anywhere">{t.content}</p>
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
          );
        }}
      </Async>
      {editing && (
        <Editor item={editing === "new" ? undefined : editing} close={() => edit(null)} />
      )}
      <ConfirmDialog
        open={!!deleting}
        title="Supprimer cette séance type ?"
        message={`« ${deleting?.title ?? ""} » disparaît du cahier pour tout le monde. Les séances qui l’utilisent gardent leur texte.`}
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
  const save = useTrainingWrite(item ? "PATCH" : "POST");
  const [title, setTitle] = useState(item?.title ?? "");
  const [content, setContent] = useState(item?.content ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ id: item?.id, body: { title, content } }, { onSuccess: close });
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
        <TrainingText label="Contenu" required value={content} onChange={setContent} />
        <ErrorNote error={save.error} />
        <div className="grid gap-3">
          <Button
            type="submit"
            loading={save.isPending}
            disabled={!title.trim() || !content.trim()}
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
