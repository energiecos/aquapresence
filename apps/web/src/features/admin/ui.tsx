import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/Button";

export function ErrorNote({ error }: { error: Error | null }) {
  return error ? (
    <p role="alert" className="font-medium text-danger">
      {error.message}
    </p>
  ) : null;
}

/** Loading / error (with retry) / content of a query. */
export function Async<T>({ q, children }: { q: UseQueryResult<T>; children(data: T): ReactNode }) {
  if (q.isPending) return <p className="text-muted">Chargement…</p>;
  if (q.isError) {
    return (
      <div className="space-y-3">
        <ErrorNote error={q.error} />
        <Button variant="secondary" onClick={() => void q.refetch()}>
          Réessayer
        </Button>
      </div>
    );
  }
  return <>{children(q.data)}</>;
}

export function CheckRow({
  label,
  checked,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  onChange(v: boolean): void;
}) {
  return (
    <label className="flex min-h-12 items-center gap-3">
      <input
        type="checkbox"
        className="size-6 shrink-0"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
