import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router";
import { cn } from "../../lib/cn";
import { useAuth } from "../auth/AuthContext";
import { Count, type Counts } from "./Count";
import { menu, sectionOf } from "./navigation";

/** The neighbours of a page, as tabs. The settings are a list on a phone: see MorePage. */
export function PageLinks({ counts }: { counts: Counts }) {
  const { pathname } = useLocation();
  const section = sectionOf(menu(useAuth().user), pathname);
  const nav = useRef<HTMLElement>(null);
  // The open tab, even when it is beyond the edge of a phone.
  useEffect(() => {
    nav.current?.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);
  if (!section || section.pages.length < 2) return null;
  const exact = section.pages.some((p) => p.to === pathname);
  // A group is a panel of its list on a large screen, a page of its own on a phone.
  if (!exact && !pathname.startsWith("/groupes/")) return null;
  return (
    <nav
      ref={nav}
      aria-label={"Pages de la rubrique " + section.label}
      className={cn("page-tabs", (section.icon === "settings" || !exact) && "max-lg:hidden!")}
    >
      {section.pages.map((p) => (
        <NavLink end={p.to !== "/groupes"} key={p.to} to={p.to}>
          {p.label}
          <Count of={counts[p.to]} />
        </NavLink>
      ))}
    </nav>
  );
}
