import { canAccess, type Permission, type User } from "@aquapresence/shared";
import type { IconName } from "../../components/ui/Icon";

/** `permission`: granted accounts and administrators. `office`: administrators only. Neither: everybody. */
type Page = { to: string; label: string; icon?: IconName; permission?: Permission; office?: true };
export type Section = { to: string; label: string; icon: IconName; pages: Page[] };

// One menu for every account: each one only gets what they may open. Neighbours are tabs of one entry.
const SECTIONS: Omit<Section, "to">[] = [
  { label: "Aujourd’hui", icon: "calendar", pages: [{ to: "/", label: "Aujourd’hui" }] },
  {
    label: "Planning",
    icon: "schedule",
    pages: [
      { to: "/planning", label: "Semaine" },
      { to: "/admin/fermetures", label: "Fermetures", permission: "closures" },
      { to: "/admin/lignes", label: "Lignes d’eau", office: true },
      { to: "/admin/saisons", label: "Saisons", office: true },
      { to: "/admin/prevision", label: "Simulations", office: true },
    ],
  },
  {
    label: "Groupes",
    icon: "groups",
    pages: [
      { to: "/groupes", label: "Groupes" },
      { to: "/essais", label: "Essais" },
      { to: "/admin/inscriptions", label: "Liste d’attente et stages", office: true },
      { to: "/admin/dossiers", label: "Dossiers", office: true },
    ],
  },
  { label: "Cahier", icon: "edit", pages: [{ to: "/entrainements", label: "Cahier" }] },
  {
    label: "Messages",
    icon: "messages",
    pages: [
      { to: "/messages", label: "Messages" },
      { to: "/remplacements", label: "Remplacements" },
      { to: "/admin/alertes", label: "Annonces", permission: "notices" },
    ],
  },
  {
    label: "Bilans",
    icon: "history",
    pages: [
      { to: "/historique", label: "Présences" },
      { to: "/historique/absences", label: "Absences" },
      { to: "/historique/saison", label: "Saison" },
    ],
  },
  {
    label: "Heures et budget",
    icon: "dashboard",
    pages: [{ to: "/admin/tresorerie", label: "Heures et budget", permission: "payroll" }],
  },
  {
    label: "Réglages",
    icon: "settings",
    pages: [
      { to: "/admin/entraineurs", label: "Comptes et droits", icon: "admin", office: true },
      { to: "/admin/club", label: "Identité du club", icon: "club", office: true },
      { to: "/admin/sauvegardes", label: "Sauvegardes", icon: "backup", office: true },
      { to: "/admin/supervision", label: "Supervision", icon: "dashboard", office: true },
      { to: "/admin/journal", label: "Sécurité et journal", icon: "log", office: true },
      { to: "/admin/versions", label: "À propos et versions", icon: "history", office: true },
    ],
  },
];
export const SETTINGS = "/reglages";

export function menu(user: User | null): Section[] {
  if (!user) return [];
  const admin = user.role === "admin";
  return SECTIONS.flatMap((s) => {
    const pages = s.pages.filter(
      (p) => admin || (!p.office && (!p.permission || canAccess(user, p.permission))),
    );
    return pages.length ? [{ ...s, pages, to: pages[0]!.to }] : [];
  });
}
/** At the bottom of a phone, the same for everybody; the other entries are under « Plus ». */
export const phoneTabs = (sections: Section[]) =>
  ["/", "/planning", "/groupes", "/messages"].flatMap((to) => sections.filter((s) => s.to === to));

export function sectionOf(sections: Section[], pathname: string) {
  return sections.find(
    (s) =>
      s.pages.some((p) => p.to === pathname) ||
      (s.to === "/groupes" && pathname.startsWith("/groupes/")) ||
      (s.to === "/" && pathname.startsWith("/appel/")) ||
      (s.icon === "settings" && pathname === SETTINGS),
  );
}

export function profileTitle(user: User | null) {
  if (user?.role === "admin") return "Administrateur";
  return {
    coach: "Entraîneur",
    sports: "Responsable sportif",
    secretary: "Secrétaire",
    treasurer: "Trésorier",
    president: "Président",
  }[user?.staffProfile ?? "coach"];
}
