import { DeviceAlerts } from "./DeviceAlerts";
import { NewSignIn } from "./NewSignIn";
import { useUnread } from "../communications/CommunicationsPage";
import { Notices } from "./Notices";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { PageLinks } from "./PageLinks";
import { profileTitle, management, personal, mobile, sections, type Item } from "./navigation";
import { Icon, Wordmark } from "../../components/ui/Icon";
import { startSync } from "../../db/sync";
import { isIos, isStandalone } from "../../lib/install";
import { useAuth } from "../auth/AuthContext";
import { SyncIndicator } from "../sync/SyncIndicator";
import { ThemeToggle } from "./Theme";

function MenuItem({
  item,
  mobile = false,
  unread,
}: {
  item: Item;
  mobile?: boolean;
  unread?: ReturnType<typeof useUnread>;
}) {
  const { pathname } = useLocation();
  return (
    <NavLink
      to={unread?.to ?? item.to}
      end={item.to === "/admin" && !mobile}
      className={({ isActive }) =>
        (mobile ? "tab-link" : "rail-link") +
        (isActive ||
        (item.to === "/historique" && pathname === "/exports") ||
        (item.to === "/admin/planning" && pathname === "/admin/prevision") ||
        (item.to === "/groupes" && pathname === "/admin/groupes") ||
        (item.to === "/" && pathname.startsWith("/appel/"))
          ? " current"
          : "")
      }
    >
      <span className="relative shrink-0">
        <Icon name={item.icon} className="size-[1.3rem]" />
        {!!unread?.total && (
          <span
            role="status"
            aria-label={
              unread.total +
              (unread.waiting ? " message(s) ou demande(s) à consulter" : " message(s) non lu(s)")
            }
            className="absolute -right-3 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-red-700 px-1 text-[11px] font-bold text-white ring-2 ring-surface"
          >
            {unread.total > 99 ? "99+" : unread.total}
          </span>
        )}
      </span>
      {mobile && item.to === "/messages"
        ? "Messages"
        : mobile && item.to === "/"
          ? "Aujourd’hui"
          : item.label}
    </NavLink>
  );
}

