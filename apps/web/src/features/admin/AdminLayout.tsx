import { Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { management, sections } from "../layout/navigation";

export function AdminLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const adminTabs = management(useAuth().user);
  const active = adminTabs.find((t) => t.to === pathname);
  if (!active) return <Navigate to="/" replace />;
  return (
    <>
      <div className="mb-5 lg:hidden">
        <label className="eyebrow mb-2 block" htmlFor="admin-section">
          Administration
        </label>
        <select
          id="admin-section"
          value={pathname}
          onChange={(e) => void navigate(e.target.value)}
          className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 font-semibold"
        >
          {sections(adminTabs).map(({ section, items }) => (
            <optgroup key={section} label={section}>
              {items.map((t) => (
                <option key={t.to} value={t.to}>
                  {t.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <h1 className="sr-only">{active?.label}</h1>
      <Outlet />
    </>
  );
}
