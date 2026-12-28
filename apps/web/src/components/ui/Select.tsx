import { useId, type SelectHTMLAttributes } from "react";
import { cn } from "../../lib/cn";

type Props = SelectHTMLAttributes<HTMLSelectElement> & { label: string };

export function Select({ label, className, id, children, ...rest }: Props) {
  const auto = useId();
  const selectId = id ?? auto;
  return (
    <div className="space-y-1.5">
      <label htmlFor={selectId} className="block font-medium">
        {label}
      </label>
      <select
        id={selectId}
        className={cn(
          "min-h-12 w-full rounded-lg border border-line bg-surface px-4 text-base text-fg",
          className,
        )}
        {...rest}
      >
        {children}
      </select>
    </div>
  );
}
