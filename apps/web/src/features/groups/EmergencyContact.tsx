import type { Swimmer } from "@aquapresence/shared";
import { Icon } from "../../components/ui/Icon";

/** One tap to call, without network for the display. The number comes from the office. */
export function EmergencyContact({ swimmer }: { swimmer: Swimmer }) {
  const contact = swimmer.emergency;
  if (!contact) return <p className="text-sm text-muted">Aucun contact d’urgence enregistré.</p>;
  return (
    <a
      href={"tel:" + contact.phone.replace(/[^\d+]/g, "")}
      aria-label={`Appeler le contact d’urgence de ${swimmer.firstName} : ${contact.name}, ${contact.phone}`}
      className="flex min-h-14 items-center gap-3 rounded-xl border border-danger px-4 py-2 text-danger"
    >
      <Icon name="phone" />
      <span className="min-w-0">
        <span className="block text-sm">Contact d’urgence · {contact.name}</span>
        <span className="block text-lg font-bold">{contact.phone}</span>
      </span>
    </a>
  );
}
