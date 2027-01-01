import { PrivacyHint } from "../../components/ui/PrivacyHint";
import { useReplacements } from "./Replacements";
import {
  dayFr,
  MESSAGES_PER_PAGE,
  noticeSchema,
  formatDateTimeFr,
  messageView,
  messagesResponse,
  type ClubMessage,
  type MessageResponse,
  type MessageView,
} from "@aquapresence/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Icon, type IconName } from "../../components/ui/Icon";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { api } from "../../lib/api";
import { Async, ErrorNote } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";
import { PageHeader } from "../layout/PageHeader";

/** One list, the most recent first: a filter instead of four boxes. */
const filters = {
  "": "Tout",
  traiter: "À traiter",
  prive: "Privés",
  idees: "Idées",
  groupes: "Transmissions",
  signalements: "Signalements",
  archives: "Archives",
};
type Filter = keyof typeof filters;
const actions = {
  idees: "Proposer une idée",
  groupes: "Écrire à un groupe",
  prive: "Écrire au bureau",
  signalements: "Signaler un problème",
};
const kinds: Record<ClubMessage["kind"], string> = {
  club: "Idée pour le club",
  app: "Idée pour l’application",
  group: "Transmission",
  private: "Message privé",
  report: "Signalement",
};
const statusLabels = { new: "Nouveau", review: "En cours", done: "Traité" };
const path = "/api/communications";
type Team = MessageResponse["groups"][number];
type Context = { id: string; groupId: string; groupName: string; date: string; startTime: string };
const sessionText = (s: Context) => s.groupName + " · " + dayFr(s.date) + " à " + s.startTime;

