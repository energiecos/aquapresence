import { useId, type InputHTMLAttributes } from "react";
import { cn } from "../../lib/cn";

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | null };

export function Input({ label, error, className, id, ...rest }: Props) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block font-medium">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${inputId}-err` : undefined}
        className={cn(
          "min-h-12 w-full rounded-lg border bg-surface px-4 text-base text-fg",
          error ? "border-danger" : "border-line",
          className,
        )}
        {...rest}
      />
      {error && (
        <p id={`${inputId}-err`} className="font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
