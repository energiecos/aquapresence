import {
  MAX_IMPORT_ROWS,
  importSwimmersResponse,
  type AdminGroup,
  type ImportSwimmersResponse,
} from "@aquapresence/shared";
import { useEffect, useRef, useState } from "react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Icon } from "../../components/ui/Icon";
import { Select } from "../../components/ui/Select";
import { api } from "../../lib/api";
import { saveBlob } from "../../lib/download";
import { useAdminWrite } from "./query";
import { CSV_TEMPLATE, readSwimmerCsv } from "./swimmerCsv";
import { ErrorNote } from "./ui";

const PATH = "/swimmers/import";
type Preview = ImportSwimmersResponse & Awaited<ReturnType<typeof readSwimmerCsv>>;
const downloadTemplate = () =>
  saveBlob(new Blob([CSV_TEMPLATE], { type: "text/csv;charset=utf-8" }), "modele-nageurs.csv");

function Review({ preview }: { preview: Preview }) {
  const { rows, results, ignored } = preview;
  const [issuesOnly, setIssuesOnly] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const errors = results.filter((r) => r.status === "error").length;
  const duplicates = results.filter((r) => r.status === "duplicate").length;
  const updates = results.filter((r) => r.status === "update").length;
  const ready = rows.length - errors - duplicates - updates;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 ref={heading} tabIndex={-1} className="text-lg font-bold">
          Aperçu de l’import
        </h3>
        <div role="status" className="flex flex-wrap gap-2">
          <Badge tone="ok">{ready} à ajouter</Badge>
          {updates > 0 && (
            <Badge tone="ok">
              {updates} contact{updates > 1 ? "s" : ""} à compléter
            </Badge>
          )}
          {duplicates > 0 && (
            <Badge tone="warn">
              {duplicates} doublon{duplicates > 1 ? "s ignorés" : " ignoré"}
            </Badge>
          )}
          {errors > 0 && (
            <Badge tone="danger">
              {errors} erreur{errors > 1 ? "s" : ""}
            </Badge>
          )}
        </div>
      </div>
      {ignored.length > 0 && (
        <p className="text-sm text-warn wrap-anywhere">Colonnes ignorées — {ignored.join(", ")}</p>
      )}
      {errors > 0 && (
        <p role="alert" className="text-danger">
          Corrige les erreurs puis vérifie à nouveau le fichier. Aucun membre ajouté.
        </p>
      )}
      {duplicates > 0 && (
        <p className="text-sm text-muted">
          Vérifie les homonymes. Un doublon ne change rien à la fiche existante.
        </p>
      )}
      {errors + duplicates > 0 && ready + updates > 0 && (
        <label className="flex min-h-11 items-center gap-2 font-medium">
          <input
            type="checkbox"
            className="size-5"
            checked={issuesOnly}
            onChange={(e) => setIssuesOnly(e.target.checked)}
          />
          Voir seulement les erreurs et doublons
        </label>
      )}
      <ul
        className="max-h-[45dvh] divide-y divide-line/50 overflow-y-auto rounded-xl border border-line/60"
        aria-label="Membres du fichier"
      >
        {rows.map((row, i) => {
          const result = results[i];
          if (issuesOnly && (result.status === "ready" || result.status === "update")) return null;
          return (
            <li
              key={row.line}
              className="grid gap-1 px-3 py-3 text-sm wrap-anywhere md:grid-cols-[5rem_1.2fr_1fr_1.2fr] md:items-center md:gap-3"
            >
              <span className="text-muted">Ligne {row.line}</span>
              <span className="font-semibold">
                {row.lastName} {row.firstName}
                {row.birth && <span className="block font-normal text-muted">{row.birth}</span>}
                {result.contact && (
                  <span className="block font-normal text-muted">
                    {result.contact.name} · {result.contact.phone}
                  </span>
                )}
              </span>
              <span>{result.groupName || "Groupe manquant"}</span>
              <span
                className={
                  result.status === "ready" || result.status === "update"
                    ? "text-ok"
                    : result.status === "error"
                      ? "text-danger"
                      : "text-warn"
                }
              >
                {result.message ?? "À ajouter"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ImportSwimmers({
  groups,
  onClose,
  onCreateGroup,
}: {
  groups: AdminGroup[];
  onClose(): void;
  onCreateGroup(): void;
}) {
  const [file, setFile] = useState<File>();
  const [groupId, setGroupId] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<Error | null>(null);
  const save = useAdminWrite("POST", importSwimmersResponse);
  const busy = checking || save.isPending;
  const defaultGroupId = groupId || undefined;

  const [ack, setAck] = useState(false);
  const homonyms = preview?.results.filter((r) => r.status === "ready" && r.message).length ?? 0;
  function reset() {
    setAck(false);
    setFailure(null);
    setPreview(undefined);
  }
  async function check() {
    if (!file || busy) return;
    reset();
    setChecking(true);
    try {
      const parsed = await readSwimmerCsv(file);
      const review = await api(`/api/admin${PATH}`, {
        body: { rows: parsed.rows, defaultGroupId },
        schema: importSwimmersResponse,
      });
      setPreview({ ...parsed, ...review });
    } catch (e) {
      setFailure(e instanceof Error ? e : new Error("Fichier illisible."));
    } finally {
      setChecking(false);
    }
  }
  function commit() {
    if (!preview?.confirmation || busy || (homonyms && !ack)) return;
    save.mutate(
      {
        path: PATH,
        body: { rows: preview.rows, defaultGroupId, confirmation: preview.confirmation },
      },
      {
        onSuccess: () => {
          reset();
          setFile(undefined);
        },
        onError: (e) => {
          setPreview(undefined);
          setFailure(e);
        },
      },
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Importer des membres</h2>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          <Icon name="arrow" className="size-5 rotate-180" />
          Retour aux groupes
        </Button>
      </div>
      {save.isSuccess ? (
        <Card className="space-y-4">
          <p role="status" className="font-semibold text-ok">
            Import terminé. {save.data.created} membre
            {save.data.created > 1 ? "s ajoutés" : " ajouté"}.
            {save.data.updated > 0 &&
              ` ${save.data.updated} contact${save.data.updated > 1 ? "s" : ""} d’urgence ajouté${save.data.updated > 1 ? "s" : ""} à des fiches existantes.`}
            {save.data.newGroups.length > 0 &&
              " " +
                save.data.newGroups.length +
                (save.data.newGroups.length === 1 ? " groupe créé." : " groupes créés.")}
          </p>
          <Button onClick={() => save.reset()}>Importer un autre fichier</Button>
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 flex-1 basis-64">
                <strong>Nom</strong> et <strong>Prénom</strong> sont obligatoires. La date de
                naissance et le groupe sont facultatifs. Les nouveaux groupes du fichier seront
                créés à la confirmation. Le contact d’urgence et son téléphone complètent aussi les
                fiches déjà créées qui n’en ont pas.
              </p>
              <Button variant="ghost" onClick={downloadTemplate}>
                <Icon name="download" />
                Télécharger le modèle
              </Button>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <Input
                  label="Fichier CSV"
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                  disabled={busy}
                  className="min-w-0 py-2 file:mr-3 file:cursor-pointer file:font-semibold file:text-brand"
                  onChange={(e) => {
                    reset();
                    setFile(e.target.files?.[0]);
                  }}
                />
                <p className="text-sm text-muted">
                  {MAX_IMPORT_ROWS} membres et 256 Kio maximum. Utilise le format JJ/MM/AAAA ou
                  l’année seule.
                </p>
              </div>
              <div className="min-w-0 space-y-1">
                <Select
                  label="Groupe par défaut"
                  value={groupId}
                  disabled={busy}
                  onChange={(e) => {
                    reset();
                    setGroupId(e.target.value);
                  }}
                >
                  <option value="">Utiliser les groupes du fichier</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
                <p className="text-sm text-muted">
                  Ce groupe s’applique uniquement si la colonne Groupe est absente ou vide.
                </p>
              </div>
            </div>
            <ErrorNote error={failure} />
            {!preview?.confirmation && (
              <div className="flex flex-wrap gap-2">
                <Button
                  className="w-full sm:w-auto"
                  disabled={!file}
                  loading={checking}
                  onClick={() => void check()}
                >
                  Vérifier le fichier
                </Button>
                <Button variant="secondary" disabled={busy} onClick={onCreateGroup}>
                  <Icon name="plus" />
                  Nouveau groupe
                </Button>
              </div>
            )}
          </Card>
          {preview && (
            <Card className="space-y-4">
              {preview.newGroups.length > 0 && (
                <div className="break-words">
                  <h3 className="font-semibold">Groupes à créer ({preview.newGroups.length})</h3>
                  <p className="max-h-40 overflow-auto">{preview.newGroups.join(" · ")}</p>
                </div>
              )}
              <Review preview={preview} />
              {homonyms > 0 && (
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0"
                    checked={ack}
                    onChange={(e) => setAck(e.target.checked)}
                  />
                  <span>
                    J’ai vérifié les {homonyms} lignes avec homonymes dans un autre groupe. Les
                    fiches seront distinctes. Je pourrai les relier depuis le dossier individuel
                    après vérification.
                  </span>
                </label>
              )}
              {preview.confirmation && (
                <div className="flex flex-wrap justify-end gap-3">
                  <Button variant="secondary" disabled={busy} onClick={reset}>
                    Annuler
                  </Button>
                  <Button disabled={homonyms > 0 && !ack} loading={save.isPending} onClick={commit}>
                    <Icon name="upload" />
                    Importer
                  </Button>
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
