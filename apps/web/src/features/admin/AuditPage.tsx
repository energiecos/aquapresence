import {
  dayFr,
  auditResponseSchema,
  formatDateTimeFr,
  usersResponseSchema,
} from "@aquapresence/shared";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Select } from "../../components/ui/Select";
import { useAdminQuery } from "./query";
import { Async } from "./ui";

const PAGE_SIZE = 25;

/** Every action the server writes (services/audit.ts). An unknown one is shown as is. */
const ACTIONS: Record<string, string> = {
  "communication.create": "Message envoyé",
  "communication.update": "Suivi d’un message",
  "backup.schedule": "Sauvegardes programmées",
  "backup.run": "Sauvegarde serveur lancée",
  "backup.download": "Sauvegarde PC téléchargée",
  "backup.restore": "Données restaurées",
  "roster.export": "Liste des nageurs exportée",
  "closures.create": "Fermeture ajoutée",
  "closures.update": "Fermeture modifiée",
  "closures.delete": "Fermeture retirée",
  "notices.create": "Annonce créée",
  "notices.update": "Annonce modifiée",
  "notices.delete": "Annonce supprimée",
  "payroll.create": "Taux ajouté",
  "payroll.update": "Taux modifié",
  "payroll.delete": "Taux retiré",
  "club.update": "Identité du club modifiée",
  "session.claim": "Prise en charge",
  "session.takeover": "Reprise",
  "session.release": "Séance rendue",
  "session.assign": "Affectation imposée",
  "session.lock": "Verrouillage",
  "session.unlock": "Déverrouillage",
  "session.cancel": "Annulation de séance",
  "session.create": "Création de séance",
  "session.update": "Séance modifiée",
  "file.update": "Suivi administratif modifié",
  "training.create": "Séance type ajoutée",
  "training.update": "Séance type modifiée",
  "training.delete": "Séance type supprimée",
  "training.attach": "Document ajouté au cahier",
  "training.detach": "Document retiré du cahier",
  "attendance.upsert": "Appel enregistré",
  "attendance.replace": "Appel remplacé",
  "attendance.clear": "Pointage annulé",
  "attendance.export": "Présences exportées",
  "session.delete": "Séance supprimée",
  "session.restore": "Séance rétablie",
  "user.create": "Compte créé",
  "user.update": "Compte modifié",
  "user.deactivate": "Compte désactivé",
  "plan.publish": "Planning prévisionnel publié",
  "mfa.enable": "Double authentification activée",
  "mfa.disable": "Double authentification désactivée",
  "mfa.recovery": "Code de secours utilisé",
  "mfa.reset": "Double authentification réinitialisée",
  "user.reset-password": "Mot de passe réinitialisé",
  "user.change-password": "Mot de passe modifié",
  "user.sign-out": "Appareils du compte déconnectés",
  "auth.sessions_revoked": "Autres sessions déconnectées",
  "auth.device_lost": "Appareil perdu, accès retirés",
  "auth.new_device": "Connexion depuis un nouvel appareil",
  "auth.device_erased": "Données effacées sur un appareil perdu",
  "user.erase": "Effacement des appareils du compte demandé",
  "device.alerts.add": "Alertes activées sur un appareil",
  "device.alerts.remove": "Alertes retirées d’un appareil",
  "device.locks.add": "Verrou activé sur un appareil",
  "device.locks.remove": "Verrou retiré d’un appareil",
  "user.recover-admin": "Accès administrateur rétabli depuis le serveur",
  "group.force-delete": "Suppression forcée du groupe",
  "group.delete": "Groupe supprimé",
  "group.create": "Groupe créé",
  "group.update": "Groupe modifié",
  "slot.create": "Créneau créé",
  "slot.update": "Créneau modifié",
  "season.create": "Saison créée",
  "season.activate": "Saison activée",
  "season.close": "Saison clôturée",
  "season.reopen": "Saison rouverte",
  "trial.create": "Nageur mis à l’essai",
  "trial.approve": "Essai validé",
  "trial.force": "Nageur à l’essai placé d’office",
  "trial.refuse": "Essai refusé",
  "trial.link": "Essai relié à un nageur du club",
  "swimmer.create": "Nageur ajouté",
  "swimmer.update": "Nageur modifié",
  "swimmer.move": "Nageur déplacé",
  "swimmer.delete": "Nageur supprimé",
  "swimmer.archive": "Nageur archivé",
  "swimmer.unarchive": "Nageur désarchivé",
};

