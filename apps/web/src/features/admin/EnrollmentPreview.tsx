import { dayFr } from "@aquapresence/shared";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { EnrollmentReport } from "@aquapresence/shared";
import { Button } from "../../components/ui/Button";
import { Sheet } from "../../components/ui/Sheet";
import { api } from "../../lib/api";
import { Async } from "./ui";

export function EnrollmentPreview() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Vérifier les inscriptions
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Diagnostic des inscriptions">
        {open && <Report />}
      </Sheet>
    </>
  );
}
function Report() {
  const q = useQuery({
    queryKey: ["admin", "enrollment-preview"],
    queryFn: () => api<EnrollmentReport>("/api/admin/swimmers/enrollment-preview"),
    gcTime: 0,
    retry: false,
  });
  return (
    <Async q={q}>
      {(r) => (
        <div className="space-y-4">
          <p>
            Simulation en lecture seule. Les inscriptions déjà reliées par le bureau comptent pour
            une seule personne. Aucune modification des appels.
          </p>
          <dl className="grid grid-cols-2 gap-3">
            {Object.entries({
              "Personnes provisoires": r.people,
              "Dont fiches archivées": r.archived,
              "Inscriptions possibles": r.enrollments,
              "Périodes à vérifier": r.unknownPeriods,
              "Saisons à identifier": r.unknownSeasons,
              "Pointages conservés": r.marks,
            }).map(([label, n]) => (
              <div key={label} className="rounded-xl border border-line p-3">
                <dt className="text-sm">{label}</dt>
                <dd className="text-xl font-bold">{n}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-muted">
            Une inscription possible par fiche, groupe et saison observés. Si aucune période ni
            aucun appel ne documente le groupe de la fiche, une inscription sans saison est ajoutée
            au décompte. Les {r.anonymized} fiches anonymisées sont exclues des rapprochements.
          </p>
          <h3 className="font-bold">Homonymes à examiner ({r.candidates.length})</h3>
          {r.candidates.map((c) => (
            <ul key={c[0]!.id} className="border-l-4 border-brand pl-3">
              {c.map((m) => (
                <li key={m.id}>
                  {m.name} · {m.year ?? "Année inconnue"} · {m.group}
                  {m.archived ? " · archivée" : ""}
                </li>
              ))}
            </ul>
          ))}
          <details>
            <summary className="font-bold cursor-pointer">
              Historique observé ({r.evidence.length})
            </summary>
            <p className="text-sm text-muted">
              Les dates des pointages, absences incluses, ne prouvent ni l’entrée ni le départ du
              groupe. Seules les dates saisies dans le dossier confirment une période.
            </p>
            {r.evidence.map((e, i) => (
              <div key={i} className="border-b border-line py-3">
                <strong>
                  {e.name} · {e.group}
                </strong>
                {!e.current && " · autre groupe"}
                <p>
                  {e.season} · {e.marks} pointage(s)
                </p>
                <p>
                  {dayFr(e.first)} – {dayFr(e.last)}
                </p>
              </div>
            ))}
          </details>
        </div>
      )}
    </Async>
  );
}
