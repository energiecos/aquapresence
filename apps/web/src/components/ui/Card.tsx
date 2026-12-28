import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn";

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("panel rounded-2xl border border-line/65 bg-surface p-4 sm:p-5", className)}
      {...rest}
    />
  );
}
