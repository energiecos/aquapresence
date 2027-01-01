import type { ReactNode } from "react";
import { Link } from "react-router";
import { Icon, type IconName } from "../../components/ui/Icon";
import { cn } from "../../lib/cn";
import { useAuth } from "../auth/AuthContext";
import { menu, phoneTabs, profileTitle, SETTINGS } from "./navigation";
import { PageHeader } from "./PageHeader";

const initialsOf = (name = "") =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

export function Avatar({ name }: { name?: string }) {
  return (
    <span
      className="grid size-9 shrink-0 place-items-center rounded-full bg-soft text-sm font-bold text-brand"
      aria-hidden="true"
    >
      {initialsOf(name)}
    </span>
  );
}

export function Entry({
  to,
  icon,
  lead,
  current,
  children,
}: {
  to: string;
  icon?: IconName;
  lead?: ReactNode;
  current?: boolean;
  children: ReactNode;
}) {
  return (
    <li>
      <Link
        to={to}
        aria-current={current ? "page" : undefined}
        className={cn("line font-semibold", current && "bg-soft text-brand")}
      >
        {icon ? <Icon name={icon} className="size-5 shrink-0 text-brand" /> : lead}
        <span className="min-w-0 flex-1">{children}</span>
        <Icon name="arrow" className="size-4 shrink-0 text-muted" />
      </Link>
    </li>
  );
}

/** « Plus », on a phone: the profile and the entries that are not tabs. */
export function MorePage() {
  const { user } = useAuth();
  const sections = menu(user);
  const tabs = phoneTabs(sections);
  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title="Plus" />
      <ul className="list">
        <Entry to="/profil" lead={<Avatar name={user?.displayName} />}>
          {user?.displayName}
          <span className="block text-sm font-normal text-muted">
            {profileTitle(user)} · Mon profil
          </span>
        </Entry>
      </ul>
      <ul className="list">
        {sections
          .filter((s) => !tabs.includes(s))
          .map((s) => (
            <Entry key={s.to} to={s.icon === "settings" ? SETTINGS : s.to} icon={s.icon}>
              {s.label}
            </Entry>
          ))}
        <Entry to="/aide" icon="help">
          Aide
        </Entry>
      </ul>
    </div>
  );
}

export function SettingsPage() {
  const section = menu(useAuth().user).find((s) => s.icon === "settings");
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Réglages"
        subtitle="Administrateurs seulement"
        back={{ to: "/plus", label: "Retour à Plus", phoneOnly: true }}
      />
      <ul className="list">
        {section?.pages.map((p) => (
          <Entry key={p.to} to={p.to} icon={p.icon ?? "settings"}>
            {p.label}
          </Entry>
        ))}
      </ul>
    </div>
  );
}
