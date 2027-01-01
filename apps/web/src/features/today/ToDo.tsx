import { cn } from "../../lib/cn";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Icon } from "../../components/ui/Icon";

export type Task = {
  count: number;
  label: string;
  hint?: ReactNode;
  urgent?: boolean;
} & ({ to: string } | { onOpen(): void });

/** « À traiter »: what waits, with its number. A task without anything waiting is not shown. */
export function ToDo({ tasks, empty }: { tasks: Task[]; empty?: string }) {
  const shown = tasks.filter((t) => t.count > 0);
  if (!shown.length && !empty) return null;
  return (
    <section
      aria-label="À traiter"
      // On a phone, the office sees it before the sessions, unless nothing waits (TodayPage).
      className={cn("space-y-3", !shown.length && "max-xl:order-last")}
    >
      <h2 className="text-lg font-bold">À traiter</h2>
      <ul className="list">
        {!shown.length && <li className="line text-muted">{empty}</li>}
        {shown.map((t) => {
          const body = (
            <>
              <span
                className={cn(
                  "grid h-7 min-w-9 shrink-0 place-items-center rounded-lg px-1.5 text-sm font-bold",
                  t.urgent ? "bg-danger/10 text-danger" : "bg-warn/10 text-warn",
                )}
              >
                {t.count}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t.label}</span>
                {t.hint && <span className="block text-sm text-muted">{t.hint}</span>}
              </span>
              <Icon name="arrow" className="size-4 shrink-0 text-muted" />
            </>
          );
          return (
            <li key={t.label}>
              {"to" in t ? (
                <Link to={t.to} className="line focus-visible:-outline-offset-4">
                  {body}
                </Link>
              ) : (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  className="line focus-visible:-outline-offset-4"
                  onClick={t.onOpen}
                >
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
