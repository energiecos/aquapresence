import { DeviceAlerts } from "./DeviceAlerts";
import { NewSignIn } from "./NewSignIn";
import { useUnread } from "../communications/CommunicationsPage";
import { useTrials } from "../trials/useTrials";
import { Notices } from "./Notices";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { PageLinks } from "./PageLinks";
import { profileTitle, management, personal, mobile, sections, type Item } from "./navigation";
import { Icon, Wordmark, type IconName } from "../../components/ui/Icon";
import { startSync } from "../../db/sync";
import { isIos, isStandalone } from "../../lib/install";
import { useAuth } from "../auth/AuthContext";
import { SyncIndicator } from "../sync/SyncIndicator";
import { ThemeToggle } from "./Theme";

type Waiting = { total: number; label: string; to?: string };

function MenuItem({
  item,
  mobile = false,
  waiting,
}: {
  item: Item;
  mobile?: boolean;
  waiting?: Waiting;
}) {
  const { pathname } = useLocation();
  return (
    <NavLink
      to={waiting?.to ?? item.to}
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
        {!!waiting?.total && (
          <span
            role="status"
            aria-label={`${waiting.total} ${waiting.label}`}
            className="absolute -right-3 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-red-700 px-1 text-[11px] font-bold text-white ring-2 ring-surface"
          >
            {waiting.total > 99 ? "99+" : waiting.total}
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

/** What waits for this account, above the page. */
function Reminder({ to, icon, children }: { to: string; icon: IconName; children: ReactNode }) {
  return (
    <Link
      className="mb-3 flex min-h-11 items-center gap-2 rounded-xl bg-brand/10 px-3 text-sm font-bold text-brand"
      to={to}
    >
      <Icon name={icon} />
      <span>{children}</span>
      <Icon name="arrow" className="ml-auto size-4" />
    </Link>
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
  const trials = useTrials().data?.trials.filter((t) => t.can.approve) ?? [];
  const late = trials.filter((t) => t.late).length;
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
  // On the entry that lists the trials, or on « Groupes », which leads there.
  const trialEntry = adminTabs.some((t) => t.to === "/essais") ? "/essais" : "/groupes";
  const waitingOn = (to: string, trialsOn = trialEntry): Waiting | undefined =>
    to === "/messages"
      ? {
          ...unread,
          label: unread.waiting ? "message(s) ou demande(s) à consulter" : "message(s) non lu(s)",
        }
      : to === trialsOn
        ? { total: trials.length, label: "nageur(s) à l’essai à valider" }
        : undefined;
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
            <MenuItem key={t.to} item={t} waiting={waitingOn(t.to)} />
          ))}
          {!!adminTabs.length && (
            <nav aria-label="Administration" className="mt-3 space-y-3">
              {sections(adminTabs.filter((t) => !t.parent)).map(({ section, items }) => {
                const entries = items.map((t) => (
                  <MenuItem key={t.to} item={t} waiting={waitingOn(t.to)} />
                ));
                // The settings are seldom opened: folded, the daily entries fit on the screen.
                return section === "Paramètres" ? (
                  <details key={section} className="group" open={adminPage?.section === section}>
                    <summary className="eyebrow flex min-h-11 cursor-pointer items-center gap-1 px-3">
                      {section}
                      <Icon name="arrow" className="size-4 group-open:rotate-90" />
                    </summary>
                    {entries}
                  </details>
                ) : (
                  <div key={section}>
                    {section !== "Pilotage" && <p className="eyebrow mb-1 px-3">{section}</p>}
                    {entries}
                  </div>
                );
              })}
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
          <Reminder to={unread.to} icon="messages">
            {unread.waiting
              ? unread.total + " à consulter · Messages et remplacements"
              : unread.total === 1
                ? "1 message non lu"
                : unread.total + " messages non lus"}
          </Reminder>
        )}
        {!!trials.length && pathname === "/" && (
          <Reminder to="/essais" icon="check">
            {trials.length} nageur{trials.length > 1 ? "s" : ""} à l’essai à valider
            {!!late && ` · ${late} en retard`}
          </Reminder>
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
          <MenuItem key={t.to} item={t} waiting={waitingOn(t.to, "/groupes")} mobile />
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
