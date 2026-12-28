import { NavLink, useLocation } from "react-router";
import { useAuth } from "../auth/AuthContext";
export function PageLinks() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const pairs = [
    [
      ["/historique", "Bilans de présence"],
      ["/exports", "Exports"],
    ],
    [
      ["/planning", "Planning"],
      ["/entrainements", "Cahier d’entraînement"],
    ],
    ...(user?.role === "admin"
      ? [
          [
            ["/groupes", "Nageurs"],
            ["/admin/groupes", "Groupes et créneaux"],
          ],
          [
            ["/admin/planning", "Semaine"],
            ["/admin/prevision", "Simulations"],
          ],
        ]
      : []),
  ];
  const links = pairs.find((pair) => pair.some(([path]) => path === pathname));
  if (!links) return null;
  return (
    <nav
      aria-label="Vues de la rubrique"
      className="mb-5 inline-flex max-w-full rounded-xl border border-line bg-surface p-1"
    >
      {links.map(([path, label]) => (
        <NavLink
          end
          key={path}
          to={path!}
          className={({ isActive }) =>
            "grid min-h-11 place-items-center rounded-lg px-3 text-center text-sm font-semibold " +
            (isActive ? "bg-brand text-on-brand" : "text-muted hover:bg-bg")
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
