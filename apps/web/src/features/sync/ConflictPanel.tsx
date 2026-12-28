import { formatDateFr } from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { resolveConflict, useConflicts, type Conflict } from "../../db/repository";
import { syncNow } from "../../db/sync";
import { useAuth } from "../auth/AuthContext";

const title = ({ serverState: s, message }: Conflict) =>
  s?.coachName ? `Séance prise en charge par ${s.coachName}` : message;

/** Unsent input rejected by the server. With `sessionId`: the banner of that roll-call screen; without: all of them (Profil). */
export function ConflictPanel({ sessionId }: { sessionId?: string }) {
  const { user } = useAuth();
  const conflicts = useConflicts(sessionId);
  const [asking, setAsking] = useState<Conflict | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!user || !conflicts.length) return null;

  const run = async (c: Conflict, action: "discard" | "takeover-and-resend") => {
    setError(null);
    try {
      await resolveConflict(user, c.key, action);
      void syncNow(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action impossible.");
    }
  };

  return (
    <section aria-label="Conflits de synchronisation" className="space-y-3">
      {conflicts.map((c) => (
        <Card key={c.key} role="alert" className="space-y-3 border-warn">
          {c.session && (
            <p className="text-sm text-muted">
              {c.groupName} · {formatDateFr(`${c.session.date}T12:00:00Z`)} {c.session.startTime}
            </p>
          )}
          <p className="font-semibold">
            ⚠️ {title(c)} — tes saisies n'ont pas été envoyées
            {c.serverState?.locked && " (affectation imposée par l'administrateur)"}.
          </p>
          <div className="grid gap-2">
            {c.canResend && (
              <Button onClick={() => void run(c, "takeover-and-resend")}>
                Reprendre et renvoyer
              </Button>
            )}
            <Button variant="secondary" onClick={() => setAsking(c)}>
              Abandonner mes saisies
            </Button>
          </div>
        </Card>
      ))}
      {error && (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={!!asking}
        title="Abandonner tes saisies ?"
        message="Elles seront supprimées de ce téléphone et ne seront jamais envoyées."
        confirmLabel="Abandonner"
        danger
        onConfirm={() => {
          if (asking) void run(asking, "discard");
          setAsking(null);
        }}
        onCancel={() => setAsking(null)}
      />
    </section>
  );
}
