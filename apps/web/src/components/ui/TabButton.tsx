import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

/** One tab of a `role="tablist"`. */
export function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "min-h-12 rounded-xl border-2 px-2 font-semibold",
        active ? "border-brand bg-brand text-on-brand" : "border-line text-fg",
      )}
    >
      {children}
    </button>
  );
}
