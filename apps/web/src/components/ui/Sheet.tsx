import { cn } from "../../lib/cn";
import { Icon } from "./Icon";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";

/** True under the device lock: an open modal would make the lock screen inert. */
export const Covered = createContext(false);

type Props = {
  open: boolean;
  onClose(): void;
  title: string;
  wide?: boolean; // for a document
  children: ReactNode;
};

/** Bottom sheet on the native <dialog>: focus trap, Esc and inert background come for free. */
export function Sheet({ open, onClose, title, wide, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const covered = useContext(Covered);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const shown = open && !covered;
    if (shown && !d.open) d.showModal();
    if (!shown && d.open) d.close();
  }, [open, covered]);

  return (
    <dialog
      ref={ref}
      onClose={(e) => {
        // React passes on the « close » of a window opened from this one.
        if (e.target === ref.current && !covered) onClose(); // covered: hidden by the lock
      }}
      onClick={(e) => {
        if (e.target !== ref.current) return;
        const bounds = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < bounds.left ||
          e.clientX > bounds.right ||
          e.clientY < bounds.top ||
          e.clientY > bounds.bottom
        )
          onClose();
      }}
      aria-label={title}
      className={cn(
        "sheet bg-surface text-fg backdrop:bg-slate-950/55",
        wide ? "max-w-5xl" : "max-w-lg",
      )}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="min-w-0 text-xl font-bold wrap-anywhere">{title}</h2>
        <button
          type="button"
          className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-bg"
          onClick={onClose}
          aria-label="Fermer la fenêtre"
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
