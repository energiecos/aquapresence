import { cn } from "../../lib/cn";
import { Icon } from "./Icon";

export function SearchBox({
  label,
  placeholder = label,
  value,
  onChange,
  className,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChange(v: string): void;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "flex items-center gap-2 rounded-xl border border-line bg-surface px-4 text-muted focus-within:ring-2 focus-within:ring-brand",
        className,
      )}
    >
      <Icon name="search" className="size-5 shrink-0" />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        className="min-h-12 min-w-0 flex-1 text-fg outline-none"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
