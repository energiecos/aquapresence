// Every local write: check with assignment.ts → optimistic effect → outbox mutation, in ONE Dexie transaction.
// Screens never write elsewhere (SPEC §8). Reads at the bottom are reactive (useLiveQuery).
import {
  addDays,
  assessAttendance,
  availableActions,
  checkAction,
  closureProblem,
  endedForCoach,
  isClosed,
  isAway,
  isoWeekday,
  laneText,
  laneUse,
  MAX_ATTENDANCE_ENTRIES,
  expectedOn,
  registeredOn,
  toParisDate,
  toParisTime,
  uuidv7,
  watchDefaults,
  type AssignmentAction,
  type AssignmentInput,
  type AssignmentUser,
  type Attendance,
  type CreateSessionInput,
  type CreateSwimmerInput,
  type ErrorCode,
  type Group,
  type Mutation,
  type MutationType,
  type SeasonStatus,
  type ServerState,
  type Session,
  type Slot,
  type Swimmer,
  type UpdateSessionInput,
  type UpdateSwimmerInput,
} from "@aquapresence/shared";
import { useLiveQuery } from "dexie-react-hooks";
import { useAuth } from "../features/auth/AuthContext";
import type { HistoryTables } from "../features/history/compute";
import { db, getMeta, setMeta, type OutboxRow } from "./dexie";

// --- local errors (same codes as the server; the rules themselves live in assignment.ts) ---
const MESSAGES: Partial<Record<ErrorCode, string>> = {
  SESSION_UNASSIGNED: "Cette séance n'a pas encore de responsable.",
  SESSION_TAKEN: "Cette séance est déjà prise en charge.",
  SESSION_LOCKED: "Séance verrouillée ou échue. Contacte un administrateur.",
  NOT_SESSION_COACH: "Tu n'es pas le responsable de cette séance.",
  SEASON_CLOSED: "La saison est clôturée : lecture seule.",
  SESSION_CANCELLED: "Cette séance est annulée.",
  ALREADY_SESSION_COACH: "Tu es déjà le responsable de cette séance.",
  NOT_FOUND: "Introuvable.",
};
export class LocalError extends Error {
  constructor(
    readonly code: ErrorCode,
    message?: string,
  ) {
    super(message ?? MESSAGES[code] ?? "Action impossible.");
  }
}

const now = () => new Date().toISOString();
const defined = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

type Payload<T extends MutationType> = Extract<Mutation, { type: T }>["payload"];
type AttendanceEntry = Payload<"attendance.upsert">["entries"][number];

function enqueue<T extends MutationType>(
  type: T,
  payload: Payload<T>,
  sessionId?: string,
  clientUpdatedAt = now(),
) {
  return db.outbox.add({
    id: uuidv7(),
    type,
    payload,
    clientUpdatedAt,
    attempts: 0,
    state: "pending",
    ...(sessionId ? { sessionId } : {}),
  });
}

/** Whoever reads the whole club (« club » right) still writes for their own teams only. */
export const canWriteTeam = (user: AssignmentUser, group?: Pick<Group, "coachIds">) =>
  user.role === "admin" || !group?.coachIds || group.coachIds.includes(user.id);

/** Rule input for a local session (the season status comes from the local seasons table). */
export function assignmentInput(
  user: AssignmentUser,
  s: Pick<Session, "coachId" | "coachLocked" | "status" | "date" | "endTime">,
  group: Pick<Group, "coachIds"> | undefined,
  seasonStatus: SeasonStatus = "active", // season unknown locally: let the server decide
): AssignmentInput {
  const at = now();
  return {
    now: { date: toParisDate(at), time: toParisTime(at) },
    user: { id: user.id, role: user.role },
    session: {
      date: s.date,
      endTime: s.endTime,
      coachId: s.coachId,
      coachLocked: s.coachLocked,
      status: s.status,
      seasonStatus,
      outsideTeam: !canWriteTeam(user, group),
    },
  };
}

async function load(user: AssignmentUser, sessionId: string) {
  const session = await db.sessions.get(sessionId);
  if (!session || session.deletedAt) throw new LocalError("NOT_FOUND");
  const season = await db.seasons.get(session.seasonId);
  const group = await db.groups.get(session.groupId);
  return { session, input: assignmentInput(user, session, group, season?.status) };
}

