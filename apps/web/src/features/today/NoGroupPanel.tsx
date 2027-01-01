import { canAccess } from "@aquapresence/shared";
import { Link } from "react-router";
import { Card } from "../../components/ui/Card";
import { useAuth } from "../auth/AuthContext";
import { useUnread } from "../communications/CommunicationsPage";
import { NoticeLines, useNotices } from "../layout/Notices";
import { useTrials } from "../trials/useTrials";
import { ToDo } from "./ToDo";

/** An account without any group, a secretary for instance: what the club says instead of an empty day. */
export function NoGroupPanel() {
  const { user } = useAuth();
  const { total, waiting } = useUnread();
  const trials = useTrials().data?.trials.filter((t) => t.can.approve).length ?? 0;
  const notices = useNotices();
  const publisher = canAccess(user, "notices");
  return (
    <div className="max-w-3xl space-y-5">
      <ToDo
        tasks={[
          { count: total, label: "Messages non lus", to: "/messages" },
          { count: trials, label: "Nageurs à l’essai à valider", to: "/essais" },
          { count: waiting, label: "Remplacements à examiner", to: "/remplacements" },
        ]}
      />
      <section aria-label="Annonces en cours" className="space-y-3">
        <h2 className="text-lg font-bold">Annonces en cours</h2>
        <ul className="list">
          {notices.data ? (
            <NoticeLines items={notices.data} />
          ) : (
            <li className="line text-muted">
              {notices.isError ? "Annonces indisponibles. Vérifie ta connexion." : "Chargement…"}
            </li>
          )}
          {notices.data?.length === 0 && (
            <li className="line text-muted">Aucune annonce pour le moment.</li>
          )}
          {publisher && (
            <li>
              <Link to="/admin/alertes" className="line font-semibold text-brand">
                Gérer les annonces
              </Link>
            </li>
          )}
        </ul>
      </section>
      {(user?.staffProfile ?? "coach") === "coach" && (
        <Card className="text-muted">
          Tu n’as pas encore de groupe. Le bureau doit t’ajouter à une équipe pour que tes séances
          s’affichent ici.
        </Card>
      )}
    </div>
  );
}