function useMessages(filter: Filter, groupId = "", page = 1, openOnly = filter === "traiter") {
  const { user } = useAuth();
  const view = messageView.safeParse(filter).data ?? "tout";
  const params = new URLSearchParams({ view, page: String(page) });
  if (groupId) params.set("groupId", groupId);
  if (filter === "archives") params.set("archived", "1");
  if (openOnly) params.set("openOnly", "1");
  return useQuery({
    queryKey: ["communications", user?.id, user?.role, params.toString()],
    queryFn: ({ signal }) =>
      api(path + "?" + params.toString(), {
        schema: messagesResponse,
        syncOwner: user?.id,
        signal,
      }),
    gcTime: 0,
    retry: false,
    networkMode: "always",
    refetchInterval: 30000,
    refetchOnWindowFocus: "always",
  });
}
function useWrite(done: () => void, id?: string) {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: object) =>
      api(id ? path + "/" + id : path, {
        method: id ? "PATCH" : "POST",
        syncOwner: user?.id,
        body,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["communications"] });
      done();
    },
    retry: false,
    networkMode: "always",
    gcTime: 0,
  });
}
function Body({
  label,
  initial = "",
  optional = false,
}: {
  label: string;
  initial?: string;
  optional?: boolean;
}) {
  const [draft, setDraft] = useState(initial);
  return (
    <label className="block space-y-2 font-medium">
      {label}
      <PrivacyHint value={draft} />
      <textarea
        onChange={(e) => setDraft(e.target.value)}
        className="block min-h-32 w-full rounded-xl border border-line bg-surface px-3 py-2 font-normal"
        name="body"
        maxLength={1600}
        required={!optional}
        defaultValue={initial}
      />
    </label>
  );
}
type ComposeProps = {
  view: MessageView;
  teams: Team[];
  groupId?: string;
  session?: Context;
  initial?: string;
  onClose: () => void;
  onSent: () => void;
};
export function Compose({ view, teams, groupId, session, initial, onClose, onSent }: ComposeProps) {
  const send = useWrite(onSent);
  const [error, setError] = useState("");
  const kind = { groupes: "group", prive: "private", signalements: "report", idees: "club" }[view];
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body = String(data.get("body") ?? "").trim();
    if (!body) return setError("Saisis un message.");
    setError("");
    send.mutate({
      kind: data.get("kind") ?? kind,
      body,
      sessionId: session?.id,
      groupId: view === "groupes" ? (session?.groupId ?? data.get("groupId")) : undefined,
    });
  }
  return (
    <Sheet open title={actions[view]} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {session && <p className="font-semibold">{sessionText(session)}</p>}
        {view === "idees" && (
          <Select name="kind" label="Sujet">
            <option value="club">Le club</option>
            <option value="app">L’application</option>
          </Select>
        )}
        {view === "groupes" && !session && (
          <Select name="groupId" label="Groupe destinataire" defaultValue={groupId || ""} required>
            <option value="" disabled>
              Choisir un groupe
            </option>
            {teams.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        )}
        <p className="text-sm text-muted">
          {view === "groupes"
            ? "Visible par les entraîneurs du groupe et les administrateurs. Cette consigne apparaît sur les appels du groupe jusqu’à son traitement."
            : "Seuls les administrateurs et toi pourrez lire ce message et sa réponse."}
        </p>
        <Body
          initial={initial}
          label={
            view === "idees"
              ? "Mon idée"
              : view === "signalements"
                ? "Que s’est-il passé ?"
                : "Message"
          }
        />
        <p className="text-sm text-muted">
          Envoi en ligne. Évite les données médicales et les détails personnels inutiles.
        </p>
        {view === "signalements" && (
          <p className="font-medium">En cas d’urgence, préviens directement un responsable.</p>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <ErrorNote error={send.error} />
        <Button className="w-full" type="submit" loading={send.isPending}>
          Envoyer
        </Button>
      </form>
    </Sheet>
  );
}
function Review({ message, onClose }: { message: ClubMessage; onClose: () => void }) {
  const save = useWrite(onClose, message.id);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    save.mutate({
      status: data.get("status"),
      reply: data.get("body"),
      updatedAt: message.updatedAt,
    });
  }
  return (
    <Sheet open title="Suivi et réponse" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="whitespace-pre-wrap wrap-anywhere">{message.body}</p>
        <Select label="Statut" name="status" defaultValue={message.status}>
          {Object.entries(statusLabels).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </Select>
        <Body optional label="Réponse (facultative)" initial={message.reply ?? ""} />
        <p className="text-sm text-muted">
          {message.kind === "group"
            ? "Réponse visible par le groupe. Le statut « Traité » retire la consigne des appels."
            : "L’auteur et les administrateurs verront cette réponse."}
        </p>
        <ErrorNote error={save.error} />
        <Button type="submit" className="w-full" loading={save.isPending}>
          Enregistrer
        </Button>
      </form>
    </Sheet>
  );
}

function Message({ item, admin }: { item: ClubMessage; admin: boolean }) {
  const [edit, setEdit] = useState<ClubMessage>();
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-bold wrap-anywhere">
            {item.unread && (
              <span
                className="size-2.5 shrink-0 rounded-full bg-danger"
                role="img"
                aria-label="Non lu"
              />
            )}
            {item.author}
          </h3>
          <p className="text-sm text-muted wrap-anywhere">
            {kinds[item.kind]}
            {item.groupName && " · " + item.groupName}
            {item.date && ` · séance du ${dayFr(item.date)} à ${item.startTime}`}
          </p>
        </div>
        <p className="shrink-0 text-right text-sm text-muted">
          {formatDateTimeFr(item.createdAt)}
          <span
            className={"block font-semibold " + (item.status === "done" ? "text-ok" : "text-brand")}
          >
            {statusLabels[item.status]}
          </span>
        </p>
      </div>
      <p className="whitespace-pre-wrap wrap-anywhere">{item.body}</p>
      {item.reply && (
        <div className="rounded-lg bg-bg p-3">
          <p className="text-sm font-bold text-brand">
            Administration · {formatDateTimeFr(item.updatedAt)}
          </p>
          <p className="whitespace-pre-wrap wrap-anywhere">{item.reply}</p>
        </div>
      )}
      {(admin || item.unread) && (
        <div className="flex flex-wrap gap-2">
          {admin && (
            <Button variant="secondary" className="text-sm" onClick={() => setEdit(item)}>
              Suivi et réponse
            </Button>
          )}
          {item.unread && <MarkRead items={[item]} />}
        </div>
      )}
      {edit && <Review message={edit} onClose={() => setEdit(undefined)} />}
    </li>
  );
}

export function useUnread() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["communications", user?.id, user?.role, "unread"],
    enabled: !!user,
    queryFn: ({ signal }) =>
      api<Record<MessageView, number>>(path + "/unread", { signal, syncOwner: user?.id }),
    retry: false,
    gcTime: 0,
    refetchInterval: 15000,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  const requests = useReplacements();
  const waiting = requests.data?.requests.filter((r) => r.review || r.offer).length ?? 0;
  const counts = q.data;
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
  return { counts, waiting, total };
}
function MarkRead({ items }: { items: ClubMessage[] }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const read = useMutation({
    mutationFn: () =>
      api(path + "/read", {
        syncOwner: user?.id,
        body: items.map(({ id, updatedAt }) => ({ id, updatedAt })),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["communications", user?.id] }),
    retry: false,
    networkMode: "always",
    gcTime: 0,
  });
  return (
    <>
      <Button
        variant="ghost"
        className="text-sm"
        loading={read.isPending}
        onClick={() => read.mutate()}
      >
        {items.length === 1 ? "Marquer comme lu" : "Marquer cette page comme lue"}
      </Button>
      <ErrorNote error={read.error} />
    </>
  );
}
/** Administrators: messages nobody has dealt with yet. */
export function usePending() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["communications", user?.id, "pending"],
    enabled: user?.role === "admin",
    queryFn: ({ signal }) =>
      api<Record<MessageView, number>>(path + "/pending", { signal, syncOwner: user?.id }),
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
    refetchOnWindowFocus: "always",
  });
  return q.isSuccess ? Object.values(q.data).reduce((a, b) => a + b, 0) : undefined;
}

