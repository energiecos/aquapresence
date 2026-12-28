import { cn } from "../../lib/cn";

type Props = { name: string | null; locked?: boolean; className?: string };

/** Responsible coach: name + padlock when the admin imposed the assignment; muted when nobody is in charge. */
export function CoachChip({ name, locked, className }: Props) {
  return (
    <span
      className={cn(
        "inline-flex min-h-7 min-w-0 items-center gap-1.5 text-sm font-medium",
        name ? "text-muted" : "text-warn",
        className,
      )}
    >
      {name ?? "Sans responsable"}
      {locked && (
        <svg
          viewBox="0 0 24 24"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          role="img"
          aria-label="Imposée par l'administrateur"
        >
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      )}
    </span>
  );
}