function check(action: AssignmentAction, input: AssignmentInput) {
  const c = checkAction(action, input);
  if (!c.ok) throw new LocalError(c.code);
}

async function checkOwner(user: AssignmentUser) {
  if ((await getMeta("userId")) !== user.id)
    throw new LocalError("UNAUTHENTICATED", "Compte modifié. Recharge la page.");
}
const WRITE = [db.meta, db.sessions, db.seasons, db.groups, db.attendance, db.outbox];

// --- sessions ---
async function assignment(
  user: AssignmentUser,
  sessionId: string,
  action: "claim" | "takeover" | "release",
) {
  await db.transaction("rw", WRITE, async () => {
    await checkOwner(user);
    const { input } = await load(user, sessionId);
    check(action, input);
    const taken = { coachId: user.id, coachAssignedAt: now(), coachAssignedBy: user.id };
    const patch = {
      claim: taken,
      takeover: taken,
      release: { coachId: null, coachAssignedAt: null, coachAssignedBy: null },
    }[action];
    await db.sessions.update(sessionId, patch);
    await enqueue(`session.${action}`, { sessionId }, sessionId);
  });
}
export const claimSession = (user: AssignmentUser, sessionId: string) =>
  assignment(user, sessionId, "claim");
export const takeOverSession = (user: AssignmentUser, sessionId: string) =>
  assignment(user, sessionId, "takeover");
export const releaseSession = (user: AssignmentUser, sessionId: string) =>
  assignment(user, sessionId, "release");

/** The closure that forbids this one-off session, in words, or null. Same rule as the server. */
export async function closedReason(
  user: AssignmentUser,
  session: Pick<CreateSessionInput, "date" | "startTime" | "endTime" | "location">,
) {
  const known =
    user.role === "admin" ? undefined : (await db.slots.toArray()).map((s) => s.location);
  return closureProblem(
    (await getMeta("closures")) ?? [],
    session,
    (await getMeta("venues")) ?? [],
    known,
  );
}

/** One-off session (no slot): its creator becomes the coach. Returns the new id. */
export async function createSession(
  user: AssignmentUser,
  input: Omit<CreateSessionInput, "id" | "slotId">,
): Promise<string> {
  const id = uuidv7();
  await db.transaction("rw", WRITE, async () => {
    await checkOwner(user);
    const season = (await db.seasons.toArray()).find(
      (s) => s.startDate <= input.date && input.date <= s.endDate,
    );
    const closed = await closedReason(user, input);
    if (closed) throw new LocalError("CONFLICT", closed);
    if (!season) throw new LocalError("VALIDATION_ERROR", "Aucune saison ne couvre cette date.");
    if (season.status === "closed") throw new LocalError("SEASON_CLOSED");
    const at = now();
    if (user.role !== "admin" && input.date < toParisDate(at))
      throw new LocalError(
        "FORBIDDEN",
        "Seul un administrateur peut créer une séance à une date passée.",
      );
    await db.sessions.add({
      id,
      groupId: input.groupId,
      seasonId: season.id,
      slotId: null,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      location: input.location ?? null,
      coachId: user.id,
      coachLocked: false,
      coachAssignedAt: at,
      coachAssignedBy: user.id,
      status: "planned",
      notes: input.notes ?? null,
      createdBy: user.id,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    });
    await enqueue("session.create", { id, ...input }, id);
  });
  return id;
}

/**
 * Offline only (online, the bootstrap already brings today's slot sessions): creates the missing ones
 * from the local slots, ids from the client. The server gives the creator a slot session that has
 * neither default coach nor lock, so those are released again right after the create.
 * shortcut: a colleague who did the same offline makes the second create a CONFLICT (SPEC §L5); fine for a rare case.
 */
