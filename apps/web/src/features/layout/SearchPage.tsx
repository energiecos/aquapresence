import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { dayFr, addDays, toParisDate } from "@aquapresence/shared";
import { api } from "../../lib/api";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { useActiveGroups } from "../../db/repository";
import { useAuth } from "../auth/AuthContext";
import { PageHeader } from "./PageHeader";
type Results = {
  groups: { id: string; name: string }[];
  people: { id: string; groupId: string; first: string; last: string; group: string }[];
  sessions: {
    id: string;
    groupId: string;
    date: string;
    start: string;
    location: string | null;
    group: string;
  }[];
};
export function SearchPage() {
  const groups = useActiveGroups();
  const { user } = useAuth();
  const [text, set] = useState("");
  const [q, submit] = useState("");
  const result = useQuery({
    queryKey: ["search", user?.id, groups.map((g) => g.id), q],
    enabled: q.length >= 2,
    gcTime: 0,
    retry: false,
    networkMode: "always",
    queryFn: ({ signal }) => api<Results>("/api/search", { body: { q }, signal }),
  });
  const data = result.data;
  const today = toParisDate(new Date().toISOString());
  const link = "block min-h-11 py-3 border-b border-line last:border-0 text-brand font-semibold";
  return (
    <section className="max-w-5xl space-y-4">
      <PageHeader title="Rechercher dans le club" search={false} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() === q) void result.refetch();
          else submit(text.trim());
        }}
        className="flex flex-wrap gap-2"
      >
        <input
          aria-label="Nom, groupe, lieu ou date"
          type="search"
          autoFocus
          minLength={2}
          maxLength={80}
          required
          placeholder="Nom, groupe, lieu ou date"
          value={text}
          onChange={(e) => {
            set(e.target.value);
            submit("");
          }}
          className="flex-1 min-w-0 rounded-xl p-3 border border-line bg-surface"
        />
        <Button type="submit" disabled={text.trim().length < 2} loading={result.isFetching}>
          Chercher
        </Button>
      </form>
      <p className="text-sm text-muted">
        Recherche en ligne dans les groupes actifs et les séances enregistrées. Jusqu’à 12 résultats
        par catégorie. Pour une date, saisis le jour, le mois et l’année avec des barres obliques.
      </p>
      {result.isError && <p role="alert">{result.error.message}</p>}
      {data && (
        <div className="grid gap-3 md:grid-cols-3">
          <Card>
            <h2 className="font-bold">Nageurs</h2>
            {data.people.length
              ? data.people.map((s) => (
                  <Link
                    className={link}
                    key={s.id}
                    state={{ person: s.id }}
                    to={"/groupes/" + s.groupId}
                  >
                    {s.last} {s.first} · {s.group}
                  </Link>
                ))
              : "Aucun résultat"}
          </Card>
          <Card>
            <h2 className="font-bold">Groupes</h2>
            {data.groups.length
              ? data.groups.map((g) => (
                  <Link className={link} key={g.id} to={"/groupes/" + g.id}>
                    {g.name}
                  </Link>
                ))
              : "Aucun résultat"}
          </Card>
          <Card>
            <h2 className="font-bold">Séances</h2>
            {data.sessions.length
              ? data.sessions.map((s) => {
                  const cached = s.date >= addDays(today, -30) && s.date <= addDays(today, 7);
                  return (
                    <Link
                      key={s.id}
                      className={link}
                      to={
                        cached
                          ? "/appel/" + s.id
                          : "/historique?" +
                            new URLSearchParams({ day: s.date, groupId: s.groupId })
                      }
                    >
                      {dayFr(s.date)} · {s.start}
                      <span className="block text-sm">
                        {s.group} {s.location}
                      </span>
                      {!cached && <small>Bilan de la journée</small>}
                    </Link>
                  );
                })
              : "Aucun résultat"}
          </Card>
        </div>
      )}
    </section>
  );
}
