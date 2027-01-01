import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router";
import { Icon } from "../../components/ui/Icon";
import { useAuth } from "../auth/AuthContext";
import { SyncIndicator } from "../sync/SyncIndicator";
import { menu, sectionOf } from "./navigation";

/** The bar of the layout: each page fills it with its own title and actions. */
export const Bar = createContext<HTMLElement | null>(null);

/** Round button of the bar: 44 px, even on a phone. */
export const barButton =
  "grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-soft hover:text-brand";

export function PageHeader({
  title,
  subtitle,
  back,
  color,
  search = true,
  below,
  children,
}: {
  title?: string; // the menu entry by default
  subtitle?: ReactNode;
  back?: { to: string; label: string; phoneOnly?: boolean };
  color?: string;
  search?: boolean;
  below?: ReactNode;
  children?: ReactNode; // actions of the page
}) {
  const bar = useContext(Bar);
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (!bar) return null;
  return createPortal(
    <>
      <div className="app-width flex min-h-16 items-center gap-1">
        {back && (
          <Link
            to={back.to}
            aria-label={back.label}
            className={barButton + " -ml-3" + (back.phoneOnly ? " lg:hidden" : "")}
          >
            <Icon name="back" />
          </Link>
        )}
        {color && (
          <span className="mr-2 h-9 w-1 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold max-[24rem]:text-lg">
            {title ?? sectionOf(menu(user), pathname)?.label}
          </h1>
          {subtitle && <p className="truncate text-sm text-muted">{subtitle}</p>}
        </div>
        <SyncIndicator />
        {search && (
          <Link to="/recherche" className={barButton} aria-label="Rechercher dans le club">
            <Icon name="search" />
          </Link>
        )}
        {children}
      </div>
      {below}
    </>,
    bar,
  );
}