export async function ensureSessionsFromSlots(user: AssignmentUser, date: string) {
  await db.transaction("rw", db.tables, async () => {
    await checkOwner(user);
    const season = (await db.seasons.toArray()).find(
      (s) => s.status === "active" && s.startDate <= date && date <= s.endDate,
    );
    if (!season) return;
    const [slots, groups, coaches, today] = await Promise.all([
      db.slots.toArray(),
      db.groups.toArray(),
      db.coaches.toArray(),
      db.sessions.where("date").equals(date).toArray(),
    ]);
    const periods = (await getMeta("closures")) ?? [];
    const venues = (await getMeta("venues")) ?? [];
    const have = new Set(today.map((s) => s.slotId));
    for (const slot of slots) {
      const group = groups.find((g) => g.id === slot.groupId);
      if (
        !group ||
        !canWriteTeam(user, group) ||
        isClosed(periods, { ...slot, date }, venues) ||
        !slot.active ||
        slot.weekday !== isoWeekday(date) ||
        have.has(slot.id) ||
        group?.archived
      )
        continue;
      const id = uuidv7();
      const coachId = coaches.some((c) => c.active !== false && c.id === slot.defaultCoachId)
        ? slot.defaultCoachId
        : slot.coachLocked
          ? null
          : (group.coachIds?.find((id) => coaches.some((c) => c.active !== false && c.id === id)) ??
            null);
      const at = now();
      await db.sessions.add({
        id,
        groupId: slot.groupId,
        seasonId: season.id,
        slotId: slot.id,
        date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        location: slot.location,
        coachId,
        coachLocked: slot.coachLocked,
        coachAssignedAt: coachId ? at : null,
        coachAssignedBy: coachId ? user.id : null,
        status: "planned",
        notes: null,
        createdBy: user.id,
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
      });
      await enqueue(
        "session.create",
        {
          id,
          groupId: slot.groupId,
          slotId: slot.id,
          date,
          startTime: slot.startTime,
          endTime: slot.endTime,
          location: slot.location,
        },
        id,
      );
      if (!coachId && !slot.coachLocked) await enqueue("session.release", { sessionId: id }, id);
    }
  });
}

export async function updateSession(
  user: AssignmentUser,
  sessionId: string,
  patch: UpdateSessionInput,
) {
  await db.transaction("rw", WRITE, async () => {
    await checkOwner(user);
    const { input, session } = await load(user, sessionId);
    if (
      (patch.startTime || patch.endTime || patch.location !== undefined) &&
      isClosed(
        (await getMeta("closures")) ?? [],
        { ...session, ...patch },
        (await getMeta("venues")) ?? [],
      )
    )
      throw new LocalError("CONFLICT", "Établissement fermé sur ce créneau.");
    check("writeAttendance", input); // same rule as the server's PATCH /sessions/:id
    if (
      endedForCoach(input) &&
      ((patch.startTime && patch.startTime !== session.startTime) ||
        (patch.endTime && patch.endTime !== session.endTime) ||
        (session.status === "done" && patch.status === "planned"))
    )
      throw new LocalError("SESSION_LOCKED");
    await db.sessions.update(sessionId, defined(patch));
    await enqueue("session.update", { sessionId, ...patch }, sessionId);
  });
}

// --- roll call ---
async function writeEntries(
  user: AssignmentUser,
  sessionId: string,
  entries: AttendanceEntry[],
  at: string,
) {
  await db.attendance.bulkPut(
    entries.map((e) => ({
      sessionId,
      swimmerId: e.swimmerId,
      status: e.status,
      comment: e.comment ?? null,
      updatedAt: at,
      updatedBy: user.id,
    })),
  );
  // Keep the entire roll call atomic in Dexie and respect the server limit per mutation.
  for (let i = 0; i < entries.length; i += MAX_ATTENDANCE_ENTRIES) {
    const chunk = entries.slice(i, i + MAX_ATTENDANCE_ENTRIES);
    await enqueue("attendance.upsert", { sessionId, entries: chunk }, sessionId, at);
  }
}

/** The marks of some swimmers as they were: undefined = not called yet. */
export type MarksBefore = { swimmerId: string; mark?: Attendance }[];

/** Gives back the marks it replaces, for undoMarks. */
export async function upsertAttendance(
  user: AssignmentUser,
  sessionId: string,
  entries: AttendanceEntry[],
): Promise<MarksBefore> {
  if (!entries.length) return [];
  return db.transaction("rw", WRITE, async () => {
    await checkOwner(user);
    const { input } = await load(user, sessionId);
    check("writeAttendance", input);
    const marks = await db.attendance.bulkGet(
      entries.map((e): [string, string] => [sessionId, e.swimmerId]),
    );
    await writeEntries(user, sessionId, entries, now());
    return entries.map(({ swimmerId }, i) => ({ swimmerId, mark: marks[i] }));
  });
}

