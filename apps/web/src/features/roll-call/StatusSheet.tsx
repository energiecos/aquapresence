import { PrivacyHint } from "../../components/ui/PrivacyHint";
import type { Attendance, AttendanceStatus, Swimmer } from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Sheet } from "../../components/ui/Sheet";
import { EmergencyContact } from "../groups/EmergencyContact";
import { STATUS_LABEL } from "./SwimmerRow";

type Props = {
  swimmer: Swimmer;
  mark?: Attendance;
  readOnly?: boolean; // only the contact: the call belongs to a colleague
  onSave(status: AttendanceStatus, comment: string | null): void;
  onAway(): void; // dates told in advance
  onTry?(): void; // send them to try another group
  onClose(): void;
};

/** Excused / late + comment (mounted only while open: the form always starts from the current mark). */
export function StatusSheet({ swimmer, mark, readOnly, onSave, onAway, onTry, onClose }: Props) {
  const [status, setStatus] = useState<AttendanceStatus>(mark?.status ?? "excuse");
  const [comment, setComment] = useState(mark?.comment ?? "");
  return (
    <Sheet open onClose={onClose} title={`${swimmer.firstName} ${swimmer.lastName}`}>
      <div className="mb-4">
        <EmergencyContact swimmer={swimmer} />
      </div>
      {!readOnly && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3" role="radiogroup" aria-label="Statut">
            {(Object.keys(STATUS_LABEL) as AttendanceStatus[]).map((s) => (
              <Button
                key={s}
                role="radio"
                aria-checked={status === s}
                variant={status === s ? "primary" : "secondary"}
                onClick={() => setStatus(s)}
              >
                {STATUS_LABEL[s]}
              </Button>
            ))}
          </div>
          <Input
            label="Commentaire (facultatif)"
            value={comment}
            maxLength={200}
            onChange={(e) => setComment(e.target.value)}
          />
          <PrivacyHint value={comment} />
          <p className="mt-2 mb-4 text-sm text-muted">
            Pas d'information médicale dans les commentaires.
          </p>
          <div className="grid gap-3">
            <Button onClick={() => onSave(status, comment.trim() || null)}>Enregistrer</Button>
            <Button variant="secondary" onClick={onClose}>
              Annuler
            </Button>
            <Button variant="ghost" onClick={onAway}>
              Absence annoncée à l’avance
            </Button>
          </div>
        </>
      )}
      {onTry && (
        <Button variant="ghost" className="mt-3 w-full" onClick={onTry}>
          Tester dans un autre groupe
        </Button>
      )}
    </Sheet>
  );
}
