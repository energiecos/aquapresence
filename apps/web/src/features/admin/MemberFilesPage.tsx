import {
  dayFr,
  plain,
  FILE_FIELDS,
  memberFilesSchema,
  missingFields,
  type FileField,
  type MemberFile,
  type MemberFiles,
} from "@aquapresence/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { SearchBox } from "../../components/ui/SearchBox";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import { useAdminQuery } from "./query";
import { Async, ErrorNote } from "./ui";

const LABELS: Record<FileField, string> = {
  licence: "Licence",
  fee: "Cotisation",
  consent: "Autorisation parentale",
};

type Local = Record<string, Partial<Record<FileField, boolean>>>;
const patched = (l: Local, ids: string[], field: FileField, value?: boolean): Local => ({
  ...l,
  ...Object.fromEntries(ids.map((id) => [id, { ...l[id], [field]: value }])),
});

/** Received or missing, for administrators only. Nothing is stored on the device. */
export function MemberFilesPage() {
  const [seasonId, setSeason] = useState("");
  const q = useAdminQuery(
    ["files", seasonId],
    "/files" + (seasonId ? "?seasonId=" + seasonId : ""),
    memberFilesSchema,
  );
  return (
    <section className="space-y-4">
      <Async q={q}>
        {(data) =>
          data.season ? (
            <Files key={data.season.id} data={data} seasonId={seasonId} setSeason={setSeason} />
          ) : (
            <Card>Crée une saison pour commencer le suivi.</Card>
          )
        }
      </Async>
    </section>
  );
}

