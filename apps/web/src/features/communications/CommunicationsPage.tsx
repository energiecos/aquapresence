import { PrivacyHint } from "../../components/ui/PrivacyHint";
import { Replacements, useReplacements } from "./Replacements";
import {
  dayFr,
  MESSAGES_PER_PAGE,
  noticeSchema,
  canAccess,
  formatDateTimeFr,
  messageView,
  messagesResponse,
  type ClubMessage,
  type MessageResponse,
  type MessageView,
} from "@aquapresence/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Select } from "../../components/ui/Select";
import { Sheet } from "../../components/ui/Sheet";
import { api } from "../../lib/api";
import { Async, CheckRow, ErrorNote } from "../admin/ui";
import { useAuth } from "../auth/AuthContext";

const views = {
  idees: "Boîte à idées",
  groupes: "Transmissions",
  prive: "Messages privés",
  signalements: "Signalements",
};
const actions = {
  idees: "Proposer une idée",
  groupes: "Laisser une consigne",
  prive: "Écrire aux administrateurs",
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

function useMessages(
  view: MessageView,
  groupId = "",
  openOnly = false,
  page = 1,
  archived = false,
) {
  const { user } = useAuth();
  const params = new URLSearchParams({ view, page: String(page) });
  if (groupId) params.set("groupId", groupId);
  if (archived) params.set("archived", "1");
  else if (openOnly) params.set("openOnly", "1");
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
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold wrap-anywhere">
          {kinds[item.kind]}
          {item.groupName && " · " + item.groupName}
        </h3>
        <span
          className={
            "rounded-md px-2 py-1 text-sm font-medium " +
            (item.status === "done" ? "bg-ok/10 text-ok" : "bg-brand/10 text-brand")
          }
        >
          {statusLabels[item.status]}
        </span>
      </div>
      <p className="text-sm text-muted wrap-anywhere">
        {item.author} · {formatDateTimeFr(item.createdAt)}
        {item.date && (
          <>
            {" "}
            · Séance du {dayFr(item.date)} à {item.startTime}
          </>
        )}
      </p>
      {item.unread && (
        <span className="inline-flex rounded-full bg-danger px-2 py-1 text-xs font-bold text-white">
          Non lu
        </span>
      )}
      <p className="whitespace-pre-wrap wrap-anywhere">{item.body}</p>
      {item.reply && (
        <div className="rounded-lg bg-bg p-3">
          <p className="text-sm font-bold text-brand">
            Administration · {formatDateTimeFr(item.updatedAt)}
          </p>
          <p className="whitespace-pre-wrap wrap-anywhere">{item.reply}</p>
        </div>
      )}
      {admin && (
        <Button variant="secondary" onClick={() => setEdit(item)}>
          Suivi et réponse
        </Button>
      )}
      {item.unread && <MarkRead items={[item]} />}
      {edit && <Review message={edit} onClose={() => setEdit(undefined)} />}
    </Card>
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
  const first = (["signalements", "prive", "groupes", "idees"] as const).find((v) => counts?.[v]);
  return {
    counts,
    waiting,
    total: total + waiting,
    to: first ? "/messages?vue=" + first : waiting ? "/messages?vue=remplacements" : "/messages",
  };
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
        variant="secondary"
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
function usePending() {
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
  return q.isSuccess ? q.data : undefined;
}

export function CommunicationSummary() {
  const counts = usePending();
  if (!counts || !Object.values(counts).some(Boolean)) return null;
  return (
    <Card className="mb-4 space-y-2">
      <h2 className="text-lg font-bold">Messages à traiter</h2>
      <div className="flex flex-wrap gap-2">
        {(["signalements", "prive", "idees", "groupes"] as const).map(
          (v) =>
            counts[v] > 0 && (
              <Link
                key={v}
                to={"/messages?vue=" + v + "&ouverts=1"}
                className={
                  "inline-flex min-h-12 items-center rounded-xl px-3 font-semibold " +
                  (v === "signalements" ? "bg-danger/10 text-danger" : "bg-brand/10 text-brand")
                }
              >
                {views[v]} · {counts[v]}
              </Link>
            ),
        )}
      </div>
    </Card>
  );
}

export function CommunicationsPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const view = messageView.safeParse(params.get("vue")).data ?? "idees";
  // A browser history change must never carry an open private draft into another audience.
  if (params.get("vue") === "remplacements") return <Replacements />;
  return <Mailbox key={user?.id + "-" + view} view={view} />;
}

function Mailbox({ view }: { view: MessageView }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const { counts, waiting } = useUnread();
  const [archived, archive] = useState(false);
  const notices = useQuery({
    queryKey: ["notices", user?.id],
    queryFn: async ({ signal }) =>
      noticeSchema
        .array()
        .parse((await api<{ notices: unknown[] }>("/api/notices", { signal })).notices),
    gcTime: 0,
    retry: false,
  });
  const [openOnly, toggle] = useState(params.get("ouverts") === "1");
  const [compose, setCompose] = useState(false);
  const [sent, setSent] = useState(false);
  const [page, setPage] = useState(1);
  const [group, selectGroup] = useState("");
  const admin = user?.role === "admin";
  const q = useMessages(view, view === "groupes" ? group : "", openOnly, page, archived);
  const teams = q.isSuccess ? q.data.groups : [];
  const hints = {
    idees: admin
      ? "Retrouve les propositions du club et réponds à leurs auteurs."
      : "Propose une amélioration pour le club ou l’application et suis la réponse de l’administration.",
    groupes:
      "Les consignes actives apparaissent dans les appels de chaque groupe jusqu’à leur traitement.",
    prive: admin
      ? "Échanges privés avec l’administration. Les autres entraîneurs n’y ont pas accès."
      : "Tes échanges avec les administrateurs restent privés.",
    signalements: admin
      ? "Retrouve les incidents signalés pendant les séances."
      : "Pour signaler un problème, ouvre l’appel concerné et choisis « Signaler ».",
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-3">
        <h1 className="text-2xl font-bold">Messages et idées</h1>
        <Link to="/messages?vue=remplacements" className="font-semibold text-brand py-2">
          Remplacements {waiting > 0 && "(" + waiting + ")"} ›
        </Link>
      </div>
      <details className="rounded-xl border border-line p-3 bg-surface">
        <summary className="cursor-pointer font-semibold">
          Annonces du club ({notices.data?.length ?? 0})
        </summary>
        {notices.data?.map((n) => (
          <div key={n.revision} className="mt-3 border-t border-line pt-3">
            <strong>{n.title}</strong>
            <p className="whitespace-pre-wrap break-words">{n.message}</p>
          </div>
        ))}
        {notices.isError ? (
          <p>Consultation indisponible</p>
        ) : (
          notices.data?.length === 0 && <p>Aucune annonce active</p>
        )}
        {canAccess(user, "notices") && (
          <Link className="inline-block py-2 text-brand" to="/admin/alertes">
            Gérer les annonces ›
          </Link>
        )}
      </details>
      <nav aria-label="Messagerie" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {Object.entries(views).map(([v, label]) => (
          <Button
            key={v}
            variant={view === v ? "primary" : "secondary"}
            className="px-1 text-sm"
            aria-current={view === v ? "page" : undefined}
            onClick={() => setParams({ vue: v })}
          >
            {label}
            {!!counts?.[v as MessageView] && (
              <span className="ms-1" title="Non lus" aria-label="non lus">
                ({counts[v as MessageView]})
              </span>
            )}
          </Button>
        ))}
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-muted">{hints[view]}</p>
        {view !== "signalements" && (view !== "groupes" || !!teams.length) && (
          <Button
            onClick={() => {
              setSent(false);
              setCompose(true);
            }}
          >
            {actions[view]}
          </Button>
        )}
        {view === "signalements" && (
          <Link className="font-semibold text-brand underline" to="/">
            Voir les séances
          </Link>
        )}
      </div>
      {sent && (
        <p role="status" className="text-ok">
          Message envoyé.
        </p>
      )}
      {view === "groupes" && (
        <Select
          label="Filtrer par groupe"
          value={group}
          onChange={(e) => {
            selectGroup(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tous mes groupes</option>
          {teams.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Select>
      )}
      <div className="flex items-center flex-wrap gap-3">
        <CheckRow
          label="Archives · messages traités"
          checked={archived}
          onChange={(v) => {
            archive(v);
            toggle(false);
            setPage(1);
          }}
        />
        <CheckRow
          label="Seulement les messages à traiter"
          checked={openOnly}
          onChange={(v) => {
            toggle(v);
            archive(false);
            setPage(1);
          }}
        />
      </div>
      <Async q={q}>
        {(data) => (
          <>
            {data.items.filter((m) => m.unread).length > 1 && (
              <MarkRead items={data.items.filter((m) => m.unread)} />
            )}
            {!data.items.length && (
              <Card>
                {view === "groupes" && !teams.length
                  ? "Aucun groupe affecté actuellement."
                  : "Aucun message dans cette sélection."}
              </Card>
            )}
            {data.items.map((item) => (
              <Message key={item.id} item={item} admin={admin} />
            ))}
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
      {compose && (
        <Compose
          view={view}
          groupId={group}
          teams={teams}
          onClose={() => setCompose(false)}
          onSent={() => {
            setSent(true);
            setCompose(false);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}

export function SessionMessages({ session }: { session: Context }) {
  const q = useMessages("groupes", session.groupId, true);
  const [compose, setCompose] = useState<MessageView>();
  const [sent, setSent] = useState("");
  const team = q.isSuccess && q.data.groups.some((g) => g.id === session.groupId);
  const messages = q.isSuccess ? q.data.items : [];
  function show(view: MessageView) {
    setSent("");
    setCompose(view);
  }
  return (
    <div className="space-y-2">
      {!!messages.length && (
        <details className="rounded-xl border border-brand/30 bg-brand/5 p-3">
          <summary className="cursor-pointer font-semibold text-brand">
            Consignes du groupe ({q.data?.total})
          </summary>
          <div className="mt-3 space-y-2">
            {messages.map((item) => (
              <Message item={item} key={item.id} admin={false} />
            ))}
            <Link className="block font-semibold text-brand underline" to="/messages?vue=groupes">
              Toutes les transmissions
            </Link>
          </div>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {team && (
          <Button variant="secondary" className="grow px-2 text-sm" onClick={() => show("groupes")}>
            Transmettre au groupe
          </Button>
        )}
        <Button variant="secondary" className="grow px-2 text-sm" onClick={() => show("prive")}>
          Message privé aux admins
        </Button>
        <Button
          variant="secondary"
          className="grow px-2 text-sm text-danger"
          onClick={() => show("signalements")}
        >
          Signaler
        </Button>
      </div>
      {q.isError && (
        <p className="text-sm text-muted">Consignes indisponibles. Vérifie ta connexion.</p>
      )}
      {sent && (
        <p className="text-ok" role="status">
          {sent}
        </p>
      )}
      {compose && (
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
      )}
    </div>
  );
}
