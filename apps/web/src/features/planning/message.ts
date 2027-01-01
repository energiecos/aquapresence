import type { Closure, PlanningSession } from "@aquapresence/shared";
import { shortDay } from "../today/Week";

type Told = Pick<PlanningSession, "groupName" | "date" | "startTime" | "endTime">;

/** What the families and the swimmers read. Never the name of a swimmer. */
export function cancelledText(club: string, sessions: Told[]) {
  const line = (s: Told) => `${shortDay(s.date)}, de ${s.startTime} à ${s.endTime}`;
  const [first] = sessions;
  if (first && sessions.length === 1)
    return `${club} : la séance « ${first.groupName} » du ${line(first)}, est annulée.`;
  return [
    `${club} : séances annulées`,
    ...[...sessions]
      .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))
      .map((s) => `- ${s.groupName} : ${line(s)}`),
  ].join("\n");
}

export function closureText(club: string, c: Omit<Closure, "id">) {
  const days =
    c.startDate === c.endDate
      ? `le ${shortDay(c.startDate)}`
      : `du ${shortDay(c.startDate)} au ${shortDay(c.endDate)}`;
  const hours =
    c.startTime === "00:00" && c.endTime === "24:00" ? "" : `, de ${c.startTime} à ${c.endTime}`;
  return `${club} : fermeture ${days}${hours}.\nLieu : ${c.location || "tous les sites"}.\nMotif : ${c.reason}.\nLes séances prévues à ce moment n’ont pas lieu.`;
}