/** Present ↔ absent, from the stored mark: a second quick tap comes before the screen shows the first. */
export const toggleMark = (user: AssignmentUser, sessionId: string, swimmerId: string) =>
  db.transaction("rw", WRITE, async () => {
    const mark = await db.attendance.get([sessionId, swimmerId]);
    const status = mark?.status === "present" ? "absent" : "present";
    return upsertAttendance(user, sessionId, [{ swimmerId, status }]);
  });

/** Puts the marks back as they were before an entry, in one go. */
export async function undoMarks(user: AssignmentUser, sessionId: string, before: MarksBefore) {
  await db.transaction("rw", WRITE, async () => {
    await checkOwner(user);
    const { input } = await load(user, sessionId);
    check("writeAttendance", input);
    const at = now();
    const marked = before.flatMap((b) => (b.mark ? [b.mark] : []));
    await writeEntries(
      user,
      sessionId,
      marked.map(({ swimmerId, status, comment }) => ({ swimmerId, status, comment })),
      at,
    );
    const blank = before.filter((b) => !b.mark).map((b) => b.swimmerId);
    await db.attendance.bulkDelete(blank.map((id) => [sessionId, id]));
    for (let i = 0; i < blank.length; i += MAX_ATTENDANCE_ENTRIES) {
      const swimmerIds = blank.slice(i, i + MAX_ATTENDANCE_ENTRIES);
      await enqueue("attendance.clear", { sessionId, swimmerIds }, sessionId, at);
    }
  });
}

/** "Tous présents": every active swimmer of the group, except those who told they would be away. */
export async function setAllPresent(user: AssignmentUser, sessionId: string) {
  const session = await db.sessions.get(sessionId);
  if (!session) throw new LocalError("NOT_FOUND");
  const swimmers = await db.swimmers.where("groupId").equals(session.groupId).toArray();
  return upsertAttendance(
    user,
    sessionId,
    swimmers
      .filter(
        (s) =>
          !s.archived && expectedOn(s, session.date, session.seasonId) && !isAway(s, session.date),
      )
      .map((s) => ({ swimmerId: s.id, status: "present" })),
  );
}

// --- swimmers (any coach of the team may; the server puts theirs on trial, the screen says so at once) ---
export async function createSwimmer(
  user: AssignmentUser,
  input: Omit<CreateSwimmerInput, "id">,
): Promise<string> {
  const id = uuidv7();
  const trial = user.role !== "admin" || input.trial || !!input.sourceId;
  await db.transaction("rw", db.meta, db.swimmers, db.outbox, async () => {
    await checkOwner(user);
    const at = now();
    await db.swimmers.add({
      id,
      groupId: input.groupId,
      createdBy: user.id,
      firstName: input.firstName,
      lastName: input.lastName,
      birthYear: input.birthYear ?? null,
      birthDate: input.birthDate ?? null,
      notes: input.notes ?? null,
      emergency: input.emergency ?? null,
      ...(trial && { trial }),
      archived: false,
      createdAt: at,
      updatedAt: at,
      updatedBy: user.id,
    });
    await enqueue("swimmer.create", { id, ...input });
  });
  return id;
}

export async function updateSwimmer(
  user: AssignmentUser,
  swimmerId: string,
  patch: UpdateSwimmerInput,
) {
  await db.transaction("rw", db.meta, db.swimmers, db.outbox, async () => {
    await checkOwner(user);
    const current = await db.swimmers.get(swimmerId);
    if (!current || current.deletedAt) throw new LocalError("NOT_FOUND");
    await db.swimmers.update(swimmerId, {
      ...defined(patch),
      updatedAt: now(),
      updatedBy: user.id,
    });
    await enqueue("swimmer.update", { swimmerId, ...patch });
  });
}

// --- conflicts (SPEC §8.6) ---
// A conflict is keyed by its session id (swimmer mutations, which have none, by their own row id).
async function conflictRows(key: string): Promise<OutboxRow[]> {
  const rows = (await db.outbox.where("sessionId").equals(key).sortBy("id")).filter(
    (r) => r.state === "conflict",
  );
  if (rows.length) return rows;
  const one = await db.outbox.get(key);
  return one?.state === "conflict" ? [one] : [];
}