function IosInstallBanner() {
  const [hidden, setHidden] = useState(false);
  if (hidden || !isIos() || isStandalone()) return null;
  return (
    <div
      role="note"
      className="mb-4 flex items-center gap-2 rounded-xl bg-warn/10 px-3 py-1 text-sm"
    >
      <Link to="/installation" className="flex-1 py-2 font-medium underline underline-offset-2">
        Installer l’application pour conserver les appels hors ligne sur iPhone
      </Link>
      <button
        type="button"
        aria-label="Masquer"
        className="grid size-11 place-items-center"
        onClick={() => setHidden(true)}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

export function Layout() {
  const unread = useUnread();
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const inRollCall = pathname.startsWith("/appel/");
  const isAdmin = user?.role === "admin";
  const [owner, setOwner] = useState("");
  const [issue, setIssue] = useState("");
  const [attempt, setAttempt] = useState(0);
  const identity = user ? user.id + "/" + user.role : "";
  useEffect(() => {
    if (!user) return;
    setIssue("");
    return startSync(
      user.id,
      user.role,
      () => setOwner(identity),
      (message) => setIssue(message),
    );
  }, [identity, attempt]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const initials = user?.displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
  const profile = (
    <span
      className="grid size-9 shrink-0 place-items-center rounded-full bg-brand/10 text-sm font-bold text-brand"
      aria-hidden="true"
    >
      {initials}
    </span>
  );
  const adminTabs = management(user);
  const tabs = isAdmin ? [personal[0]!] : personal;
  const adminPage = adminTabs.find((t) => t.to === pathname);
  return (
    <div className="app-shell min-h-dvh">
      {user && <Notices userId={user.id} key={user.id} />}
      <a href="#contenu" className="sr-only z-30 bg-surface p-3 focus:not-sr-only focus:fixed">
        Aller au contenu
      </a>
      <aside className="rail">
        <Link to="/" className="mb-5 inline-flex px-2">
          <Wordmark />
        </Link>
        <div role="navigation" aria-label="Navigation principale">
          {tabs.map((t) => (
            <MenuItem key={t.to} item={t} unread={t.to === "/messages" ? unread : undefined} />
          ))}
          {!!adminTabs.length && (
            <nav aria-label="Administration" className="mt-3 space-y-3">
              {sections(adminTabs.filter((t) => !t.parent)).map(({ section, items }) => (
                <div key={section}>
                  {section !== "Pilotage" && <p className="eyebrow mb-1 px-3">{section}</p>}
                  {items.map((t) => (
                    <MenuItem
                      key={t.to}
                      item={t}
                      unread={t.to === "/messages" ? unread : undefined}
                    />
                  ))}
                </div>
              ))}
            </nav>
          )}
        </div>
        <div className="mt-auto space-y-3 pt-8">
          <MenuItem item={{ to: "/aide", label: "Aide", icon: "help" }} />
          <NavLink
            to="/profil"
            aria-label="Profil"
            className="flex items-center gap-3 rounded-xl border border-line/60 p-3 hover:bg-bg"
          >
            {profile}
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-sm">{user?.displayName}</strong>
              <span className="block text-xs text-muted">{profileTitle(user)}</span>
            </span>
            <Icon name="arrow" className="size-4 text-muted" />
          </NavLink>
        </div>
      </aside>
      {!inRollCall && (
        <header className="app-bar pt-safe px-safe">
          <div className="app-width flex min-h-16 items-center gap-2">
            <Link to="/" className="flex min-w-0 items-center lg:hidden">
              <Wordmark />
            </Link>
            <div className="hidden items-center gap-2 text-sm font-medium text-muted lg:flex">
              {adminPage?.section ?? "Mon club"}
              <Icon name="arrow" className="size-4" />
              <span className="text-fg">
                {adminPage?.label ??
                  (pathname === "/recherche"
                    ? "Recherche"
                    : pathname === "/exports"
                      ? "Exports"
                      : personal.find((t) => t.to === pathname)?.label) ??
                  (pathname.startsWith("/groupes/")
                    ? "Groupes"
                    : pathname === "/installation"
                      ? "Installation"
                      : pathname === "/aide"
                        ? "Aide"
                        : "Profil")}
              </span>
            </div>
            <div className="ml-auto flex items-center gap-1">
              {pathname !== "/profil" && !issue && owner === identity && <SyncIndicator />}
              <Link
                to="/recherche"
                className="grid size-11 place-items-center text-muted hover:text-brand"
                aria-label="Rechercher dans le club"
              >
                <Icon name="search" />
              </Link>
              <ThemeToggle />
              {isAdmin && (
                <Link
                  to="/profil"
                  aria-label="Profil"
                  className="grid size-11 place-items-center lg:hidden"
                >
                  {profile}
                </Link>
              )}
            </div>
          </div>
        </header>
      )}
      <main className="app-width page" id="contenu" tabIndex={-1}>
        {!inRollCall && pathname !== "/installation" && <IosInstallBanner />}
        {!!unread.total && (pathname === "/" || inRollCall) && (
          <Link
            className="mb-3 flex min-h-11 items-center gap-2 rounded-xl bg-brand/10 px-3 text-sm font-bold text-brand"
            to={unread.to}
          >
            <Icon name="messages" />
            {unread.waiting
              ? unread.total + " à consulter · Messages et remplacements"
              : unread.total === 1
                ? "1 message non lu"
                : unread.total + " messages non lus"}
            <Icon name="arrow" className="ml-auto size-4" />
          </Link>
        )}
        {issue ? (
          <div role="alert" className="space-y-3">
            <p>{issue}</p>
            <button
              type="button"
              className="mr-5 min-h-12 font-semibold text-brand"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Réessayer
            </button>
            <button
              type="button"
              className="font-semibold text-brand"
              onClick={() => void logout({ forget: true })}
            >
              Se déconnecter
            </button>
          </div>
        ) : owner === identity ? (
          <>
            {user && <NewSignIn key={"sign-ins-" + user.id} owner={user.id} />}
            {user && <DeviceAlerts key={identity} owner={user.id} admin={isAdmin} />}
            <PageLinks />
            <Outlet />
          </>
        ) : (
          <p role="status">Ouverture du club…</p>
        )}
      </main>
      <nav aria-label="Navigation principale" className="mobile-tabs pb-safe px-safe lg:hidden">
        {(isAdmin ? mobile.slice(0, 4) : mobile).map((t) => (
          <MenuItem key={t.to} item={t} unread={t.to === "/messages" ? unread : undefined} mobile />
        ))}
        {!!adminTabs.length && (
          <MenuItem
            mobile
            item={{ to: adminTabs[0]!.to, label: isAdmin ? "Admin" : "Gestion", icon: "admin" }}
          />
        )}
      </nav>
    </div>
  );
}
