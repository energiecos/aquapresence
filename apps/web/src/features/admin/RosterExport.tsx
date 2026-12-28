import { type AdminGroup, toParisDate } from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { api } from "../../lib/api";
import { saveBlob, canShareFile, shareFile } from "../../lib/download";

export function RosterExport({
  groups,
}: {
  groups: Pick<AdminGroup, "id" | "name" | "archived">[];
}) {
  const [open, setOpen] = useState(false);
  const [groupId, choose] = useState("");
  const [asOf, onDate] = useState(toParisDate(new Date().toISOString()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ parts: string[]; count: number }>();
  function reset() {
    setError("");
    setResult(undefined);
  }
  async function prepare() {
    setBusy(true);
    reset();
    try {
      setResult(
        await api("/api/admin/roster/export", { body: { groupId: groupId || undefined, asOf } }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          choose("");
          reset();
          setOpen(true);
        }}
      >
        Exporter les nageurs
      </Button>
      <Sheet
        open={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        title="Liste pour la prochaine saison"
      >
        <div className="space-y-4">
          <p>
            Inscriptions actives à la date choisie et fiches sans dates, avec nom, prénom, naissance
            et groupe. Chaque fichier CSV peut être réimporté.
          </p>
          <label className="block">
            Date des effectifs
            <input
              className="block min-h-11 w-full rounded-xl border border-line bg-surface p-2"
              type="date"
              disabled={busy}
              value={asOf}
              onChange={(e) => {
                onDate(e.target.value);
                reset();
              }}
            />
          </label>
          <Select
            label="Groupe"
            value={groupId}
            disabled={busy}
            onChange={(e) => {
              choose(e.target.value);
              reset();
            }}
          >
            <option value="">Tous les groupes actifs autorisés</option>
            {groups
              .filter((g) => !g.archived)
              .map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
          </Select>
          <Button disabled={!asOf} loading={busy} onClick={() => void prepare()}>
            Préparer le CSV
          </Button>
          {result && (
            <p role="status">
              {result.count} nageur(s) · {result.parts.length} fichier(s)
            </p>
          )}
          {result?.parts.map((text, i) => {
            const file = new Blob([text], { type: "text/csv;charset=utf-8" });
            const name =
              "nageurs-" + toParisDate(new Date().toISOString()) + "-" + (i + 1) + ".csv";
            return (
              <div key={name} className="flex flex-wrap gap-2">
                <Button onClick={() => saveBlob(file, name)}>Télécharger {name}</Button>
                {canShareFile(file, name) && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void shareFile(file, name).catch(() => setError("Partage impossible."))
                    }
                  >
                    Partager
                  </Button>
                )}
              </div>
            );
          })}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
        </div>
      </Sheet>
    </>
  );
}
