import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";

export function VersionsPage() {
  const query = useQuery({
    queryKey: ["versions"],
    queryFn: () => api<{ changes: string }>("/api/admin/versions"),
  });
  if (!query.data)
    return (
      <p role="status">
        {query.isError ? "Journal indisponible. Vérifie la connexion." : "Chargement du journal…"}
      </p>
    );
  const versions = query.data.changes
    .replaceAll("\r", "")
    .split(/^## (?=\d+\.\d+\.\d+)/m)
    .slice(1)
    .map((block) => {
      const [version, ...lines] = block.trim().split("\n");
      return {
        version,
        items: lines
          .filter((line) => line.startsWith("- "))
          .map((line) => line.slice(2).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")),
      };
    });

  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-bold">Journal des versions</h2>
      {versions.map(({ version, items }, index) => (
        <Card key={version} className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-lg font-bold">AquaPresence {version}</h3>
            {index === 0 && <Badge tone="ok">Version actuelle</Badge>}
          </div>
          <ul className="list-disc space-y-2 pl-5 marker:text-brand">
            {items.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Card>
      ))}
    </section>
  );
}
