import {
  adminGroupsResponseSchema,
  appliesToTeam,
  canAccess,
  plain,
  type AdminGroup,
} from "@aquapresence/shared";
import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { Icon } from "../../components/ui/Icon";
import { SearchBox } from "../../components/ui/SearchBox";
import { Sheet } from "../../components/ui/Sheet";
import {
  canWriteTeam,
  useCoaches,
  useGroupDetail,
  useGroupSummaries,
  useMembers,
} from "../../db/repository";
import { cn } from "../../lib/cn";
import { useMedia, WIDE } from "../../lib/useMedia";
import { DeleteGroupSheet } from "../admin/DeleteGroupSheet";
import { EnrollmentPreview } from "../admin/EnrollmentPreview";
import { GroupSheet } from "../admin/GroupSheet";
import { ImportSwimmers } from "../admin/ImportSwimmers";
import { useAdminQuery, useAdminWrite } from "../admin/query";
import { RosterExport } from "../admin/RosterExport";
import { TrashPanel } from "../admin/TrashPanel";
import { Async, ErrorNote } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";
import { barButton, PageHeader } from "../layout/PageHeader";
import { GroupPanel } from "./GroupPanel";
import { range } from "./PersonalRecord";
import { SwimmerSheet } from "./SwimmerSheet";

const MAX_FOUND = 30;
type Named = { id: string; name: string };

