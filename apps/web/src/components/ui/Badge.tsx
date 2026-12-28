import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn";

const TONES = {
  neutral: "bg-muted/10 text-muted",
  ok: "bg-ok/10 text-ok",
  warn: "bg-warn/10 text-warn",
  danger: "bg-danger/10 text-danger",
  brand: "bg-brand/10 text-brand",
};

export function Badge({
  tone = "neutral",
  className,
  ...rest
}: HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof TONES }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-sm font-semibold",
        TONES[tone],
        className,
      )}
      {...rest}
    />
  );
}