export function AuditPage() {
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const users = useAdminQuery(["users"], "/users", usersResponseSchema);
  const q = useAdminQuery(
    ["audit", action, page],
    `/audit?page=${page}&pageSize=${PAGE_SIZE}${action ? `&action=${encodeURIComponent(action)}` : ""}`,
    auditResponseSchema,
  );
  const who = (id: unknown) =>
    typeof id === "string"
      ? (users.data?.users.find((u) => u.id === id)?.displayName ?? "?")
      : "personne";

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">Journal</h2>
      <Select
        label="Action"
        value={action}
        onChange={(e) => {
          setAction(e.target.value);
          setPage(1);
        }}
      >
        <option value="">Toutes les actions</option>
        {Object.entries(ACTIONS).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </Select>
      <Async q={q}>
        {({ items, total }) => {
          const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
          return (
            <>
              {!items.length && <Card className="text-muted">Aucune entrée.</Card>}
              <ul className="space-y-2">
                {items.map((i) => {
                  const p = (i.payload ?? {}) as Record<string, unknown>;
                  return (
                    <li key={i.id}>
                      <Card className="space-y-0.5 py-3">
                        <p className="font-semibold">{ACTIONS[i.action] ?? i.action}</p>
                        {(i.action === "group.delete" || i.action === "group.force-delete") &&
                          typeof p.name === "string" && <p>{p.name}</p>}
                        {i.action === "group.force-delete" && (
                          <p className="text-muted">
                            {Number(p.activeSwimmers) + Number(p.archivedSwimmers)} nageur(s) ·{" "}
                            {Number(p.slots)} créneau(x) · {Number(p.sessions)} séance(s) ·{" "}
                            {Number(p.marks)} pointage(s)
                          </p>
                        )}
                        {i.entity === "season" && typeof p.label === "string" && (
                          <p>
                            {p.label}
                            {typeof p.previousActiveLabel === "string" &&
                              " · Saison repassée en planifiée : " + p.previousActiveLabel}
                          </p>
                        )}
                        {i.entity === "user" && (
                          <p>
                            {who(i.entityId)}
                            {p.role === "admin" && " · Administrateur"}
                            {p.role === "coach" && " · Entraîneur"}
                            {p.active === true && " · Compte réactivé"}
                            {p.mustChangePassword === true &&
                              " · Changement de mot de passe requis"}
                          </p>
                        )}
                        {i.entity === "session" && "to" in p && (
                          <p>
                            {who(p.from)} → {who(p.to)}
                            {p.locked === true && " 🔒"}
                          </p>
                        )}
                        {i.entity === "session" && typeof p.date === "string" && (
                          <p>
                            {dayFr(p.date)} à {String(p.startTime)}
                            {p.called === true && " · Appel enregistré"}
                          </p>
                        )}
                        {typeof p.reason === "string" && <p className="text-muted">{p.reason}</p>}
                        <p className="text-sm text-muted">
                          {formatDateTimeFr(i.createdAt)} ·{" "}
                          {i.action === "user.recover-admin" ? "Console du serveur" : i.userName}
                        </p>
                      </Card>
                    </li>
                  );
                })}
              </ul>
              <div className="flex items-center gap-2">
                <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Précédent
                </Button>
                <p className="flex-1 text-center text-muted">
                  Page {page} / {pages} · {total}
                </p>
                <Button
                  variant="secondary"
                  disabled={page >= pages}
                  onClick={() => setPage(page + 1)}
                >
                  Suivant
                </Button>
              </div>
            </>
          );
        }}
      </Async>
    </div>
  );
}
