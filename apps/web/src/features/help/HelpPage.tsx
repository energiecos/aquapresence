import { plain } from "@aquapresence/shared";
import { useState } from "react";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { useAuth } from "../auth/AuthContext";
import { PageHeader } from "../layout/PageHeader";
import { chapterText, parseGuide, pieces, type Block } from "./guide";
import admin from "./guides/administrateur.md?raw";
import common from "./guides/commun.md?raw";
import coach from "./guides/entraineur.md?raw";
import president from "./guides/president.md?raw";
import sports from "./guides/responsable-sportif.md?raw";
import secretary from "./guides/secretaire.md?raw";
import treasurer from "./guides/tresorier.md?raw";

// Bundled with the app, so that help is also readable without network.
const guides = {
  common: parseGuide(common),
  coach: parseGuide(coach),
  sports: parseGuide(sports),
  secretary: parseGuide(secretary),
  treasurer: parseGuide(treasurer),
  president: parseGuide(president),
  admin: parseGuide(admin),
};
type GuideId = keyof typeof guides;

const Rich = ({ text }: { text: string }) =>
  pieces(text).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

function BlockView({ block }: { block: Block }) {
  if (block.type === "heading") return <h3 className="pt-3 font-bold text-brand">{block.text}</h3>;
  if (block.type === "text")
    return (
      <p>
        <Rich text={block.text} />
      </p>
    );
  const List = block.ordered ? "ol" : "ul";
  return (
    <List
      className={
        (block.ordered ? "list-decimal" : "list-disc") + " space-y-1.5 pl-6 marker:text-brand"
      }
    >
      {block.items.map((item) => (
        <li key={item}>
          <Rich text={item} />
        </li>
      ))}
    </List>
  );
}

export function HelpPage() {
  const { user } = useAuth();
  const own: GuideId = user?.role === "admin" ? "admin" : (user?.staffProfile ?? "coach");
  const [id, setId] = useState<GuideId>(own);
  const [search, setSearch] = useState("");
  const words = plain(search).split(/\s+/).filter(Boolean);
  const found = guides[id].chapters.filter((c) => {
    const text = plain(chapterText(c));
    return words.every((w) => text.includes(w));
  });
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Aide" />
      <Card className="grid gap-3 sm:grid-cols-2">
        <Select label="Guide" value={id} onChange={(e) => setId(e.target.value as GuideId)}>
          {(Object.keys(guides) as GuideId[]).map((g) => (
            <option key={g} value={g}>
              {guides[g].title + (g === own ? " (mon compte)" : "")}
            </option>
          ))}
        </Select>
        <Input
          label="Rechercher dans ce guide"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <p className="text-sm text-muted sm:col-span-2">
          Tes droits peuvent différer du modèle décrit ici. Ton menu montre exactement les rubriques
          ouvertes à ton compte.
        </p>
      </Card>
      <h2 className="text-xl font-bold">{guides[id].title}</h2>
      {!found.length && <p role="status">Aucun chapitre ne contient ces mots.</p>}
      {found.map((c, i) => (
        <details
          // Remounted when the search starts or ends: the results open, the reader can still close them.
          key={id + c.title + !!words.length}
          open={!!words.length || i === 0}
          className="rounded-2xl border border-line/65 bg-surface p-4"
        >
          <summary className="cursor-pointer text-lg font-bold">{c.title}</summary>
          <div className="space-y-3 pt-2">
            {c.blocks.map((b, j) => (
              <BlockView key={j} block={b} />
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
