import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toParisDate, sheetBoard, type SheetBoard, type SheetEntry } from "@aquapresence/shared";
import { api, apiFile } from "../../lib/api";
import { saveBlob } from "../../lib/download";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Button } from "../../components/ui/Button";
import { useAuth } from "../auth/AuthContext";
import { Async, CheckRow, ErrorNote } from "./ui";

const stateNames = {
  draft: "Brouillon",
  submitted: "À vérifier",
  approved: "Validé",
  locked: "Verrouillé",
  paid: "Règlement enregistré",
};
const actions = {
  save: "Enregistrer et recalculer",
  submit: "Transmettre au bureau",
  return: "Renvoyer pour correction",
  approve: "Valider le montant",
  lock: "Verrouiller ce mois",
  paid: "Enregistrer le règlement",
};
export function Timesheet({ coaches }: { coaches?: { id: string; displayName: string }[] }) {
  const { user } = useAuth();
  const [open, show] = useState(false),
    [month, setMonth] = useState(toParisDate(new Date().toISOString()).slice(0, 7)),
    [id, select] = useState("");
  const coachId = coaches ? id : user?.id;
  if (!user) return null;
  return (
    <Card className="space-y-3">
      <Button variant="secondary" onClick={() => show(!open)}>
        {open ? "Fermer le relevé" : coaches ? "Relevés mensuels" : "Mon relevé mensuel"}
      </Button>
      {open && (
        <>
          <p className="text-sm text-muted">
            Relevé par mois civil. Les séances terminées sont proposées avec leurs horaires
            planifiés. Les heures corrigées et exceptionnelles concernent uniquement ce relevé.
            Enregistre avant de changer de mois ou de compte.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {coaches && (
              <Select label="Compte du relevé" value={id} onChange={(e) => select(e.target.value)}>
                <option value="">Choisir</option>
                {coaches.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                  </option>
                ))}
              </Select>
            )}
            <Input
              label="Mois du relevé"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
          {coachId && month && (
            <Load key={coachId + month + user.id} owner={user.id} coachId={coachId} month={month} />
          )}
        </>
      )}
    </Card>
  );
}
function Load({ owner, coachId, month }: { owner: string; coachId: string; month: string }) {
  const url = "/api/timesheet?" + new URLSearchParams({ coachId, month });
  const q = useQuery({
    queryKey: ["timesheet", owner, url],
    gcTime: 0,
    staleTime: Infinity,
    networkMode: "always",
    retry: false,
    queryFn: ({ signal }) => api(url, { signal, schema: sheetBoard, syncOwner: owner }),
  });
  return <Async q={q}>{(data) => <Sheet initial={data} owner={owner} url={url} />}</Async>;
}

