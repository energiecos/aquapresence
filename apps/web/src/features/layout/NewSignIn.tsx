import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button";
import { api } from "../../lib/api";

const key = (owner: string) => "aq.signIns." + owner;
type SignIns = { now: string; signIns: { device: string | null; at: string }[] };

function readSeen(owner: string) {
  try {
    return localStorage.getItem(key(owner));
  } catch {
    return null;
  }
}
function storeSeen(owner: string, at: string) {
  try {
    localStorage.setItem(key(owner), at);
  } catch {
    /* Shown again next time. */
  }
}

/** Warns every other device of the account when a browser never seen before signs in. */
export function NewSignIn({ owner }: { owner: string }) {
  const [seen, setSeen] = useState(() => readSeen(owner));
  const q = useQuery({
    queryKey: ["sign-ins", owner],
    queryFn: async ({ signal }) => {
      const data = await api<SignIns>("/api/auth/sign-ins", { signal, syncOwner: owner });
      // First visit: start from the server clock, a phone running fast would hide sign-ins.
      if (!readSeen(owner)) {
        storeSeen(owner, data.now);
        setSeen(data.now);
      }
      return data;
    },
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: "always",
    retry: false,
  });
  const fresh = seen ? (q.data?.signIns ?? []).filter((s) => s.at > seen) : [];
  if (!fresh.length) return null;
  function acknowledge() {
    const last = fresh[0]!.at; // newest first
    storeSeen(owner, last);
    setSeen(last);
  }
  return (
    <aside
      role="alert"
      aria-label="Nouvelle connexion"
      className="mb-3 space-y-2 rounded-xl border border-line bg-surface p-3 text-sm"
    >
      <p className="font-bold">Nouvel appareil connecté à ton compte</p>
      <ul>
        {fresh.map((s) => (
          <li key={s.at}>
            {s.device ?? "Appareil"} · {new Date(s.at).toLocaleString("fr-FR")}
          </li>
        ))}
      </ul>
      <p>
        Si ce n’est pas toi, change ton mot de passe : tous les autres appareils seront déconnectés.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={acknowledge}>
          C’était moi
        </Button>
        <Link to="/mot-de-passe" className="py-2 font-semibold text-danger underline">
          Changer mon mot de passe
        </Link>
      </div>
    </aside>
  );
}
