// Single source of truth for who may do what on a session. Pure: no I/O. Used by the API (control) and the UI (buttons).
import type { ErrorCode, Role, SeasonStatus, SessionStatus } from "./constants.js";
import { addDays } from "./dates.js";

export interface AssignmentUser {
  id: string;
  role: Role;
}

export interface AssignmentSession {
  coachId: string | null;
  coachLocked: boolean;
  status: SessionStatus;
  seasonStatus: SeasonStatus;
  date?: string;
  endTime?: string;
  markedCount?: number;
  /** Seen thanks to the « club » right only: whoever is not in the group's team changes nothing. */
  outsideTeam?: boolean;
}

export interface AssignmentInput {
  user: AssignmentUser;
  session: AssignmentSession;
  now?: { date: string; time: string };
}

export type Check = { ok: true } | { ok: false; code: ErrorCode };

const OK: Check = { ok: true };
const no = (code: ErrorCode): Check => ({ ok: false, code });

/** Another team's session, closed season and cancelled session freeze every action. */
function frozen({ user, session: s }: AssignmentInput): Check | undefined {
  if (s.outsideTeam && user.role !== "admin") return no("FORBIDDEN");
  if (s.seasonStatus === "closed") return no("SEASON_CLOSED");
  if (s.status === "cancelled") return no("SESSION_CANCELLED");
}

/** The admin lock only binds coaches: the admin changes the coach through assign. */
const lockedFor = ({ user, session }: AssignmentInput) =>
  session.coachLocked && user.role !== "admin";

/** Failure for a coach who must be the session's coach but is not. */
function notCoach({ user, session }: AssignmentInput): Check | undefined {
  if (session.coachId === null) return no("SESSION_UNASSIGNED");
  if (session.coachId !== user.id) return no("NOT_SESSION_COACH");
}

/** A completed call or elapsed session can be reassigned only by the office. */
export function endedForCoach({ user, session: s, now }: AssignmentInput) {
  return (
    user.role !== "admin" &&
    (s.status === "done" ||
      !!(
        now &&
        s.date &&
        (s.date < now.date || (s.date === now.date && s.endTime && s.endTime <= now.time))
      ))
  );
}

/** Free session, not locked (for coaches), active season. */
export function canClaim(i: AssignmentInput): Check {
  const { user, session } = i;
  if (frozen(i)) return frozen(i)!;
  if (session.coachId === user.id) return no("ALREADY_SESSION_COACH");
  if (session.coachId !== null) return no("SESSION_TAKEN");
  return endedForCoach(i) || lockedFor(i) ? no("SESSION_LOCKED") : OK;
}

/** Session held by someone else, not locked (for coaches). */
export function canTakeOver(i: AssignmentInput): Check {
  const { user, session } = i;
  if (frozen(i)) return frozen(i)!;
  if (session.coachId === null) return no("SESSION_UNASSIGNED");
  if (session.coachId === user.id) return no("ALREADY_SESSION_COACH");
  return endedForCoach(i) || lockedFor(i) ? no("SESSION_LOCKED") : OK;
}

/** I am the coach (even the admin must be: otherwise they use assign), not locked. */
export function canRelease(i: AssignmentInput): Check {
  return frozen(i) ?? notCoach(i) ?? (endedForCoach(i) || lockedFor(i) ? no("SESSION_LOCKED") : OK);
}

/** Coach or admin, but a free session must be claimed first (SPEC §3.2). */
export function canWriteAttendance(i: AssignmentInput): Check {
  if (frozen(i)) return frozen(i)!;
  if (i.session.coachId === null) return no("SESSION_UNASSIGNED");
  if (i.user.role === "admin") return OK;
  if (i.now && i.session.date && i.session.date < addDays(i.now.date, -7))
    return no("SESSION_LOCKED");
  return notCoach(i) ?? OK;
}

/** Admin, or the coach of a non-locked session. */
export function canCancel(i: AssignmentInput): Check {
  if (frozen(i)) return frozen(i)!;
  if (i.user.role === "admin") return OK;
  return (
    notCoach(i) ??
    (endedForCoach(i) || i.session.markedCount || lockedFor(i) ? no("SESSION_LOCKED") : OK)
  );
}

/** Admin only (impose / change / free / lock), on a live session of an open season. Not in RULES: coaches never get it. */
export function canAssign(i: AssignmentInput): Check {
  return i.user.role !== "admin" ? no("FORBIDDEN") : (frozen(i) ?? OK);
}

const RULES = {
  claim: canClaim,
  takeover: canTakeOver,
  release: canRelease,
  writeAttendance: canWriteAttendance,
  cancel: canCancel,
} as const;

export type AssignmentAction = keyof typeof RULES;

/** Runs one rule by name (the API controls with this, so it never re-implements a rule). */
export const checkAction = (action: AssignmentAction, i: AssignmentInput): Check =>
  RULES[action](i);

/** Actions the UI may offer, in display order. */
export function availableActions(i: AssignmentInput): AssignmentAction[] {
  return (Object.keys(RULES) as AssignmentAction[]).filter((a) => RULES[a](i).ok);
}
