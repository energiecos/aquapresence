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
import { useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Select } from "../../components/ui/Select";
import { api } from "../../lib/api";
import { useAdminQuery } from "./query";
import { Async, CheckRow, ErrorNote } from "./ui";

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
      <h1 className="text-2xl font-bold">Suivi administratif</h1>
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
  const [params] = useSearchParams();
  const [show, setShow] = useState<"" | "any" | FileField>(
    params.get("afficher") === "incomplets" ? "any" : "",
  );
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
      (!show || touched.has(m.id) || (show === "any" ? !!missing.length : missing.includes(show)))
    );
  });
  const groups = [...new Set(data.members.flatMap((m) => m.groups))].sort((a, b) =>
    a.localeCompare(b, "fr", { numeric: true }),
  );
  const missing = (f: FileField) => inGroup.filter((m) => missingFields(m).includes(f)).length;
  return (
    <>
      <p className="text-muted">
        Coche ce que le club a reçu. Aucun montant ni document n’est enregistré. Seuls les
        administrateurs voient cette page. Ce suivi s’efface après le {dayFr(season.keptUntil)}.
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        <Select label="Saison" value={season.id} onChange={(e) => setSeason(e.target.value)}>
          {data.seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
        <Select
          label="Groupe"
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
        </Select>
        <Select
          label="Afficher"
          value={show}
          onChange={(e) => {
            setShow(e.target.value as typeof show);
            touch(new Set());
          }}
        >
          <option value="">Tous les nageurs</option>
          <option value="any">Dossiers incomplets</option>
          {FILE_FIELDS.map((f) => (
            <option key={f} value={f}>
              {LABELS[f]} : manquante
            </option>
          ))}
        </Select>
      </div>
      <input
        type="search"
        aria-label="Rechercher un nageur"
        placeholder="Nom ou prénom"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="min-h-12 w-full rounded-xl border border-line bg-surface px-4"
      />
      <p role="status" className="font-medium">
        {inGroup.length} nageur(s) · Manquantes :{" "}
        {FILE_FIELDS.map((f) => `${LABELS[f].toLowerCase()} ${missing(f)}`).join(", ")}
      </p>
      {closed && <p className="text-muted">Saison clôturée, consultation seule.</p>}
      <ErrorNote error={save.error} />
      {!closed && list.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {FILE_FIELDS.map((field) => {
            const ids = list.filter((m) => missingFields(m).includes(field)).map((m) => m.id);
            return (
              ids.length > 1 && (
                <Button key={field} variant="secondary" onClick={() => ask({ field, ids })}>
                  Cocher {LABELS[field].toLowerCase()} ({ids.length})
                </Button>
              )
            );
          })}
        </div>
      )}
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
      {!list.length ? (
        <Card>{data.members.length ? "Aucun résultat." : "Aucun nageur dans cette saison."}</Card>
      ) : (
        <ul className="grid gap-3">
          {list.map((m) => (
            <li key={m.id}>
              <Card>
                <Line
                  m={m}
                  closed={closed}
                  set={(field, received) => set([m.id], field, received)}
                />
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Line({
  m,
  closed,
  set,
}: {
  m: MemberFile;
  closed: boolean;
  set(field: FileField, received: boolean): void;
}) {
  return (
    <fieldset disabled={closed} className="md:flex md:items-center md:justify-between md:gap-6">
      <legend className="font-bold wrap-anywhere md:float-left md:w-1/3">
        {m.name}
        <span className="block text-sm font-normal text-muted">{m.groups.join(" · ")}</span>
      </legend>
      <div className="grid md:grow md:grid-cols-3 md:gap-4">
        {FILE_FIELDS.map((f) =>
          f === "consent" && m.adult ? (
            <p key={f} className="flex min-h-12 items-center text-muted">
              Majeur, sans autorisation
            </p>
          ) : (
            <CheckRow key={f} label={LABELS[f]} checked={m[f]} onChange={(v) => set(f, v)} />
          ),
        )}
      </div>
    </fieldset>
  );
}
