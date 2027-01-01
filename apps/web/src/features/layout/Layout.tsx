import { DeviceAlerts } from "./DeviceAlerts";
import { NewSignIn } from "./NewSignIn";
import { useUnread } from "../communications/CommunicationsPage";
import { useTrials } from "../trials/useTrials";
import { Notices } from "./Notices";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useBlocker, useLocation } from "react-router";
import { Count, type Counts } from "./Count";
import { Avatar } from "./MorePage";
import { PageLinks } from "./PageLinks";
import { Bar, barButton } from "./PageHeader";
import { menu, phoneTabs, profileTitle, sectionOf, type Section } from "./navigation";
import { Icon, Wordmark, type IconName } from "../../components/ui/Icon";
import { startSync } from "../../db/sync";
import { isIos, isStandalone } from "../../lib/install";
import { mayLeave } from "../../lib/unsaved";
import { useAuth } from "../auth/AuthContext";

function MenuLink({
  to,
  label,
  icon,
  current,
  phone = false,
  count,
}: {
  to: string;
  label: string;
  icon: IconName;
  current: boolean;
  phone?: boolean;
  count?: ReactNode;
}) {
  return (
    <Link
      to={to}
      aria-current={current ? "page" : undefined}
      className={(phone ? "tab-link" : "rail-link") + (current ? " current" : "")}
    >
      {phone ? (
        <span className="relative">
          <Icon name={icon} className="size-[1.3rem]" />
          <span className="absolute -top-2 left-3.5">{count}</span>
        </span>
      ) : (
        <Icon name={icon} className="size-[1.3rem] shrink-0" />
      )}
      {label}
      {!phone && <span className="ml-auto">{count}</span>}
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

const held = () => !mayLeave();

export function Layout() {
  useBlocker(held);
  const unread = useUnread();
  const trials = useTrials().data?.trials.filter((t) => t.can.approve).length ?? 0;
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const inRollCall = pathname.startsWith("/appel/");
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
  const sections = menu(user);
  const section = sectionOf(sections, pathname);
  const tabs = phoneTabs(sections);
  const counts: Counts = {
    "/essais": { total: trials, label: "nageur(s) à l’essai à valider" },
    "/messages": { total: unread.total, label: "message(s) non lu(s)" },
    "/remplacements": { total: unread.waiting, label: "demande(s) de remplacement à consulter" },
  };
  /** One badge by entry: the sum of its pages. */
  const countOf = (s: Section) => {
    const waiting = s.pages.flatMap((p) => (counts[p.to]?.total ? [counts[p.to]!] : []));
    const total = waiting.reduce((n, w) => n + w.total, 0);
    return <Count of={{ total, label: waiting.map((w) => w.label).join(", ") }} />;
  };
  return (
    <div className="app-shell min-h-dvh">
      {user && <Notices key={user.id} />}
      <a href="#contenu" className="sr-only z-30 bg-surface p-3 focus:not-sr-only focus:fixed">
        Aller au contenu
      </a>
      <aside className="rail">
        <Link to="/" className="mb-5 inline-flex px-2">
          <Wordmark />
        </Link>
        <nav aria-label="Navigation principale" className="space-y-0.5">
          {sections.map((s) => (
            <MenuLink key={s.to} {...s} current={s === section} count={countOf(s)} />
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-1 border-t border-line/60 pt-4">
          <NavLink
            to="/profil"
            aria-label="Profil"
            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 hover:bg-bg"
          >
            <Avatar name={user?.displayName} />
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-sm">{user?.displayName}</strong>
              <span className="block text-xs text-muted">{profileTitle(user)}</span>
            </span>
          </NavLink>
          <Link to="/aide" aria-label="Aide" title="Aide" className={barButton}>
            <Icon name="help" />
          </Link>
        </div>
      </aside>
      <header ref={setBar} className="app-bar pt-safe px-safe" />
      <main className="app-width page" id="contenu" tabIndex={-1}>
        {pathname === "/" && <IosInstallBanner />}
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
            {user && <DeviceAlerts key={identity} owner={user.id} admin={user.role === "admin"} />}
            <PageLinks counts={counts} />
            <Bar.Provider value={bar}>
              <Outlet />
            </Bar.Provider>
          </>
        ) : (
          <p role="status">Ouverture du club…</p>
        )}
      </main>
      {/* The roll call has its own bar at the bottom. */}
      {!inRollCall && (
        <nav aria-label="Onglets" className="mobile-tabs pb-safe px-safe lg:hidden">
          {tabs.map((s) => (
            <MenuLink key={s.to} {...s} phone current={s === section} count={countOf(s)} />
          ))}
          <MenuLink
            phone
            to="/plus"
            label="Plus"
            icon="menu"
            current={(!section || !tabs.includes(section)) && pathname !== "/recherche"}
          />
        </nav>
      )}
    </div>
  );
}