function Sheet({ initial, owner, url }: { initial: SheetBoard; owner: string; url: string }) {
  const [b, set] = useState(initial);
  const [rows, update] = useState(initial.sheet.entries);
  const [reason, justify] = useState(""),
    [paidOn, pay] = useState(b.today),
    [reference, ref] = useState(""),
    [confirmed, confirm] = useState(false);
  const qc = useQueryClient();
  const { sheet: s, manager, today } = b;
  const admin = useAuth().user?.role === "admin";
  // Only the coach concerned or an administrator fills in a draft (server rule ACL2-1).
  const draft = s.state === "draft" && (s.coachId === owner || admin),
    dirty = rows !== s.entries;
  const write = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: (action: keyof typeof actions) =>
      api("/api/timesheet", {
        syncOwner: owner,
        schema: sheetBoard,
        body: {
          coachId: s.coachId,
          month: s.month,
          action,
          confirmed: action === "save" || confirmed,
          token: b.token,
          entries: action === "save" || action === "submit" ? rows : undefined,
          reason,
          reference,
          paidOn: action === "paid" ? paidOn : undefined,
        },
      }),
    onSuccess: (r) => {
      set(r);
      update(r.sheet.entries);
      confirm(false);
      justify("");
      ref("");
      qc.setQueryData(["timesheet", owner, url], r);
    },
  });
  const download = useMutation({
    networkMode: "always",
    gcTime: 0,
    mutationFn: async () => {
      const result = await apiFile(url.replace("timesheet?", "timesheet.pdf?"), {
        syncOwner: owner,
      });
      saveBlob(result.blob, result.name);
    },
  });
  function edit(next: SheetEntry[]) {
    update(next);
    confirm(false);
    write.reset();
  }
  const button = (action: keyof typeof actions, disabled = false) => (
    <Button
      variant={action === "return" ? "secondary" : "primary"}
      disabled={disabled || (!confirmed && action !== "save")}
      onClick={() => write.mutate(action)}
    >
      {actions[action]}
    </Button>
  );
  return (
    <fieldset disabled={write.isPending} className="min-w-0 space-y-3">
      <div className="border-t border-line pt-3">
        <strong>
          {s.coach} · {stateNames[s.state]}
        </strong>
        <p className="text-lg font-bold">
          {Math.floor(s.minutes / 60)} h {String(s.minutes % 60).padStart(2, "0")} ·{" "}
          {(s.cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" })}
        </p>
        {dirty && (
          <p className="text-warn">
            Modifications en attente. Enregistre pour recalculer le total.
          </p>
        )}
        {s.missingMinutes > 0 && (
          <p className="text-danger">Montant partiel · {s.missingMinutes} min sans tarif</p>
        )}
        {b.changed && (
          <p role="alert" className="text-danger">
            {draft
              ? "Des séances ou des tarifs ont changé. Vérifie le nouveau calcul."
              : "Les sources ont changé. Le bureau doit renvoyer le relevé avant une nouvelle transmission."}
          </p>
        )}
        {s.review && <p className="break-words">Retour du bureau · {s.review}</p>}
        {s.paidOn && (
          <p>
            Réglé le {s.paidOn} · {s.reference}
          </p>
        )}
      </div>
      {rows.length === 0 && <p>Aucune heure terminée pour ce mois.</p>}
      {rows.map((entry, i) => {
        const patch = (fields: Partial<SheetEntry>) =>
          edit(rows.map((r, j) => (i === j ? { ...r, ...fields } : r)));
        return (
          <div key={i} className="space-y-2 rounded-lg border border-line p-3">
            {entry.sessionId || !draft ? (
              <strong>
                {entry.date} · {entry.label}
              </strong>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  label="Date d’intervention"
                  type="date"
                  value={entry.date}
                  onChange={(e) => patch({ date: e.target.value })}
                />
                <Input
                  label="Intitulé"
                  maxLength={180}
                  value={entry.label}
                  onChange={(e) => patch({ label: e.target.value })}
                />
              </div>
            )}
            {entry.sessionId && (
              <p className="text-sm text-muted">
                {entry.originalStart ? (
                  <>
                    Créneau actuel · {entry.originalStart} – {entry.originalEnd}
                    {(entry.start !== entry.originalStart || entry.end !== entry.originalEnd) && (
                      <strong className="text-warn"> · Écart à justifier</strong>
                    )}
                  </>
                ) : (
                  <strong className="text-warn">Sans créneau · Motif obligatoire</strong>
                )}
              </p>
            )}
            {draft ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Début réel"
                    type="time"
                    value={entry.start}
                    onChange={(e) => patch({ start: e.target.value })}
                  />
                  <Input
                    label="Fin réelle"
                    type="time"
                    value={entry.end}
                    onChange={(e) => patch({ end: e.target.value })}
                  />
                </div>
                {entry.sessionId ? (
                  <CheckRow
                    label="Exclure cette séance"
                    checked={entry.skip}
                    onChange={(skip) => patch({ skip })}
                  />
                ) : (
                  <Button variant="ghost" onClick={() => edit(rows.filter((_, j) => j !== i))}>
                    Retirer cette intervention
                  </Button>
                )}
                <Input
                  label="Motif si correction ou heure exceptionnelle"
                  maxLength={240}
                  value={entry.reason}
                  onChange={(e) => patch({ reason: e.target.value })}
                />
              </>
            ) : (
              <p className="break-words">
                {entry.skip ? "Exclue" : entry.start + " – " + entry.end} · {entry.reason}
              </p>
            )}
          </div>
        );
      })}
      {draft && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() =>
              edit([
                ...rows,
                {
                  date: today.startsWith(s.month) ? today : s.month + "-01",
                  sessionId: null,
                  start: "09:00",
                  end: "10:00",
                  originalStart: null,
                  originalEnd: null,
                  skip: false,
                  label: "",
                  reason: "",
                },
              ])
            }
          >
            Ajouter des heures exceptionnelles
          </Button>
          {button("save")}
        </div>
      )}
      {manager && s.state === "submitted" && (
        <Input
          label="Motif en cas de retour"
          maxLength={240}
          value={reason}
          onChange={(e) => {
            justify(e.target.value);
            confirm(false);
          }}
        />
      )}
      {manager && s.state === "locked" && (
        <div className="grid gap-3 md:grid-cols-2">
          <Input
            label="Date de règlement"
            type="date"
            max={today}
            value={paidOn}
            onChange={(e) => {
              pay(e.target.value);
              confirm(false);
            }}
          />
          <Input
            label="Référence du règlement"
            maxLength={100}
            value={reference}
            onChange={(e) => {
              ref(e.target.value);
              confirm(false);
            }}
          />
        </div>
      )}
      <p>
        Ce relevé ne déclenche aucun virement. La validation fige le montant et les lignes du mois
        pour cette personne.
      </p>
      {s.month === today.slice(0, 7) && s.state === "submitted" && (
        <p className="text-danger">
          Le mois est en cours. Les séances suivantes ne seront plus intégrées après validation.
        </p>
      )}
      {!dirty && (draft || (manager && s.state !== "paid")) && (
        <CheckRow
          checked={confirmed}
          onChange={confirm}
          label="Je confirme avoir vérifié ce relevé et l’action choisie."
        />
      )}
      <ErrorNote error={write.error ?? download.error} />
      {write.isSuccess && <p role="status">Relevé mis à jour.</p>}
      <div className="flex flex-wrap gap-2">
        {draft && button("submit", dirty || !s.minutes)}
        {manager && s.state === "submitted" && (
          <>
            {button("return", !reason.trim())}
            {button("approve", s.missingMinutes > 0 || b.changed)}
          </>
        )}
        {manager && s.state === "approved" && button("lock")}
        {manager && s.state === "locked" && button("paid", !reference.trim() || !paidOn)}
        <Button
          variant="secondary"
          loading={download.isPending}
          disabled={dirty}
          onClick={() => download.mutate()}
        >
          Télécharger le relevé PDF
        </Button>
      </div>
    </fieldset>
  );
}