const ASSIGNMENT_ROWS = new Set<MutationType>([
  "session.claim",
  "session.takeover",
  "session.release",
]);

/**
 * discard: forget my unsent input (the next pull restores the server's version).
 * takeover-and-resend: take the session over (assignment.ts decides, so never a locked one), then
 * send the roll call again in fresh batches (new ids: the server replays the old rejections for
 * the old ones; stamped now so a colleague's older mark does not win over a deliberate resend).
 */
export async function resolveConflict(
  user: AssignmentUser,
  key: string,
  action: "discard" | "takeover-and-resend",
) {
  await db.transaction("rw", db.tables, async () => {
    await checkOwner(user);
    const rows = await conflictRows(key);
    if (!rows.length) return;

    if (action === "discard") {
      for (const r of rows) {
        if (r.type === "session.create") {
          await db.sessions.delete(key);
          await db.attendance.where("sessionId").equals(key).delete();
        } else if (r.type === "swimmer.create") {
          await db.swimmers.delete((r.payload as Payload<"swimmer.create">).id);
        } else if (r.type === "attendance.upsert") {
          const { entries } = r.payload as Payload<"attendance.upsert">;
          await db.attendance.bulkDelete(entries.map((e) => [key, e.swimmerId]));
        }
      }
      await db.outbox.bulkDelete(rows.map((r) => r.id));
      await setMeta({ key: "needFull", value: true }); // restores what the server really holds
      return;
    }

    if (!rows.every((r) => r.serverState)) {
      throw new LocalError("CONFLICT", "Cette saisie ne peut pas être renvoyée : abandonne-la.");
    }
    const { session, input } = await load(user, key);
    if (session.coachId !== user.id) {
      check("takeover", input);
      await db.sessions.update(key, {
        coachId: user.id,
        coachAssignedAt: now(),
        coachAssignedBy: user.id,
      });
      await enqueue("session.takeover", { sessionId: key }, key);
    }
    await db.outbox.bulkDelete(rows.map((r) => r.id));
    const marks = new Map<string, AttendanceEntry>();
    for (const r of rows) {
      if (r.type === "attendance.upsert") {
        for (const e of (r.payload as Payload<"attendance.upsert">).entries)
          marks.set(e.swimmerId, e);
      } else if (r.type === "attendance.clear") {
        for (const id of (r.payload as Payload<"attendance.clear">).swimmerIds) marks.delete(id);
      }
    }
    if (marks.size) {
      const at = now();
      const entries = [...marks.values()];
      await writeEntries(user, key, entries, at);
    }
    for (const r of rows) {
      // claim / takeover / release are superseded by the takeover above
      if (r.type !== "attendance.upsert" && !ASSIGNMENT_ROWS.has(r.type)) {
        await db.outbox.add({
          ...r,
          id: uuidv7(),
          state: "pending",
          attempts: 0,
          lastError: undefined,
          code: undefined,
          serverState: undefined,
        });
      }
    }
  });
}

// --- reads ---
/** Lanes in words, empty when there is nothing to show. Read once for a whole list. */
async function laneWords() {
  const [plan, venues = []] = await Promise.all([getMeta("lanes"), getMeta("venues")]);
  return (event: Parameters<typeof laneUse>[2] & Parameters<typeof laneText>[1]) =>
    laneText(laneUse(plan, venues, event), event);
}

export type TodaySession = Session & {
  lanes: string;
  inTeam: boolean; // may be changed, not only read
  groupName: string;
  groupColor: string;
  coachName: string | null;
  seasonStatus: SeasonStatus;
  presentCount: number; // present + retard
  markedCount: number;
  swimmerCount: number;
  availableActions: AssignmentAction[];
};
type TodaySessions = {
  mine: TodaySession[];
  available: TodaySession[];
  others: TodaySession[];
};

