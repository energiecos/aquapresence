import { cn } from "../../lib/cn";

type Waiting = { total: number; label: string };
/** What waits for this account, by page. */
export type Counts = Partial<Record<string, Waiting>>;

export function Count({ of, className }: { of?: Waiting; className?: string }) {
  if (!of?.total) return null;
  return (
    <span
      role="status"
      aria-label={`${of.total} ${of.label}`}
      className={cn(
        "grid h-5 min-w-5 place-items-center rounded-full bg-red-700 px-1 text-[11px] font-bold text-white",
        className,
      )}
    >
      {of.total > 99 ? "99+" : of.total}
    </span>
  );
}
