import {
  dateSchema,
  EXPORT_LAYOUTS,
  idSchema,
  seasonOf,
  toParisDate,
  validReportRange,
} from "@aquapresence/shared";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Select } from "../../components/ui/Select";
import { useActiveGroups, useCoaches } from "../../db/repository";
import { ApiError, apiFile } from "../../lib/api";
import { canShareFile, saveBlob, shareFile } from "../../lib/download";
import { isIos, isStandalone } from "../../lib/install";
import { useAuth } from "../auth/AuthContext";
import { PeriodPicker } from "../history/PeriodPicker";
import { rangeOf, type Period } from "../history/period";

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

export function ExportsPage() {
  const today = toParisDate(new Date().toISOString());
  const { user } = useAuth();
  const groups = useActiveGroups();
  const coaches = useCoaches();
  const [params] = useSearchParams();
  const initialIds = (name: string) => {
    const v = idSchema.safeParse(params.get(name));
    return new Set(v.success ? [v.data] : []);
  };
  const start = dateSchema.safeParse(params.get("from"));
  const end = dateSchema.safeParse(params.get("to"));
  const [groupIds, setGroupIds] = useState(() => initialIds("groupId"));
  const [coachIds, setCoachIds] = useState(() => initialIds("coachId"));
  const [period, setPeriod] = useState<Period>(
    start.success && end.success
      ? { kind: "custom", ref: today, custom: { from: start.data, to: end.data } }
      : {
          kind: "season",
          ref: today,
          custom: { from: seasonOf(today).from, to: today },
        },
  );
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

  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">Exports</h1>
      {user?.role === "coach" && (
        <p className="text-muted mb-4">
          Seuls les groupes dont tu es titulaire ou remplaçant sont inclus.
        </p>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card className="grid min-w-0 gap-5 xl:grid-cols-2">
          <Checks
            legend="Groupes"
            items={groups.map((g) => ({ id: g.id, label: g.name }))}
            picked={groupIds}
            onChange={setGroupIds}
          />
          <Checks
            legend="Entraîneurs (responsables des séances)"
            items={coaches.map((c) => ({ id: c.id, label: c.displayName }))}
            picked={coachIds}
            onChange={setCoachIds}
          />
          <div className="xl:col-span-2">
            <PeriodPicker value={period} onChange={setPeriod} />
          </div>
        </Card>
        <div className="min-w-0 space-y-4">
          <Card className="space-y-4">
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
          </Card>
          {error && (
            <p role="alert" className="font-medium text-danger">
              {error}
            </p>
          )}
          <Button
            className="w-full"
            disabled={!valid}
            loading={busy}
            onClick={() => void download()}
          >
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
      </div>
    </>
  );
}
