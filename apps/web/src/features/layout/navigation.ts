import { canAccess, type Permission, type User } from "@aquapresence/shared";
import type { IconName } from "../../components/ui/Icon";

export type Item = {
  to: string;
  label: string;
  icon: IconName;
  section?: string;
  permission?: Permission;
  delegatedOnly?: boolean;
  parent?: string;
};
export const mobile: Item[] = [
  { to: "/", label: "Aujourd’hui", icon: "calendar" },
  { to: "/planning", label: "Planning", icon: "schedule" },
  { to: "/groupes", label: "Groupes", icon: "groups" },
  { to: "/messages", label: "Messages", icon: "messages" },
  { to: "/profil", label: "Profil", icon: "account" },
];
export const personal: Item[] = [
  mobile[0]!,
  mobile[1]!,
  mobile[2]!,
  { to: "/entrainements", label: "Cahier d’entraînement", icon: "edit" },
  { to: "/historique", label: "Bilans et exports", icon: "history" },
  mobile[3]!,
];
const pages: Item[] = [
  { to: "/admin", label: "Tableau de bord", icon: "dashboard", section: "Pilotage" },
  {
    to: "/admin/planning",
    label: "Planning",
    icon: "schedule",
    section: "Organisation",
    permission: "planning",
  },
  {
    to: "/admin/prevision",
    label: "Simulations",
    icon: "season",
    section: "Organisation",
    parent: "/admin/planning",
  },
  { to: "/admin/saisons", label: "Saisons", icon: "season", section: "Organisation" },
  {
    to: "/admin/fermetures",
    label: "Fermetures",
    icon: "schedule",
    section: "Organisation",
    permission: "closures",
  },
  { to: "/admin/lignes", label: "Lignes d’eau", icon: "lanes", section: "Organisation" },
  { to: "/groupes", label: "Groupes", icon: "groups", section: "Gestion sportive" },
  {
    to: "/essais",
    label: "Nageurs à l’essai",
    icon: "check",
    section: "Gestion sportive",
    permission: "trials",
  },
  {
    to: "/entrainements",
    label: "Cahier d’entraînement",
    icon: "edit",
    section: "Gestion sportive",
  },
  {
    to: "/admin/groupes",
    label: "Créneaux et inscriptions",
    icon: "settings",
    section: "Gestion sportive",
    parent: "/groupes",
  },
  {
    to: "/admin/dossiers",
    label: "Suivi administratif",
    icon: "account",
    section: "Gestion sportive",
  },
  {
    to: "/admin/effectifs",
    label: "Export des effectifs",
    icon: "download",
    section: "Gestion sportive",
    permission: "roster",
    delegatedOnly: true,
  },
  { to: "/admin/entraineurs", label: "Comptes et droits", icon: "admin", section: "Équipe" },
  { to: "/historique", label: "Bilans et exports", icon: "history", section: "Statistiques" },
  {
    to: "/admin/tresorerie",
    label: "Heures et budget",
    icon: "dashboard",
    section: "Trésorerie",
    permission: "payroll",
  },
  { to: "/messages", label: "Messages", icon: "messages", section: "Communication" },
  {
    to: "/admin/alertes",
    label: "Annonces",
    icon: "log",
    section: "Communication",
    permission: "notices",
  },
  { to: "/admin/club", label: "Identité du club", icon: "club", section: "Paramètres" },
  { to: "/admin/sauvegardes", label: "Sauvegardes", icon: "backup", section: "Paramètres" },
  { to: "/admin/supervision", label: "Supervision", icon: "dashboard", section: "Paramètres" },
  { to: "/admin/journal", label: "Sécurité et journal", icon: "log", section: "Paramètres" },
  { to: "/admin/versions", label: "À propos et versions", icon: "history", section: "Paramètres" },
];
export function management(user: User | null) {
  if (!user) return [];
  return pages.filter((p) =>
    user.role === "admin" ? !p.delegatedOnly : !!p.permission && canAccess(user, p.permission),
  );
}
export function sections(items: Item[]) {
  return [...new Set(items.map((i) => i.section))].map((section) => ({
    section,
    items: items.filter((i) => i.section === section),
  }));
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
