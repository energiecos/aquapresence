// Pure helpers of the admin screens (no React, no network).
import {
  dayFr,
  isoWeekday,
  type PlanningSession,
  type Slot,
  type UpdateSlotInput,
} from "@aquapresence/shared";

export const WEEKDAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

/** "2026-12-17" → "Jeu. 17/12" */
export const dayLabel = (date: string) =>
  `${WEEKDAYS[isoWeekday(date) - 1]!.slice(0, 3)}. ${dayFr(date).slice(0, 5)}`;
export const pct = (rate: number | null) => (rate === null ? "—" : `${Math.round(rate * 100)} %`);

type PlanningRow = {
  priority?: number;
  groupId: string;
  name: string;
  color: string;
  days: PlanningSession[][];
};

/** Rows = groups that have a session this week, columns = `days`; a closed place hides its sessions. `onlyFree` keeps live sessions without a coach. */
export function planningGrid(sessions: PlanningSession[], days: string[], onlyFree: boolean) {
  const rows = new Map<string, PlanningRow>();
  for (const s of sessions) {
    const col = days.indexOf(s.date);
    if (
      col < 0 ||
      s.facilityClosed ||
      (onlyFree && (s.coachId !== null || s.status === "cancelled"))
    )
      continue;
    let row = rows.get(s.groupId);
    if (!row) {
      row = {
        priority: s.groupPriority,
        groupId: s.groupId,
        name: s.groupName,
        color: s.groupColor,
        days: days.map(() => []),
      };
      rows.set(s.groupId, row);
    }
    row.days[col]!.push(s);
  }
  return [...rows.values()].sort(
    (a, b) => (a.priority ?? 100) - (b.priority ?? 100) || a.name.localeCompare(b.name),
  );
}

/** Slot form fields as strings / booleans (what inputs hold). */
export type SlotForm = {
  weekday: number;
  startTime: string;
  endTime: string;
  location: string;
  defaultCoachId: string; // "" = none
  coachLocked: boolean;
  active: boolean;
};

export const slotToForm = (s: Slot): SlotForm => ({
  weekday: s.weekday,
  startTime: s.startTime,
  endTime: s.endTime,
  location: s.location ?? "",
  defaultCoachId: s.defaultCoachId ?? "",
  coachLocked: s.coachLocked,
  active: s.active,
});

/**
 * Only the fields that changed: with `applyToFuture`, a field present in the patch is rewritten on every
 * future session of the slot, which would undo an assignment the admin imposed on one session.
 */
export function slotPatch(from: SlotForm, to: SlotForm, applyToFuture: boolean): UpdateSlotInput {
  const next = { ...to, location: to.location.trim() };
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(next) as (keyof SlotForm)[]) {
    if (next[k] === from[k]) continue;
    patch[k] = k === "location" || k === "defaultCoachId" ? next[k] || null : next[k];
  }
  return { ...patch, applyToFuture };
}
