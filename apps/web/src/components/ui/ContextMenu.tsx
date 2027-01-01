import { useContext, useEffect, useRef, useState, type MouseEvent } from "react";
import { cn } from "../../lib/cn";
import { Icon, type IconName } from "./Icon";
import { Covered } from "./Sheet";

export type MenuItem = { label: string; icon?: IconName; danger?: boolean; onSelect(): void };
type Items = readonly (MenuItem | false | undefined)[];
type Opened = { title: string; items: MenuItem[]; x: number; y: number };

/**
 * One menu per screen: `on(title, items)` goes on what is right-clicked (long press on Android, menu key),
 * `open` answers a click, `view` is rendered once. iOS never fires `contextmenu`: whatever the menu offers
 * must also be reachable by a visible button.
 */
export function useContextMenu() {
  const [opened, setOpened] = useState<Opened | null>(null);
  const open = (e: MouseEvent<HTMLElement>, title: string, items: Items) => {
    e.preventDefault();
    e.stopPropagation(); // the innermost menu wins
    const box = e.currentTarget.getBoundingClientRect();
    // The keyboard gives no pointer position.
    const [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [box.left + 16, box.top + 16];
    setOpened({ title, items: items.filter((i) => !!i), x, y });
  };
  return {
    open,
    on: (title: string, items: Items) => ({
      onContextMenu: (e: MouseEvent<HTMLElement>) => open(e, title, items),
    }),
    view: opened && <Menu {...opened} onClose={() => setOpened(null)} />,
  };
}

/** Native <dialog>: Esc, focus trap and focus return come for free. Bottom sheet on a phone. */
function Menu({ title, items, x, y, onClose }: Opened & { onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const covered = useContext(Covered);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (covered) return onClose(); // the device lock must stay on top
    if (!d.open) d.showModal();
    if (window.matchMedia("(width >= 40rem)").matches) {
      d.style.left = `${Math.max(8, Math.min(x, window.innerWidth - d.offsetWidth - 8))}px`;
      d.style.top = `${Math.max(8, Math.min(y, window.innerHeight - d.offsetHeight - 8))}px`;
    }
  }, [covered]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="menu bg-surface text-fg"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current.close();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (e.target === ref.current) ref.current.close();
      }}
      onKeyDown={(e) => {
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]")];
        const at = all.indexOf(document.activeElement as HTMLElement);
        const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        all.at(to % all.length)?.focus();
      }}
    >
      <p className="px-3 pt-1 pb-2 text-sm font-semibold text-muted" aria-hidden="true">
        {title}
      </p>
      <div role="menu" aria-label={title}>
        {items.map((item, i) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={cn(
              "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left font-medium hover:bg-bg sm:min-h-10",
              item.danger && "text-danger",
              // What cannot be undone in one tap stands apart.
              item.danger &&
                i > 0 &&
                !items[i - 1]!.danger &&
                "mt-1 border-t border-line/60 sm:pt-1",
            )}
            onClick={() => {
              ref.current?.close(); // first: the action may open a sheet
              item.onSelect();
            }}
          >
            <Icon name={item.icon ?? "arrow"} className="size-4 shrink-0" />
            {item.label}
          </button>
        ))}
      </div>
    </dialog>
  );
}