/** The card view of sessions (any dates), from the local tables; `availableActions` come from assignment.ts. */
async function sessionViews(user: AssignmentUser, rows: Session[]): Promise<TodaySession[]> {
  const [groups, seasons, coaches] = await Promise.all([
    db.groups.toArray(),
    db.seasons.toArray(),
    db.coaches.toArray(),
  ]);
  const lanes = await laneWords();
  const priorities = new Map(groups.map((g) => [g.id, g.priority ?? 100]));
  const live = rows
    .filter((s) => !s.deletedAt && s.status !== "cancelled")
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.startTime.localeCompare(b.startTime) ||
        (priorities.get(a.groupId) ?? 100) - (priorities.get(b.groupId) ?? 100),
    );
  return Promise.all(
    live.map(async (s) => {
      const group = groups.find((g) => g.id === s.groupId);
      const seasonStatus = seasons.find((x) => x.id === s.seasonId)?.status ?? "active";
      const [marks, swimmerCount] = await Promise.all([
        db.attendance.where("sessionId").equals(s.id).toArray(),
        db.swimmers
          .where("groupId")
          .equals(s.groupId)
          .filter((w) => !w.archived && expectedOn(w, s.date, s.seasonId))
          .count(),
      ]);
      const assignment = assignmentInput(user, s, group, seasonStatus);
      assignment.session.markedCount = marks.length;
      return {
        ...s,
        lanes: lanes(s),
        inTeam: canWriteTeam(user, group),
        groupName: group?.name ?? "",
        groupColor: group?.color ?? "#0a5bb5",
        coachName: coaches.find((c) => c.id === s.coachId)?.displayName ?? null,
        seasonStatus,
        presentCount: marks.filter((m) => m.status === "present" || m.status === "retard").length,
        markedCount: marks.length,
        swimmerCount,
        availableActions: availableActions(assignment),
      };
    }),
  );
}

/** Same shape and classification as the server's GET /today, from the local tables. */
export async function todaySessions(user: AssignmentUser, date: string): Promise<TodaySessions> {
  const out: TodaySessions = { mine: [], available: [], others: [] };
  for (const v of await sessionViews(
    user,
    await db.sessions.where("date").equals(date).toArray(),
  )) {
    (v.coachId === user.id ? out.mine : v.coachId === null ? out.available : out.others).push(v);
  }
  return out;
}

export function useTodaySessions(date: string): TodaySessions | undefined {
  const { user } = useAuth();
  return useLiveQuery(
    () => (user ? todaySessions(user, date) : undefined),
    [user?.id, user?.role, date],
  );
}

export type CallView = {
  session: Session;
  lanes: string;
  groupName: string;
  groupColor: string;
  group?: Group;
  coachName: string | null;
  seasonStatus: SeasonStatus;
  swimmers: Swimmer[]; // not archived, by last name
  marks: Map<string, Attendance>; // by swimmer id
  absences: Map<string, number>; // absences in a row before this session, from the club's threshold up
};

/** From the last 30 days held here: shorter than the office's follow-up, but it works offline. */
async function repeatedAbsences(groupId: string, before: string) {
  const rule = await getMeta("absences");
  const found = new Map<string, number>();
  if (!rule) return found;
  const when = (s: Session) => s.date + s.startTime;
  const past = (await db.sessions.where("groupId").equals(groupId).toArray())
    .filter((s) => !s.deletedAt && s.status === "done" && when(s) < before)
    .sort((a, b) => when(a).localeCompare(when(b)));
  const order = new Map(past.map((s, i) => [s.id, i]));
  const history = new Map<string, Attendance[]>();
  for (const m of await db.attendance
    .where("sessionId")
    .anyOf([...order.keys()])
    .toArray())
    history.set(m.swimmerId, [...(history.get(m.swimmerId) ?? []), m]);
  for (const [id, marks] of history) {
    const list = marks
      .sort((a, b) => order.get(a.sessionId)! - order.get(b.sessionId)!)
      .map((m) => ({
        id: m.sessionId,
        status: m.status,
        date: past[order.get(m.sessionId)!]!.date,
      }));
    const { streak } = assessAttendance(list, { ...watchDefaults, ...rule });
    if (streak >= rule.consecutive) found.set(id, streak);
  }
  return found;
}

