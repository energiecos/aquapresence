import type { ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/cn";

const VARIANTS = {
  primary: "bg-brand text-on-brand",
  secondary: "border border-line bg-surface text-fg",
  danger: "bg-danger text-bg",
  ghost: "text-brand",
};

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof VARIANTS;
  loading?: boolean;
};

export function Button({
  variant = "primary",
  loading,
  disabled,
  className,
  children,
  ...rest
}: Props) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "action inline-flex min-h-12 items-center justify-center gap-2 rounded-[.65rem] px-4 py-2 text-base font-semibold",
        "active:opacity-80 disabled:opacity-50",
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {loading ? "…" : children}
    </button>
  );
}
