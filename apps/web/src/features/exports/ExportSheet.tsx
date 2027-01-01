import { EXPORT_LAYOUTS, formatDateFr, validReportRange } from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { useActiveGroups, useCoaches } from "../../db/repository";
import { ApiError, apiFile } from "../../lib/api";
import { canShareFile, saveBlob, shareFile } from "../../lib/download";
import { isIos, isStandalone } from "../../lib/install";
import { PeriodPicker } from "../history/PeriodPicker";
import { rangeOf, type Period } from "../history/period";

const fr = (d: string) => formatDateFr(`${d}T12:00:00Z`);
const LAYOUTS: Record<(typeof EXPORT_LAYOUTS)[number], string> = {
  detail: "Détail (une ligne par présence)",
  matrix: "Matrice (nageurs × séances)",
  summary: "Synthèse",
};

function Checks({
  legend,
  items,
  picked,
  onChange,
}: {
  legend: string;
  items: { id: string; label: string }[];
  picked: Set<string>;
  onChange(s: Set<string>): void;
}) {
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  };
  return (
    <fieldset className="space-y-1">
      <legend className="font-medium">{legend}</legend>
      <p className="text-sm text-muted">
        {picked.size ? `${picked.size} choisi(s)` : "Sans sélection, tous sont inclus."}
      </p>
      <div className="max-h-48 overflow-y-auto">
        {items.map((i) => (
          <label key={i.id} className="flex min-h-12 items-center gap-3">
            <input
              type="checkbox"
              className="size-6"
              checked={picked.has(i.id)}
              onChange={() => toggle(i.id)}
            />
            {i.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The selection on screen, as a file: only the format is left to choose. */
export function ExportSheet({
  groupId,
  coachId,
  period: shown,
  onClose,
}: {
  groupId: string;
  coachId: string;
  period: Period;
  onClose(): void;
}) {
  const groups = useActiveGroups();
  const coaches = useCoaches();
  const [groupIds, setGroupIds] = useState(() => new Set(groupId ? [groupId] : []));
  const [coachIds, setCoachIds] = useState(() => new Set(coachId ? [coachId] : []));
  const [period, setPeriod] = useState(shown);
  const [format, setFormat] = useState<"xlsx" | "csv">("xlsx");
  const [layout, setLayout] = useState<(typeof EXPORT_LAYOUTS)[number]>("detail");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<{ blob: Blob; name: string } | null>(null);

  const { from, to } = rangeOf(period);
  const valid = validReportRange({ from, to });

  async function download() {
    setBusy(true);
    setError(null);
    setFile(null);
    try {
      const q = new URLSearchParams({ format, from, to });
      if (format === "csv") q.set("layout", layout);
      if (groupIds.size) q.set("groupIds", [...groupIds].join(","));
      if (coachIds.size) q.set("coachIds", [...coachIds].join(","));
      const f = await apiFile(`/api/exports?${q}`);
      setFile(f);
      // An installed iOS app handles <a download> badly: there the user taps « Partager » below instead.
      if (!(isIos() && isStandalone())) saveBlob(f.blob, f.name);
    } catch (e) {
      setError(
        e instanceof ApiError && e.is("NETWORK")
          ? "Hors ligne : l'export est généré par le serveur, reviens en ligne."
          : e instanceof Error
            ? e.message
            : "Export impossible.",
      );
    } finally {
      setBusy(false);
    }
  }

  const names = (ids: Set<string>, all: { id: string; label: string }[], none: string) =>
    ids.size
      ? all
          .filter((x) => ids.has(x.id))
          .map((x) => x.label)
          .join(", ")
      : none;
  const teams = groups.map((g) => ({ id: g.id, label: g.name }));
  const people = coaches.map((c) => ({ id: c.id, label: c.displayName }));
  return (
    <Sheet open title="Exporter les présences" onClose={onClose}>
      <div className="space-y-4">
        <p>
          <strong>{names(groupIds, teams, "Tous les groupes")}</strong>
          <span className="block text-sm text-muted">
            {names(coachIds, people, "Tous les entraîneurs")} · du {fr(from)} au {fr(to)}
          </span>
        </p>
        <details>
          <summary className="cursor-pointer py-2 font-semibold text-brand">
            Changer la sélection
          </summary>
          <div className="space-y-4 pt-2">
            <Checks legend="Groupes" items={teams} picked={groupIds} onChange={setGroupIds} />
            <Checks
              legend="Entraîneurs (responsables des séances)"
              items={people}
              picked={coachIds}
              onChange={setCoachIds}
            />
            <div className="flex flex-wrap items-center gap-2">
              <PeriodPicker value={period} onChange={setPeriod} />
            </div>
          </div>
        </details>
        <Select
          label="Format"
          value={format}
          onChange={(e) => setFormat(e.target.value as "xlsx" | "csv")}
        >
          <option value="xlsx">Excel (.xlsx, 5 onglets)</option>
          <option value="csv">CSV (UTF-8, séparateur « ; »)</option>
        </Select>
        {format === "csv" && (
          <Select
            label="Mise en page"
            value={layout}
            onChange={(e) => setLayout(e.target.value as typeof layout)}
          >
            {EXPORT_LAYOUTS.map((l) => (
              <option key={l} value={l}>
                {LAYOUTS[l]}
              </option>
            ))}
          </Select>
        )}
        {error && (
          <p role="alert" className="font-medium text-danger">
            {error}
          </p>
        )}
        <Button className="w-full" disabled={!valid} loading={busy} onClick={() => void download()}>
          Télécharger
        </Button>
        {file && (
          <Card className="space-y-3">
            <p className="break-all font-semibold">Fichier prêt : {file.name}</p>
            <div className="grid gap-2">
              <Button variant="secondary" onClick={() => saveBlob(file.blob, file.name)}>
                Enregistrer
              </Button>
              {canShareFile(file.blob, file.name) && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    shareFile(file.blob, file.name).catch(() => setError("Partage impossible."))
                  }
                >
                  Partager
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>
    </Sheet>
  );
}