export async function callView(sessionId: string): Promise<CallView | null> {
  const session = await db.sessions.get(sessionId);
  if (!session || session.deletedAt) return null;
  const [group, season, coach, swimmers, marks] = await Promise.all([
    db.groups.get(session.groupId),
    db.seasons.get(session.seasonId),
    session.coachId ? db.coaches.get(session.coachId) : undefined,
    db.swimmers.where("groupId").equals(session.groupId).toArray(),
    db.attendance.where("sessionId").equals(sessionId).toArray(),
  ]);
  const marked = new Set(marks.map((m) => m.swimmerId)); // days or dates may have changed since
  return {
    session,
    lanes: (await laneWords())(session),
    groupName: group?.name ?? "",
    groupColor: group?.color ?? "#0a5bb5",
    group,
    coachName: coach?.displayName ?? null,
    seasonStatus: season?.status ?? "active",
    swimmers: swimmers
      .filter(
        (s) => !s.archived && (expectedOn(s, session.date, session.seasonId) || marked.has(s.id)),
      )
      .sort(
        (a, b) =>
          a.lastName.localeCompare(b.lastName, "fr") ||
          a.firstName.localeCompare(b.firstName, "fr"),
      ),
    marks: new Map(marks.map((m) => [m.swimmerId, m])),
    absences: await repeatedAbsences(session.groupId, session.date + session.startTime),
  };
}

/** undefined while loading, null when the session is not on this phone. */
export const useCallView = (sessionId: string) =>
  useLiveQuery(() => callView(sessionId), [sessionId]);

export const useActiveGroups = () =>
  useLiveQuery(
    async () =>
      (await db.groups.toArray())
        .filter((g) => !g.archived)
        .sort(
          (a, b) => (a.priority ?? 100) - (b.priority ?? 100) || a.name.localeCompare(b.name, "fr"),
        ),
    [],
  ) ?? [];

export type Conflict = {
  key: string; // session id (or outbox row id for a swimmer mutation)
  rows: OutboxRow[];
  session?: Session;
  groupName?: string;
  serverState?: ServerState;
  message: string;
  canResend: boolean; // takeover-and-resend offered: assignment.ts allows the takeover (never a locked session)
};

export async function listConflicts(user: AssignmentUser, only?: string): Promise<Conflict[]> {
  const rows = (await db.outbox.where("state").equals("conflict").sortBy("id")).filter(
    (r) => !only || r.sessionId === only,
  );
  const byKey = new Map<string, OutboxRow[]>();
  for (const r of rows)
    byKey.set(r.sessionId ?? r.id, [...(byKey.get(r.sessionId ?? r.id) ?? []), r]);
  return Promise.all(
    [...byKey].map(async ([key, group]) => {
      const session = await db.sessions.get(key);
      const serverState = group.find((r) => r.serverState)?.serverState;
      let canResend = false;
      if (session && group.every((r) => r.serverState)) {
        const season = await db.seasons.get(session.seasonId);
        const team = await db.groups.get(session.groupId);
        const input = assignmentInput(user, session, team, season?.status);
        canResend = session.coachId === user.id || checkAction("takeover", input).ok;
      }
      return {
        key,
        rows: group,
        session,
        groupName: session && (await db.groups.get(session.groupId))?.name,
        serverState,
        message: group[0]!.lastError ?? "Saisie refusée par le serveur.",
        canResend,
      };
    }),
  );
}

export function useConflicts(sessionId?: string): Conflict[] {
  const { user } = useAuth();
  return (
    useLiveQuery(() => (user ? listConflicts(user, sessionId) : []), [user?.id, sessionId]) ?? []
  );
}

export function useOutboxCounts(): { pending: number; conflicts: number } {
  return (
    useLiveQuery(async () => {
      const [pending, conflicts] = await Promise.all([
        db.outbox.where("state").equals("pending").count(),
        db.outbox.where("state").equals("conflict").count(),
      ]);
      return { pending, conflicts };
    }) ?? { pending: 0, conflicts: 0 }
  );
}

// --- groups screen ---
type GroupSummary = Group & { swimmerCount: number }; // not archived swimmers

/** Every group of the club (archived ones hidden, like GET /groups) with its headcount. */
export const useGroupSummaries = () =>
  useLiveQuery(async (): Promise<GroupSummary[]> => {
    const today = toParisDate(new Date().toISOString());
    const [groups, swimmers] = await Promise.all([db.groups.toArray(), db.swimmers.toArray()]);
    return groups
      .filter((g) => !g.archived)
      .map((g) => ({
        ...g,
        swimmerCount: swimmers.filter(
          (w) => w.groupId === g.id && !w.archived && registeredOn(w, today),
        ).length,
      }))
      .sort(
        (a, b) => (a.priority ?? 100) - (b.priority ?? 100) || a.name.localeCompare(b.name, "fr"),
      );
  }, []);

