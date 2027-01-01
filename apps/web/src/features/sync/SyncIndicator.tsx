import { useOutboxCounts } from "../../db/repository";
import { restartSync, useSyncState } from "../../db/sync";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "../../lib/cn";

export function SyncIndicator({
  className,
  detailed = false,
}: {
  className?: string;
  detailed?: boolean;
}) {
  const { phase, error } = useSyncState();
  const queryClient = useQueryClient();
  const retry = () => {
    void restartSync();
    void queryClient.invalidateQueries();
  };
  const { pending, conflicts } = useOutboxCounts();
  const waiting = pending ? ` · ${pending} en attente` : "";
  const calm = phase === "idle" || phase === "syncing";
  const [tone, label] = conflicts
    ? ["bg-danger", `${conflicts} conflit${conflicts > 1 ? "s" : ""} à traiter`]
    : phase === "offline"
      ? ["bg-warn", `Hors ligne${waiting}`]
      : phase === "error"
        ? ["bg-danger", `Erreur de synchro${waiting}`]
        : phase === "auth"
          ? ["bg-danger", `Connexion requise${waiting}`]
          : pending
            ? ["bg-warn", `${pending} en attente`]
            : ["bg-ok", phase === "syncing" ? "Synchronisation…" : "Synchronisé"];
  return (
    <>
      <button
        type="button"
        onClick={retry}
        title="Synchroniser maintenant"
        aria-label={`${label}. Synchroniser maintenant`}
        className={cn(
          "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-2 text-xs font-medium text-muted hover:bg-bg sm:px-3 sm:text-sm",
          className,
        )}
      >
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", tone)} />
        {/* On a phone, one dot when all is well: a word only when something needs attention. */}
        <span
          aria-live="polite"
          className={cn(!detailed && calm && !pending && !conflicts && "max-sm:sr-only")}
        >
          {label}
        </span>
      </button>
      {detailed && (
        <div className="mt-3 w-full space-y-3">
          {error && (
            <p role="alert" className="break-words text-sm text-danger">
              {error}
            </p>
          )}
          <button
            type="button"
            className="min-h-12 w-full rounded-xl border border-line font-semibold text-brand"
            onClick={retry}
          >
            Relancer la synchronisation
          </button>
          <p className="text-sm text-muted">
            Les saisies en attente sont conservées sur cet appareil jusqu’à leur envoi.
          </p>
        </div>
      )}
    </>
  );
}