export function CommunicationsPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const asked = params.get("ouverts") === "1" ? "traiter" : (params.get("vue") ?? "");
  // Address of the versions before 2.40, still in notifications.
  if (asked === "remplacements") return <Navigate to="/remplacements" replace />;
  const filter = asked in filters ? (asked as Filter) : "";
  // A browser history change must never carry an open private draft into another audience.
  return <Mailbox key={user?.id + "-" + filter} filter={filter} />;
}

function Mailbox({ filter }: { filter: Filter }) {
  const { user } = useAuth();
  const [, setParams] = useSearchParams();
  const { counts, waiting } = useUnread();
  const notices = useQuery({
    queryKey: ["notices", user?.id],
    queryFn: async ({ signal }) =>
      noticeSchema
        .array()
        .parse((await api<{ notices: unknown[] }>("/api/notices", { signal })).notices),
    gcTime: 0,
    retry: false,
  });
  const [compose, setCompose] = useState<MessageView | "choose">();
  const [sent, setSent] = useState(false);
  const [page, setPage] = useState(1);
  const [group, selectGroup] = useState("");
  const admin = user?.role === "admin";
  const q = useMessages(filter, filter === "groupes" ? group : "", page);
  const teams = q.isSuccess ? q.data.groups : [];
  const unread = q.isSuccess ? q.data.items.filter((m) => m.unread) : [];
  const targets: { to: MessageView; icon: IconName; title: string; hint: string }[] = [
    ...(teams.length
      ? [
          {
            to: "groupes" as const,
            icon: "groups" as const,
            title: "À un groupe",
            hint: "Ses entraîneurs et le bureau. Reste affiché dans l’appel.",
          },
        ]
      : []),
    {
      to: "prive",
      icon: "messages",
      title: "Au bureau",
      hint: "Message privé : les administrateurs seulement.",
    },
    {
      to: "idees",
      icon: "edit",
      title: "Proposer une idée",
      hint: "Pour le club ou l’application.",
    },
  ];
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader>
        <Button
          className="max-sm:min-h-11 max-sm:px-3 max-sm:text-sm"
          onClick={() => {
            setSent(false);
            setCompose("choose");
          }}
        >
          <Icon name="edit" /> Écrire
        </Button>
      </PageHeader>
      <div
        role="group"
        aria-label="Messages affichés"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0"
      >
        {(Object.keys(filters) as Filter[]).map((f) => {
          const view = messageView.safeParse(f).data;
          return (
            <button
              key={f}
              type="button"
              className="chip"
              aria-pressed={f === filter}
              onClick={() => setParams(f ? { vue: f } : {})}
            >
              {filters[f]}
              {view && !!counts?.[view] && (
                <span title="Non lus" aria-label="non lus">
                  ({counts[view]})
                </span>
              )}
            </button>
          );
        })}
      </div>
      {filter === "groupes" && teams.length > 1 && (
        <select
          className="chip max-w-full"
          aria-label="Filtrer par groupe"
          value={group}
          onChange={(e) => {
            selectGroup(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tous les groupes</option>
          {teams.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      )}
      {sent && (
        <p role="status" className="font-medium text-ok">
          Message envoyé.
        </p>
      )}
      {filter === "" && page === 1 && (!!waiting || !!notices.data?.length) && (
        <ul className="list" aria-label="À savoir">
          {!!waiting && (
            <li>
              <Link to="/remplacements" className="line font-semibold">
                <Icon name="groups" className="size-5 shrink-0 text-brand" />
                <span className="flex-1">
                  {waiting} demande{waiting > 1 ? "s" : ""} de remplacement à consulter
                </span>
                <Icon name="arrow" className="size-4 shrink-0 text-muted" />
              </Link>
            </li>
          )}
          {notices.data?.map((n) => (
            <li key={n.revision} className="flex gap-3 px-4 py-3">
              <Icon name="bell" className="mt-0.5 size-5 shrink-0 text-warn" />
              <div className="min-w-0">
                <strong className="wrap-anywhere">{n.title}</strong>
                <span className="block text-sm text-muted">Annonce du club</span>
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{n.message}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {filter === "signalements" && !admin && (
        <p className="text-muted">
          Pour signaler un problème, ouvre l’appel concerné, puis le menu « … » en haut de l’écran.
        </p>
      )}
      <Async q={q}>
        {(data) => (
          <>
            {unread.length > 1 && <MarkRead items={unread} />}
            {data.items.length ? (
              <ul className="list">
                {data.items.map((item) => (
                  <Message key={item.id} item={item} admin={admin} />
                ))}
              </ul>
            ) : (
              <Card className="text-muted">Aucun message ici.</Card>
            )}
            {(page > 1 || page * MESSAGES_PER_PAGE < data.total) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
                  Précédent
                </Button>
                <span>Page {page}</span>
                <Button
                  variant="secondary"
                  disabled={page * MESSAGES_PER_PAGE >= data.total}
                  onClick={() => setPage(page + 1)}
                >
                  Suivant
                </Button>
              </div>
            )}
          </>
        )}
      </Async>
      {compose === "choose" && (
        <Sheet open title="À qui écrire ?" onClose={() => setCompose(undefined)}>
          <ul className="list">
            {targets.map((t) => (
              <li key={t.to}>
                <button type="button" className="line" onClick={() => setCompose(t.to)}>
                  <Icon name={t.icon} className="size-5 shrink-0 text-brand" />
                  <span>
                    <strong className="block">{t.title}</strong>
                    <span className="text-sm text-muted">{t.hint}</span>
                  </span>
                </button>
              </li>
            ))}
            <li>
              <Link to="/remplacements" className="line">
                <Icon name="schedule" className="size-5 shrink-0 text-brand" />
                <span>
                  <strong className="block">Demander un remplacement</strong>
                  <span className="text-sm text-muted">Pour une ou plusieurs de tes séances.</span>
                </span>
              </Link>
            </li>
          </ul>
        </Sheet>
      )}
      {compose && compose !== "choose" && (
        <Compose
          view={compose}
          groupId={group}
          teams={teams}
          onClose={() => setCompose(undefined)}
          onSent={() => {
            setSent(true);
            setCompose(undefined);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}

/** The team's instructions on a roll call, and the messages written from it. */
export function useSessionMessages(session: Context) {
  const q = useMessages("groupes", session.groupId, 1, true);
  const [compose, setCompose] = useState<MessageView>();
  const [sent, setSent] = useState("");
  const items = q.isSuccess ? q.data.items : [];
  return {
    count: q.isSuccess ? q.data.total : 0,
    team: q.isSuccess && q.data.groups.some((g) => g.id === session.groupId),
    write(view: MessageView) {
      setSent("");
      setCompose(view);
    },
    sent: sent && (
      <p className="text-ok" role="status">
        {sent}
      </p>
    ),
    list: (
      <>
        {!!items.length && (
          <section className="space-y-2">
            <h3 className="font-bold">Consignes du groupe</h3>
            <ul className="list">
              {items.map((item) => (
                <Message item={item} key={item.id} admin={false} />
              ))}
            </ul>
            <Link className="block font-semibold text-brand underline" to="/messages?vue=groupes">
              Toutes les transmissions
            </Link>
          </section>
        )}
        {q.isError && (
          <p className="text-sm text-muted">Consignes indisponibles. Vérifie ta connexion.</p>
        )}
      </>
    ),
    view: compose && (
      <Compose
        view={compose}
        teams={[]}
        session={session}
        onClose={() => setCompose(undefined)}
        onSent={() => {
          setSent(
            compose === "groupes"
              ? "Consigne envoyée au groupe."
              : "Message transmis aux administrateurs.",
          );
          setCompose(undefined);
        }}
      />
    ),
  };
}
