import type { SessionStatus } from "./constants.js";
import { toParisDate, toParisTime } from "./dates.js";

export function callLabel(
  s: { status: SessionStatus; date: string; endTime: string; facilityClosed?: boolean },
  marks: number,
  now = new Date(),
) {
  if (s.facilityClosed) return "Suspendue";
  if (s.status === "cancelled") return "Annulée";
  if (s.status === "done") return marks ? "Terminée" : "Terminée sans pointage";
  const iso = now.toISOString(),
    date = toParisDate(iso);
  const past = s.date < date || (s.date === date && s.endTime <= toParisTime(iso));
  if (past) return marks ? "Incomplète" : "Sans appel";
  return marks ? "En cours" : "Planifiée";
}
