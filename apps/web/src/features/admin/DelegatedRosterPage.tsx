import { appliesToTeam } from "@aquapresence/shared";
import { Card } from "../../components/ui/Card";
import { useActiveGroups } from "../../db/repository";
import { useAuth } from "../auth/AuthContext";
import { RosterExport } from "./RosterExport";
export function DelegatedRosterPage() {
  const { user } = useAuth();
  const teams = useActiveGroups().filter(
    (g) => user?.role === "admin" || (user && appliesToTeam(user, g.id)),
  );
  return (
    <Card className="space-y-4">
      <h2 className="text-xl font-bold">Exporter les effectifs</h2>
      <p>
        {user?.role === "admin"
          ? "Tous les groupes actifs du club."
          : "Seuls tes groupes autorisés sont inclus. L’export limite la naissance à l’année."}
      </p>
      {teams.length ? (
        <RosterExport groups={teams} />
      ) : (
        <p className="text-muted">
          Aucun groupe actif autorisé. Vérifie ton affectation avec le club.
        </p>
      )}
    </Card>
  );
}