export type Member = Swimmer & { groupName: string };
/** Every current card of the active groups on this device, by last name. */
export const useMembers = () =>
  useLiveQuery(async (): Promise<Member[]> => {
    const [groups, swimmers] = await Promise.all([db.groups.toArray(), db.swimmers.toArray()]);
    const names = new Map(groups.filter((g) => !g.archived).map((g) => [g.id, g.name]));
    return swimmers
      .filter((s) => !s.archived && names.has(s.groupId))
      .map((s) => ({ ...s, groupName: names.get(s.groupId)! }))
      .sort(
        (a, b) =>
          a.lastName.localeCompare(b.lastName, "fr") ||
          a.firstName.localeCompare(b.firstName, "fr"),
      );
  }, []);

export type GroupDetail = {
  group: Group;
  swimmers: Swimmer[]; // archived included (the screen filters), by last name
  slots: (Slot & { coachName: string | null; lanes: string })[]; // active, by weekday then start
  upcoming: TodaySession[]; // today → today + 7 days
  absences: Map<string, number>; // absences in a row, from the club's threshold up
};

export async function groupDetail(
  user: AssignmentUser,
  groupId: string,
  today: string,
): Promise<GroupDetail | null> {
  const group = await db.groups.get(groupId);
  if (!group) return null;
  const [swimmers, slots, coaches, sessions] = await Promise.all([
    db.swimmers.where("groupId").equals(groupId).toArray(),
    db.slots.where("groupId").equals(groupId).toArray(),
    db.coaches.toArray(),
    db.sessions.where("date").between(today, addDays(today, 7), true, true).toArray(),
  ]);
  const lanes = await laneWords();
  return {
    group,
    swimmers: swimmers
      .filter((s) => !s.deletedAt)
      .sort(
        (a, b) =>
          a.lastName.localeCompare(b.lastName, "fr") ||
          a.firstName.localeCompare(b.firstName, "fr"),
      ),
    slots: slots
      .filter((s) => s.active)
      .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime))
      .map((s) => ({
        ...s,
        lanes: lanes({ ...s, id: undefined, slotId: s.id }),
        coachName: coaches.find((c) => c.id === s.defaultCoachId)?.displayName ?? null,
      })),
    upcoming: await sessionViews(
      user,
      sessions.filter((s) => s.groupId === groupId),
    ),
    absences: await repeatedAbsences(groupId, addDays(today, 1)),
  };
}

/** undefined while loading, null when the group is not on this phone. */
export function useGroupDetail(groupId: string): GroupDetail | null | undefined {
  const { user } = useAuth();
  const today = toParisDate(now());
  const found = useLiveQuery(
    async () => ({ groupId, detail: user ? await groupDetail(user, groupId, today) : null }),
    [user?.id, user?.role, groupId, today],
  );
  // The hook keeps the previous group until the new one is read.
  return found?.groupId === groupId ? found.detail : undefined;
}

// --- history screen ---
/** Raw local tables for a period (sessions + their roll calls); features/history/compute.ts does the maths. */
async function historyTables(from: string, to: string): Promise<HistoryTables> {
  const [sessions, swimmers, groups, coaches] = await Promise.all([
    db.sessions.where("date").between(from, to, true, true).toArray(),
    db.swimmers.toArray(),
    db.groups.toArray(),
    db.coaches.toArray(),
  ]);
  const attendance = await db.attendance
    .where("sessionId")
    .anyOf(sessions.map((s) => s.id))
    .toArray();
  return { sessions, attendance, swimmers, groups, coaches };
}

export const useHistoryTables = (from: string, to: string, enabled: boolean) =>
  useLiveQuery(() => (enabled ? historyTables(from, to) : undefined), [from, to, enabled]);

export const useCoaches = () =>
  useLiveQuery(
    async () =>
      (await db.coaches.toArray()).sort((a, b) => a.displayName.localeCompare(b.displayName, "fr")),
    [],
  ) ?? [];
