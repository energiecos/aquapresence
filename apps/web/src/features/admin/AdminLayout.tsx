import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { menu, SETTINGS, sectionOf } from "../layout/navigation";
import { PageHeader } from "../layout/PageHeader";

/** Only the pages of this account's menu open; the server checks every request anyway. */
export function AdminLayout() {
  const { pathname } = useLocation();
  const section = sectionOf(menu(useAuth().user), pathname);
  const page = section?.pages.find((p) => p.to === pathname);
  if (!section || !page) return <Navigate to="/" replace />;
  const settings = section.icon === "settings";
  return (
    <>
      <PageHeader
        subtitle={settings ? page.label : undefined}
        back={
          settings ? { to: SETTINGS, label: "Retour aux réglages", phoneOnly: true } : undefined
        }
      />
      <Outlet />
    </>
  );
}