export function GroupsPage() {
  const { groupId } = useParams();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const wide = useMedia(WIDE);
  const navigate = useNavigate();
  const person: string | undefined = useLocation().state?.person;
  const [params, setParams] = useSearchParams();
  const groups = useGroupSummaries();
  const members = useMembers();
  const coaches = useCoaches();
  // The device knows the groups; their settings and the archived ones come from the server.
  const q = useAdminQuery(["groups"], "/groups", adminGroupsResponseSchema, isAdmin);
  const archive = useAdminWrite("PATCH");
  const menu = useContextMenu();
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<{ group: AdminGroup | null } | null>(null);
  const [toDelete, setToDelete] = useState<Named | null>(null);
  const [toArchive, setToArchive] = useState<Named | null>(null);
  const [adding, setAdding] = useState<string>(); // a new swimmer: group id, "" to choose it
  const [tool, setTool] = useState<"roster" | "check" | "trash">();
  // On a wide screen, a group is always open beside the list.
  const id = groupId ?? (wide ? groups?.[0]?.id : undefined);
  const detail = useGroupDetail(id ?? "");
  if (!user) return null;

  const done = () => setParams({}, { replace: true });
  if (params.has("places")) return <Navigate to="/admin/inscriptions" replace />;
  if (params.has("stages")) return <Navigate to="/admin/inscriptions?stages=1" replace />;
  if (isAdmin && params.has("import"))
    return (
      <>
        <PageHeader title="Importer des membres" />
        <Async q={q}>
          {({ groups }) => (
            <ImportSwimmers
              groups={groups.filter((g) => !g.archived)}
              onClose={done}
              onCreateGroup={() => setEditing({ group: null })}
            />
          )}
        </Async>
        <GroupSheet group={null} open={!!editing} onClose={() => setEditing(null)} />
      </>
    );

  const text = plain(query.trim());
  const shown = groups?.filter((g) => plain(g.name).includes(text));
  const archived = showArchived ? (q.data?.groups ?? []).filter((g) => g.archived) : [];
  // One line per registration: someone who swims with two groups shows both.
  const found =
    text.length < 2
      ? []
      : (members ?? []).filter((s) =>
          text.split(/\s+/).every((t) => plain(`${s.firstName} ${s.lastName}`).includes(t)),
        );
  const teams = (groups ?? []).filter((g) => canWriteTeam(user, g));
  const office = (id?: string) => q.data?.groups.find((g) => g.id === id);
  const linked = office(params.get("equipe") ?? undefined);

  /** « Modifier » comes first: a button of its own on a wide screen. */
  const actions = (g: Named): (MenuItem | false | undefined)[] => {
    const settings = office(g.id);
    return [
      settings && {
        label: "Modifier le groupe et son équipe",
        icon: "edit",
        onSelect: () => setEditing({ group: settings }),
      },
      {
        label: "Bilan du groupe",
        icon: "history",
        onSelect: () => void navigate("/historique?groupId=" + g.id),
      },
      settings &&
        (settings.archived
          ? {
              label: "Désarchiver",
              icon: "backup",
              onSelect: () =>
                archive.mutate({ path: `/groups/${g.id}`, body: { archived: false } }),
            }
          : {
              label: "Archiver le groupe",
              icon: "backup",
              danger: true,
              onSelect: () => setToArchive(g),
            }),
      settings && {
        label: "Supprimer le groupe",
        icon: "trash",
        danger: true,
        onSelect: () => setToDelete(g),
      },
    ];
  };
  const open = (g: Named): MenuItem => ({
    label: "Ouvrir le groupe",
    icon: "groups",
    onSelect: () => void navigate("/groupes/" + g.id),
  });
  const additions: (MenuItem | false)[] = [
    teams.length > 0 && {
      label: "Un nageur",
      icon: "account",
      onSelect: () => setAdding(teams.some((g) => g.id === id) ? id : ""),
    },
    isAdmin && {
      label: "Un groupe",
      icon: "groups",
      onSelect: () => setEditing({ group: null }),
    },
    isAdmin && {
      label: "Importer un fichier CSV",
      icon: "upload",
      onSelect: () => setParams({ import: "1" }),
    },
  ];
  const tools: (MenuItem | false)[] = [
    canAccess(user, "roster") && {
      label: "Exporter les nageurs",
      icon: "download",
      onSelect: () => setTool("roster"),
    },
    isAdmin && {
      label: "Vérifier les inscriptions",
      icon: "check",
      onSelect: () => setTool("check"),
    },
    isAdmin && { label: "Corbeille", icon: "trash", onSelect: () => setTool("trash") },
    isAdmin && {
      label: showArchived ? "Masquer les groupes archivés" : "Voir les groupes archivés",
      icon: "history",
      onSelect: () => setShowArchived(!showArchived),
    },
  ];
  const swimmers = groups?.reduce((sum, g) => sum + g.swimmerCount, 0) ?? 0;

  return (
    <>
      {(wide || !groupId) && (
        <PageHeader
          title="Groupes"
          subtitle={
            groups &&
            `${groups.length} groupe${groups.length > 1 ? "s" : ""} · ${swimmers} nageur${swimmers > 1 ? "s" : ""}`
          }
        >
          {additions.some(Boolean) && (
            <Button
              className="max-sm:size-11 max-sm:min-h-0 max-sm:rounded-full max-sm:p-0"
              aria-haspopup="menu"
              onClick={(e) => menu.open(e, "Ajouter", additions)}
            >
              <Icon name="plus" />
              <span className="max-sm:sr-only">Ajouter</span>
            </Button>
          )}
          {tools.some(Boolean) && (
            <button
              type="button"
              className={barButton}
              aria-label="Autres actions sur les groupes"
              aria-haspopup="menu"
              onClick={(e) => menu.open(e, "Groupes", tools)}
            >
              <Icon name="more" />
            </button>
          )}
        </PageHeader>
      )}
      <ErrorNote error={archive.error} />
      <div className="lg:grid lg:grid-cols-[19rem_minmax(0,1fr)] lg:items-start lg:gap-5">
        {(wide || !groupId) && (
          <div className="space-y-4">
            <SearchBox
              label="Rechercher un groupe ou un nageur"
              placeholder="Groupe ou nageur"
              value={query}
              onChange={setQuery}
            />
            {!!found.length && (
              <section aria-label="Nageurs trouvés">
                <h2 className="mb-2 font-bold">Nageurs ({found.length})</h2>
                <ul className="list">
                  {found.slice(0, MAX_FOUND).map((s) => (
                    <li key={s.id}>
                      <Link to={`/groupes/${s.groupId}`} state={{ person: s.id }} className="line">
                        <span className="min-w-0 flex-1 font-semibold wrap-anywhere">
                          {s.lastName} {s.firstName}
                          <span className="block text-sm font-normal text-muted">
                            {s.groupName}
                            {s.trial && " · à l’essai"}
                            {s.period && " · " + range(s.period)}
                          </span>
                        </span>
                        <Icon name="arrow" className="size-4 shrink-0 text-muted" />
                      </Link>
                    </li>
                  ))}
                </ul>
                {found.length > MAX_FOUND && (
                  <p className="mt-2 text-sm text-muted">
                    Les {MAX_FOUND} premiers sont affichés. Précise le nom.
                  </p>
                )}
              </section>
            )}
            {shown && !shown.length && !found.length && (
              <Card className="text-muted">
                {groups?.length
                  ? "Aucun groupe ni nageur trouvé."
                  : isAdmin
                    ? "Crée un groupe pour y ajouter des nageurs ou importer une liste."
                    : "Aucun groupe."}
              </Card>
            )}
            {!!shown?.length && (
              <ul className="list" aria-label="Groupes">
                {shown.map((g) => {
                  const lead = coaches.find((c) => c.id === g.coachIds?.[0])?.displayName;
                  return (
                    <li key={g.id}>
                      <Link
                        to={`/groupes/${g.id}`}
                        aria-current={g.id === id ? "true" : undefined}
                        className="line aria-[current]:bg-soft"
                        {...menu.on(g.name, [open(g), ...actions(g)])}
                      >
                        <span
                          className="h-9 w-1 shrink-0 rounded-full"
                          style={{ backgroundColor: g.color }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold wrap-anywhere">{g.name}</span>
                          <span className="block truncate text-sm text-muted">
                            {lead ?? "Sans titulaire"}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm text-muted">
                          {g.swimmerCount}
                          <span className={cn(wide && "sr-only")}>
                            {" "}
                            nageur{g.swimmerCount > 1 ? "s" : ""}
                          </span>
                        </span>
                        {!wide && <Icon name="arrow" className="size-4 shrink-0 text-muted" />}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {showArchived && (
              <Async q={q}>
                {() => (
                  <ul className="list" aria-label="Groupes archivés">
                    {!archived.length && <li className="line text-muted">Aucun groupe archivé.</li>}
                    {archived.map((g) => (
                      <li key={g.id}>
                        <button
                          type="button"
                          className="line"
                          aria-haspopup="menu"
                          onClick={(e) => menu.open(e, g.name, [open(g), ...actions(g)])}
                        >
                          <span className="min-w-0 flex-1 font-semibold wrap-anywhere">
                            {g.name}
                          </span>
                          <Badge>Archivé</Badge>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Async>
            )}
          </div>
        )}
        {id && detail && (
          <GroupPanel
            key={id + (person ?? "")}
            detail={detail}
            office={office(id)}
            wide={wide}
            actions={actions(detail.group)}
            onAdd={canWriteTeam(user, detail.group) ? () => setAdding(id) : undefined}
          />
        )}
        {groupId && detail === null && (
          <>
            {!wide && (
              <PageHeader title="Groupe" back={{ to: "/groupes", label: "Retour aux groupes" }} />
            )}
            <Card className="text-muted">Ce groupe n'est pas disponible sur cet appareil.</Card>
          </>
        )}
      </div>
      {menu.view}
      {tool === "roster" && (
        <RosterExport
          groups={(groups ?? []).filter((g) => isAdmin || appliesToTeam(user, g.id))}
          onClose={() => setTool(undefined)}
        />
      )}
      {tool === "check" && <EnrollmentPreview onClose={() => setTool(undefined)} />}
      {tool === "trash" && <TrashPanel onClose={() => setTool(undefined)} />}
      {adding === "" && (
        <Sheet open title="Dans quel groupe ?" onClose={() => setAdding(undefined)}>
          <ul className="list">
            {teams.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  className="line font-semibold"
                  onClick={() => setAdding(g.id)}
                >
                  <span
                    className="h-7 w-1 shrink-0 rounded-full"
                    style={{ backgroundColor: g.color }}
                  />
                  {g.name}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {adding && <SwimmerSheet groupId={adding} onClose={() => setAdding(undefined)} />}
      <GroupSheet
        group={linked ?? editing?.group ?? null}
        open={!!editing || !!linked}
        onClose={() => {
          setEditing(null);
          if (linked) done();
        }}
      />
      {toDelete && <DeleteGroupSheet groupId={toDelete.id} onClose={() => setToDelete(null)} />}
      <ConfirmDialog
        open={!!toArchive}
        danger
        title="Archiver ce groupe ?"
        message={`« ${toArchive?.name ?? ""} » disparaît des listes des entraîneurs. Son historique est conservé et tu pourras le désarchiver.`}
        confirmLabel="Archiver"
        onConfirm={() => {
          if (toArchive)
            archive.mutate({ path: `/groups/${toArchive.id}`, body: { archived: true } });
          setToArchive(null);
        }}
        onCancel={() => setToArchive(null)}
      />
    </>
  );
}