function Files({
  data,
  seasonId,
  setSeason,
}: {
  data: MemberFiles;
  seasonId: string;
  setSeason(id: string): void;
}) {
  const season = data.season!;
  const closed = season.status === "closed";
  const qc = useQueryClient();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [show, setShow] = useState<"all" | "missing" | "contact" | FileField>("missing");
  // A line just ticked stays in place until the filter changes: the next tap must not miss.
  const [touched, touch] = useState<ReadonlySet<string>>(new Set());
  // The box answers at once, even while the server is still saving.
  const [local, setLocal] = useState<Local>({});
  const key = ["admin", "files", seasonId];
  const save = useMutation({
    networkMode: "always",
    mutationFn: (body: { ids: string[]; field: FileField; received: boolean }) =>
      api("/api/admin/files", { method: "PATCH", body: { ...body, seasonId: season.id } }),
    onSuccess: (_, { ids, field, received }) =>
      qc.setQueryData<MemberFiles>(key, (d) =>
        d
          ? {
              ...d,
              members: d.members.map((m) => (ids.includes(m.id) ? { ...m, [field]: received } : m)),
            }
          : d,
      ),
    onError: (_, { ids, field }) => {
      setLocal((l) => patched(l, ids, field, undefined));
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const [asking, ask] = useState<{ field: FileField; ids: string[] }>();
  const [batch, setBatch] = useState<{ field: FileField; ids: string[] }>();
  const set = (ids: string[], field: FileField, received: boolean) => {
    setBatch(undefined);
    setLocal((l) => patched(l, ids, field, received));
    touch((s) => new Set([...s, ...ids]));
    save.mutate({ ids, field, received });
  };
  const members = data.members.map((m) => {
    const mine = local[m.id];
    return mine
      ? {
          ...m,
          licence: mine.licence ?? m.licence,
          fee: mine.fee ?? m.fee,
          consent: mine.consent ?? m.consent,
        }
      : m;
  });
  const inGroup = members.filter((m) => !group || m.groups.includes(group));
  const list = inGroup.filter((m) => {
    const missing = missingFields(m);
    return (
      plain(m.name).includes(plain(query.trim())) &&
      (show === "contact"
        ? !m.emergency
        : show === "all" ||
          touched.has(m.id) ||
          (show === "missing" ? !!missing.length : missing.includes(show)))
    );
  });
  const groups = [...new Set(data.members.flatMap((m) => m.groups))].sort((a, b) =>
    a.localeCompare(b, "fr", { numeric: true }),
  );
  const missing = (f: FileField) => inGroup.filter((m) => missingFields(m).includes(f)).length;
  const filter = (next: typeof show) => {
    setShow(next);
    touch(new Set());
  };
  const nobody = inGroup.filter((m) => !m.emergency).length;
  const incomplete = inGroup.filter((m) => missingFields(m).length).length;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Dossiers affichés" className="segments">
          <button
            type="button"
            aria-pressed={show !== "all" && show !== "contact"}
            onClick={() => filter("missing")}
          >
            Incomplets {incomplete}
          </button>
          <button type="button" aria-pressed={show === "all"} onClick={() => filter("all")}>
            Tous {inGroup.length}
          </button>
        </div>
        {!closed && (
          <button
            type="button"
            className="chip"
            aria-pressed={show === "contact"}
            onClick={() => filter(show === "contact" ? "missing" : "contact")}
          >
            Sans contact d’urgence {nobody}
          </button>
        )}
        <select
          className="chip max-w-full"
          aria-label="Groupe"
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            touch(new Set());
          }}
        >
          <option value="">Tous les groupes</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <select
          className="chip"
          aria-label="Saison"
          value={season.id}
          onChange={(e) => setSeason(e.target.value)}
        >
          {data.seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <SearchBox
          label="Rechercher un nageur"
          placeholder="Nom ou prénom"
          className="min-w-52 flex-1"
          value={query}
          onChange={setQuery}
        />
      </div>
      {closed && <p className="text-muted">Saison clôturée, consultation seule.</p>}
      <ErrorNote error={save.error} />
      {batch && !save.isError && (
        <p role="status" className="flex flex-wrap items-center gap-3 font-medium text-ok">
          {LABELS[batch.field]} : {batch.ids.length} nageurs cochés.
          <Button
            variant="ghost"
            loading={save.isPending}
            onClick={() => set(batch.ids, batch.field, false)}
          >
            Annuler
          </Button>
        </p>
      )}
      <ConfirmDialog
        open={!!asking}
        title="Cocher tous les nageurs affichés ?"
        message={
          asking
            ? `${LABELS[asking.field]} sera notée reçue pour ${asking.ids.length} nageurs. Vérifie le groupe et la recherche avant de confirmer.`
            : ""
        }
        confirmLabel="Cocher"
        onCancel={() => ask(undefined)}
        onConfirm={() => {
          if (asking) {
            set(asking.ids, asking.field, true);
            setBatch(asking);
          }
          ask(undefined);
        }}
      />
      {show === "contact" ? (
        <NoContact members={list} />
      ) : (
        <div className="list">
          <div className={cn(columns, "bg-bg/60 py-2 text-sm")}>
            <span className="font-semibold text-muted max-md:hidden">Nageur</span>
            <div className="grid grid-cols-3 gap-2 md:contents">
              {FILE_FIELDS.map((field) => {
                const ids = list.filter((m) => missingFields(m).includes(field)).map((m) => m.id);
                const count = missing(field);
                return (
                  <div key={field} className="min-w-0">
                    <strong className="block" title={LABELS[field]}>
                      {LABELS[field].split(" ")[0]}
                    </strong>
                    <button
                      type="button"
                      className="min-h-8 text-left text-warn aria-pressed:font-bold aria-pressed:underline"
                      aria-pressed={show === field}
                      aria-label={`${LABELS[field]} : ${count} manquante(s), voir seulement ces nageurs`}
                      onClick={() => filter(show === field ? "missing" : field)}
                    >
                      {count} manquante{count > 1 ? "s" : ""}
                    </button>
                    {!closed && ids.length > 1 && (
                      <button
                        type="button"
                        className="block min-h-8 text-left font-semibold text-brand"
                        aria-label={`Tout cocher : ${LABELS[field]} (${ids.length})`}
                        onClick={() => ask({ field, ids })}
                      >
                        Tout cocher
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          {list.map((m) => (
            <Line
              key={m.id}
              m={m}
              closed={closed}
              set={(field, received) => set([m.id], field, received)}
            />
          ))}
          {!list.length && (
            <p className="px-4 py-3 text-muted">
              {!data.members.length
                ? "Aucun nageur dans cette saison."
                : query || group || incomplete
                  ? "Aucun résultat."
                  : "Tous les dossiers sont complets."}
            </p>
          )}
        </div>
      )}
      <p className="text-sm text-muted">
        Coche ce que le club a reçu. Aucun montant ni document n’est enregistré. Seuls les
        administrateurs voient cette page. Ce suivi s’efface après le {dayFr(season.keptUntil)}.
      </p>
    </>
  );
}

/** Nobody to call at the pool: each line opens the card in its group. */
function NoContact({ members }: { members: MemberFile[] }) {
  return (
    <>
      <p className="text-muted">
        Ouvre la fiche pour saisir le contact, ou complète plusieurs fiches à la fois avec l’import
        CSV des nageurs.
      </p>
      <ul className="list">
        {members.map((m) => (
          <li key={m.id}>
            <Link className="line" to={`/groupes/${m.groupId}`} state={{ person: m.id }}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold wrap-anywhere">{m.name}</span>
                <span className="block text-sm text-muted">{m.groups.join(" · ")}</span>
              </span>
              <span className="font-semibold text-brand">Ouvrir ›</span>
            </Link>
          </li>
        ))}
        {!members.length && <li className="line text-muted">Aucun nageur sans contact.</li>}
      </ul>
    </>
  );
}

const columns =
  "grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,11rem))] md:items-center";

function Line({
  m,
  closed,
  set,
}: {
  m: MemberFile;
  closed: boolean;
  set(field: FileField, received: boolean): void;
}) {
  const left = missingFields(m).length;
  return (
    <div role="group" aria-label={m.name} className={columns}>
      <div className="min-w-0">
        <strong className="wrap-anywhere">{m.name}</strong>
        <span className="block text-sm text-muted">
          {m.groups.join(" · ")}
          {left > 0 && <span className="text-warn md:hidden"> · {left} manquant(s)</span>}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 md:contents">
        {FILE_FIELDS.map((f) =>
          f === "consent" && m.adult ? (
            <p key={f} className="flex min-h-11 items-center text-sm text-muted">
              Majeur
            </p>
          ) : (
            <label
              key={f}
              className={cn(
                "flex min-h-11 min-w-0 items-center gap-2 rounded-lg border px-2 text-sm font-medium",
                m[f] ? "border-ok/40 bg-ok/10 text-ok" : "border-line",
              )}
            >
              <input
                type="checkbox"
                className="size-5 shrink-0"
                aria-label={LABELS[f]}
                checked={m[f]}
                disabled={closed}
                onChange={(e) => set(f, e.target.checked)}
              />
              <span aria-hidden="true">{m[f] ? "Reçue" : "Manque"}</span>
            </label>
          ),
        )}
      </div>
    </div>
  );
}
