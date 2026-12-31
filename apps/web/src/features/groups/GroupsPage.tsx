import { plain } from "@aquapresence/shared";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Card } from "../../components/ui/Card";
import { useContextMenu } from "../../components/ui/ContextMenu";
import { Icon } from "../../components/ui/Icon";
import { useAuth } from "../auth/AuthContext";
import { useGroupSummaries, useMembers } from "../../db/repository";
import { useTrials } from "../trials/useTrials";
import { range } from "./PersonalRecord";

const MAX_FOUND = 30;

export function GroupsPage() {
  const groups = useGroupSummaries();
  const members = useMembers();
  const trials = useTrials().data?.trials ?? [];
  const waiting = trials.filter((t) => t.can.approve).length;
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const menu = useContextMenu();
  const text = plain(query.trim());
  const shown = groups?.filter((g) => plain(g.name).includes(text));
  // One line per registration: someone who swims with two groups shows both.
  const found =
    text.length < 2
      ? []
      : (members ?? []).filter((s) =>
          text.split(/\s+/).every((t) => plain(`${s.firstName} ${s.lastName}`).includes(t)),
        );

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Groupes</h1>
          {groups && (
            <p className="mt-1 text-sm text-muted">
              {groups.length} groupes · {groups.reduce((sum, g) => sum + g.swimmerCount, 0)} nageurs
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-x-5">
          <Link className="py-3 font-semibold text-brand" to="/essais">
            Nageurs à l’essai
            {waiting ? ` · ${waiting} à valider` : !!trials.length && ` (${trials.length})`} ›
          </Link>
          <Link className="py-3 font-semibold text-brand" to="/historique">
            Bilans et exports ›
          </Link>
        </div>
        {user?.role === "admin" && (
          <div className="flex flex-wrap gap-2">
            <Link
              to="/admin/groupes"
              className="action inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold"
            >
              Gérer les groupes
            </Link>
            <Link
              to="/admin/groupes?import=1"
              className="action inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-3 text-sm font-semibold text-on-brand"
            >
              <Icon name="upload" />
              Importer un CSV
            </Link>
          </div>
        )}
      </div>
      <label className="mb-5 flex max-w-lg items-center gap-2 rounded-xl border border-line bg-surface px-4 text-muted focus-within:ring-2 focus-within:ring-brand">
        <Icon name="search" />
        <input
          aria-label="Rechercher un groupe ou un nageur"
          placeholder="Rechercher un groupe ou un nageur"
          type="search"
          className="min-h-12 flex-1 text-fg outline-none"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {!!found.length && (
        <section aria-label="Nageurs trouvés" className="mb-6">
          <h2 className="mb-2 text-lg font-bold">Nageurs ({found.length})</h2>
          <Card className="py-1">
            <ul className="divide-y divide-line/60">
              {found.slice(0, MAX_FOUND).map((s) => (
                <li key={s.id}>
                  <Link
                    to={`/groupes/${s.groupId}`}
                    state={{ person: s.id }}
                    className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 py-2"
                  >
                    <span className="font-semibold wrap-anywhere">
                      {s.lastName.toLocaleUpperCase("fr")} {s.firstName}
                    </span>
                    <span className="text-brand">
                      {s.groupName}
                      {s.trial && " · à l’essai"}
                      {s.period && (
                        <span className="block text-sm text-muted">{range(s.period)}</span>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          {found.length > MAX_FOUND && (
            <p className="mt-2 text-sm text-muted">
              Les {MAX_FOUND} premiers sont affichés. Précise le nom.
            </p>
          )}
        </section>
      )}
      {shown && !shown.length && !found.length && (
        <Card className="text-muted">
          {groups?.length ? "Aucun groupe ni nageur trouvé." : "Aucun groupe."}
        </Card>
      )}
      <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {shown?.map((g) => (
          <li key={g.id}>
            <Link
              to={`/groupes/${g.id}`}
              {...menu.on(g.name, [
                {
                  label: "Ouvrir le groupe",
                  icon: "groups",
                  onSelect: () => void navigate(`/groupes/${g.id}`),
                },
                {
                  label: "Bilan du groupe",
                  icon: "history",
                  onSelect: () => void navigate(`/historique?groupId=${g.id}`),
                },
                user?.role === "admin" && {
                  label: "Modifier le groupe et son équipe",
                  icon: "edit",
                  onSelect: () => void navigate(`/admin/groupes?equipe=${g.id}`),
                },
              ])}
              className="group-tile flex h-full min-h-20 items-center gap-3 rounded-2xl border border-line/60 border-l-4 bg-surface p-4 sm:min-h-24 sm:p-5"
              style={{ borderLeftColor: g.color }}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-bold">{g.name}</span>
                {g.description && (
                  <span className="block truncate text-muted">{g.description}</span>
                )}
              </span>
              <span
                className="shrink-0 text-sm font-semibold text-muted"
                aria-label={`${g.swimmerCount} nageurs`}
              >
                {g.swimmerCount} nageur{g.swimmerCount > 1 ? "s" : ""}
              </span>
              <Icon name="arrow" className="size-4 shrink-0 text-brand" />
            </Link>
          </li>
        ))}
      </ul>
      {menu.view}
    </>
  );
}
