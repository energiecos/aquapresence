// Every shape exchanged between web and api. Entities = API output; *Input = API input.
import { z } from "zod";
import {
  ATTENDANCE_STATUSES,
  ERROR_CODES,
  ROLES,
  SEASON_STATUSES,
  SESSION_STATUSES,
} from "./constants.js";
import { addDays, toParisDate } from "./dates.js";
import { permissionFields } from "./permissions.js";
import { laneList, lanePlan, laneSettings, laneSteps, laneUseSchema } from "./lanes.js";
import { MAX_SESSION_FILES, trainingFile, trainingText } from "./trainings.js";
import { fitsOpening, venueChain, venueKey, venueList, type Venue } from "./venues.js";

// Avoid dynamic code generation under the PWA’s strict Content-Security-Policy.
if (typeof globalThis === "object" && "document" in globalThis) z.config({ jitless: true });

// --- primitives ---
export const idSchema = z.uuid();
export const isoSchema = z.iso.datetime(); // ISO 8601 UTC timestamp
export const dateSchema = z.iso.date(); // A real calendar day, including leap-year checks.
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/); // Paris wall time
const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const nameSchema = z.string().trim().min(1).max(100);
const notesSchema = z.string().trim().max(500); // no health data: reminded in the UI
export const IDLE_TIMEOUT_MS = 30 * 60_000;
export const PASSWORD_MIN_LENGTH = 15;
export const passwordSchema = z
  .string()
  .max(200)
  .refine((s) => Array.from(s).length >= PASSWORD_MIN_LENGTH && !!s.trim());

const roleSchema = z.enum(ROLES);
const attendanceStatusSchema = z.enum(ATTENDANCE_STATUSES);
const seasonStatusSchema = z.enum(SEASON_STATUSES);
const sessionStatusSchema = z.enum(SESSION_STATUSES);

// --- entities (what the API returns; never the password hash) ---
export const userSchema = z.object({
  ...permissionFields,
  id: idSchema,
  username: z.string(),
  displayName: z.string(),
  role: roleSchema,
  mustChangePassword: z.boolean(),
  mustSetupMfa: z.boolean().optional(),
  hasOwnFactor: z.boolean().optional(),
  active: z.boolean(),
  createdAt: isoSchema,
  updatedAt: isoSchema,
});

export const seasonSchema = z.object({
  id: idSchema,
  label: z.string(),
  startDate: dateSchema,
  endDate: dateSchema,
  status: seasonStatusSchema,
  closedAt: isoSchema.nullable(),
});

const groupOptions = {
  priority: z.number().int().min(0).max(9999).optional(),
  coachIds: z
    .array(idSchema)
    .max(200)
    .refine((a) => a.length === new Set(a).size)
    .optional(),
};
export const groupSchema = z.object({
  ...groupOptions,
  id: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  color: colorSchema,
  archived: z.boolean(),
  createdAt: isoSchema,
  updatedAt: isoSchema,
});

export const slotSchema = z.object({
  id: idSchema,
  groupId: idSchema,
  weekday: z.number().int().min(1).max(7),
  startTime: timeSchema,
  endTime: timeSchema,
  location: z.string().nullable(),
  defaultCoachId: idSchema.nullable(),
  coachLocked: z.boolean(),
  active: z.boolean(),
  updatedAt: isoSchema,
});

export const enrollmentPeriod = z.object({
  seasonId: idSchema,
  startDate: dateSchema,
  endDate: dateSchema,
  // ISO weekdays this swimmer comes on: « le vendredi seulement ». null = every session of the group.
  days: z
    .array(z.int().min(1).max(7))
    .min(1)
    .refine((d) => new Set(d).size === d.length)
    .nullish(),
});
/** Someone to call for a swimmer. Entered by the office, read by the team. */
export const emergencyContact = z.object({
  name: z.string().trim().min(1).max(80),
  phone: z
    .string()
    .trim()
    .max(25)
    .regex(/^\+?[\d ().-]+$/)
    .refine((v) => v.replace(/\D/g, "").length >= 6),
});
export type EmergencyContact = z.infer<typeof emergencyContact>;

/** Days a swimmer told they would miss, both included. Never why. */
export const awayPeriod = z
  .object({ from: dateSchema, to: dateSchema })
  .refine((p) => p.to >= p.from && p.to <= addDays(p.from, 366));
export type AwayPeriod = z.infer<typeof awayPeriod>;

export const swimmerSchema = z.object({
  period: enrollmentPeriod.optional(),
  createdBy: idSchema.nullish(),
  deletedAt: isoSchema.nullish(),
  id: idSchema,
  groupId: idSchema,
  firstName: z.string(),
  lastName: z.string(),
  birthYear: z.number().int().nullable(),
  birthDate: dateSchema.nullish(),
  birthDatePrivate: z.boolean().optional(), // A coach can only read the year of a full date.
  notes: z.string().nullable(),
  emergency: emergencyContact.nullish(),
  away: awayPeriod.nullish(),
  trial: z.boolean().optional(), // tries the group, not approved yet
  archived: z.boolean(),
  createdAt: isoSchema,
  updatedAt: isoSchema,
  updatedBy: idSchema.nullable(),
});

export const sessionSchema = z.object({
  id: idSchema,
  groupId: idSchema,
  seasonId: idSchema,
  slotId: idSchema.nullable(),
  date: dateSchema,
  startTime: timeSchema,
  endTime: timeSchema,
  location: z.string().nullable(),
  coachId: idSchema.nullable(),
  coachLocked: z.boolean(),
  coachAssignedAt: isoSchema.nullable(),
  coachAssignedBy: idSchema.nullable(),
  status: sessionStatusSchema,
  notes: z.string().nullable(),
  // Copied from the library, then free: a later change there never rewrites a session.
  training: z.string().nullish(),
  trainingFiles: trainingFile.array().nullish(),
  createdBy: idSchema,
  createdAt: isoSchema,
  updatedAt: isoSchema,
  deletedAt: isoSchema.nullable(),
});

export const attendanceSchema = z.object({
  sessionId: idSchema,
  swimmerId: idSchema,
  status: attendanceStatusSchema,
  comment: z.string().nullable(),
  updatedAt: isoSchema, // client timestamp: last write wins
  updatedBy: idSchema,
});

// --- inputs ---
// Existing accounts keep their old password until it is changed.
export const loginInput = z.object({
  otp: z.string().trim().max(64).optional(),
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});
export const changePasswordInput = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

export const createUserInput = z.object({
  ...permissionFields,
  username: z.string().trim().min(3).max(50),
  displayName: nameSchema,
  role: roleSchema,
}); // the provisional password is generated by the server and returned once
export const updateUserInput = z
  .object({
    ...permissionFields,
    expectedUpdatedAt: isoSchema,
    displayName: nameSchema,
    role: roleSchema,
    active: z.boolean(),
  })
  .partial();

export const createGroupInput = z.object({
  ...groupOptions,
  name: nameSchema,
  description: notesSchema.nullish(),
  color: colorSchema,
});
export const updateGroupInput = createGroupInput
  .partial()
  .extend({ archived: z.boolean().optional() });

const slotInput = z.object({
  weekday: slotSchema.shape.weekday,
  startTime: timeSchema,
  endTime: timeSchema,
  location: z.string().trim().max(100).nullish(),
  defaultCoachId: idSchema.nullish(),
  coachLocked: z.boolean().default(false),
});
export const createSlotInput = slotInput
  .extend({ alsoOn: z.array(slotSchema.shape.weekday).max(6).default([]) }) // same slot, other days
  .refine((s) => new Set([s.weekday, ...s.alsoOn]).size === s.alsoOn.length + 1);
// coachLocked redeclared: partial() would keep its default(false) and silently unlock on every PATCH.
export const updateSlotInput = slotInput
  .omit({ coachLocked: true })
  .partial()
  .extend({
    coachLocked: z.boolean().optional(),
    active: z.boolean().optional(),
    // also rewrite future, not-yet-started sessions already created from this slot
    applyToFuture: z.boolean().default(false),
  });

export const createSwimmerInput = z.object({
  id: idSchema, // UUID v7 generated client-side
  groupId: idSchema,
  firstName: nameSchema,
  lastName: nameSchema,
  birthYear: z
    .number()
    .int()
    .min(1930)
    .refine((y) => y <= Number(toParisDate(new Date().toISOString()).slice(0, 4)))
    .nullish(),
  birthDate: dateSchema
    .refine((d) => d >= "1930-01-01" && d <= toParisDate(new Date().toISOString()))
    .nullish(),
  notes: notesSchema.nullish(),
  emergency: emergencyContact.nullish(), // administrators only
  trial: z.boolean().optional(), // always the case when a coach creates the card
  sourceId: idSchema.optional(), // a swimmer of another group who tries this one
});
export const updateSwimmerInput = createSwimmerInput
  .omit({ id: true, trial: true, sourceId: true })
  .partial()
  .extend({ archived: z.boolean().optional(), away: awayPeriod.nullish() });

export const createSessionInput = z.object({
  id: idSchema, // UUID v7 generated client-side
  groupId: idSchema,
  slotId: idSchema.nullish(),
  date: dateSchema,
  startTime: timeSchema,
  endTime: timeSchema,
  location: z.string().trim().max(100).nullish(),
  notes: notesSchema.nullish(),
});
export const updateSessionInput = createSessionInput
  .pick({ startTime: true, endTime: true, location: true, notes: true })
  .partial()
  .extend({
    status: z.enum(["planned", "done"]).optional(), // cancelling has its own route
    training: trainingText.nullish(),
    trainingFiles: trainingFile.array().max(MAX_SESSION_FILES).optional(),
  });

// Historical reports can compare several seasons. Limit each request to five years.
export const validReportRange = (r: { from: string; to: string }) =>
  r.from <= r.to && Date.parse(r.to) - Date.parse(r.from) <= 1830 * 864e5;

export const createSeasonInput = z
  .object({ label: z.string().trim().min(1).max(50), startDate: dateSchema, endDate: dateSchema })
  .refine((s) => s.startDate < s.endDate, { message: "La fin doit suivre le début." })
  // ACL2-7: a season drives session generation; keep it to a sporting year.
  .refine((s) => Date.parse(s.endDate) - Date.parse(s.startDate) <= 400 * 864e5, {
    message: "Une saison dure au plus 400 jours.",
  });

const MAX_RANGE_DAYS = 62;
export const dateRangeQuery = z
  .object({ from: dateSchema, to: dateSchema })
  .refine((r) => r.from <= r.to, { message: "from doit précéder to." })
  .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= MAX_RANGE_DAYS * 864e5, {
    message: `Période limitée à ${MAX_RANGE_DAYS} jours.`,
  });

export const auditQuery = z.object({
  action: z.string().min(1).max(50).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export const assignInput = z.object({
  coachId: idSchema.nullable(),
  locked: z.boolean(),
  expected: z.object({ coachId: idSchema.nullable(), locked: z.boolean() }).optional(),
});

const sessionIds = z
  .array(idSchema)
  .min(1)
  .max(200)
  .refine((a) => new Set(a).size === a.length);
/** `withCalls`: the user saw that a roll call would leave the statistics. No reason is ever asked. */
export const assignSessionsInput = z.strictObject({
  ids: sessionIds,
  coachId: idSchema.nullable(),
  locked: z.boolean(),
});
export const assignedSessionsSchema = z.object({ count: z.number() });
export const removeSessionsInput = z.strictObject({
  ids: sessionIds,
  withCalls: z.boolean().default(false),
});
export const restoreSessionsInput = z.strictObject({ ids: sessionIds });
export const removedSessionsSchema = z.object({ count: z.number(), trials: z.number() });
export const restoredSessionsSchema = z.object({ count: z.number(), unassigned: z.number() });

const attendanceEntryInput = z.object({
  swimmerId: idSchema,
  status: attendanceStatusSchema,
  comment: notesSchema.nullish(),
  updatedAt: isoSchema,
});
export const putAttendanceInput = z.object({ entries: z.array(attendanceEntryInput).max(1000) });

// --- offline sync (SPEC §8) ---
const sessionRef = z.object({ sessionId: idSchema });
const mutation = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.object({ id: idSchema, type: z.literal(type), payload, clientUpdatedAt: isoSchema });

export const MAX_ATTENDANCE_ENTRIES = 200;
export const mutationSchema = z.discriminatedUnion("type", [
  mutation("session.create", createSessionInput),
  mutation("session.claim", sessionRef),
  mutation("session.takeover", sessionRef),
  mutation("session.release", sessionRef),
  mutation("session.cancel", sessionRef),
  mutation("session.update", sessionRef.extend(updateSessionInput.shape)),
  mutation(
    "attendance.upsert",
    sessionRef.extend({
      entries: z
        .array(attendanceEntryInput.omit({ updatedAt: true }))
        .min(1)
        .max(MAX_ATTENDANCE_ENTRIES),
    }),
  ),
  mutation(
    "attendance.clear",
    sessionRef.extend({ swimmerIds: z.array(idSchema).min(1).max(MAX_ATTENDANCE_ENTRIES) }),
  ),
  mutation("swimmer.create", createSwimmerInput),
  mutation("swimmer.update", z.object({ swimmerId: idSchema }).extend(updateSwimmerInput.shape)),
]);
const MAX_PUSH_BATCH = 200;
// Envelope only: each mutation is validated alone, so one bad mutation is rejected instead of blocking the queue.
export const pushInput = z.object({
  mutations: z
    .array(z.looseObject({ id: idSchema }))
    .min(1)
    .max(MAX_PUSH_BATCH),
});

const serverStateSchema = z.object({
  coachId: idSchema.nullable(),
  coachName: z.string().nullable(),
  locked: z.boolean(),
});
export const rejectionSchema = z.object({
  id: idSchema,
  code: z.enum(ERROR_CODES),
  message: z.string(),
  serverState: serverStateSchema.optional(),
});
export const pushResultSchema = z.object({
  applied: z.array(idSchema),
  rejected: z.array(rejectionSchema),
});

export const bootstrapQuery = z.object({ since: isoSchema.optional() });
const dailyHours = z.union([timeSchema, z.literal("24:00")]);
export const closureInput = z
  .object({
    startDate: dateSchema,
    endDate: dateSchema,
    startTime: timeSchema,
    endTime: dailyHours,
    reason: z.string().trim().min(1).max(160),
    location: z.string().trim().max(120),
  })
  .refine((c) => c.startDate <= c.endDate && c.startTime < c.endTime);
const closureSchema = closureInput.safeExtend({ id: idSchema });
export type Closure = z.infer<typeof closureSchema>;
type Period = Omit<Closure, "id" | "reason">;
type Timed = { date: string; startTime: string; endTime: string; location?: string | null };
const during = (p: Period, s: Timed) =>
  p.startDate <= s.date &&
  s.date <= p.endDate &&
  p.startTime < s.endTime &&
  s.startTime < p.endTime;
export function isClosed(
  periods: readonly Period[],
  session: Timed,
  venues: readonly Venue[] = [],
) {
  const chain = venueChain(venues, session.location);
  if (chain.length && !fitsOpening(chain, session)) return true;
  return periods.some(
    (p) =>
      during(p, session) &&
      (!p.location ||
        venueKey(p.location) === venueKey(session.location) ||
        chain.some(
          (v) =>
            venueKey(v.name) === venueKey(p.location) ||
            v.aliases.some((a) => venueKey(a) === venueKey(p.location)),
        )),
  );
}
/**
 * Why a one-off session cannot be created there and then, or null. While one place is closed, an
 * empty or invented place would slip past the closure: `known` lists the places a coach may name.
 */
export function closureProblem(
  periods: readonly Period[],
  session: Timed,
  venues: readonly Venue[],
  known?: readonly (string | null)[],
) {
  if (isClosed(periods, session, venues)) return "L’établissement est fermé sur ce créneau.";
  const place = periods.find((p) => p.location && during(p, session))?.location;
  if (!place) return null;
  const key = venueKey(session.location);
  if (!key) return `${place} : fermeture sur ce créneau. Précise le lieu de la séance.`;
  if (known && !venueChain(venues, key).length && !known.some((k) => venueKey(k) === key))
    return `${place} : fermeture sur ce créneau. Choisis un lieu connu du club ou demande au bureau.`;
  return null;
}
/** Every place is closed from morning to night: the screens then offer no new session. */
export function closedAllDay(periods: readonly Period[], date: string, venues: readonly Venue[]) {
  const day = { date, startTime: "00:00", endTime: "23:59" };
  const full = periods.filter((p) => p.startTime === "00:00" && p.endTime >= "23:59");
  const places = venues.map((v) => ({ ...v, open: [] })); // their usual hours do not matter here
  const ends = places.filter((v) => !places.some((x) => x.parent === v.id));
  return (
    isClosed(full, day) ||
    (!!ends.length && ends.every((v) => isClosed(full, { ...day, location: v.name }, places)))
  );
}
export const noticeInput = z
  .object({
    title: z.string().trim().min(1).max(100),
    message: z.string().trim().min(1).max(1500),
    starts: z.iso.datetime({ local: true, precision: -1 }),
    ends: z.iso.datetime({ local: true, precision: -1 }),
    audience: z.enum(["all", "coach", "admin"]),
    level: z.enum(["info", "event", "important"]),
    enabled: z.boolean(),
  })
  .refine((n) => n.starts < n.ends);
export const noticeSchema = noticeInput.safeExtend({ id: idSchema, revision: idSchema });
export type Notice = z.infer<typeof noticeSchema>;
export const calendarSchema = z.object({
  venueNames: z.array(z.string()).optional(),
  closures: z.array(closureSchema),
  notices: z.array(noticeSchema),
});
export const bootstrapSchema = z.object({
  completeRoster: z.boolean().optional(),
  // The club's rule for repeated absences, so that the roll call can show them offline.
  absences: z
    .object({ consecutive: z.number(), excuses: z.enum(["ignore", "absence", "break"]) })
    .optional(),
  venues: venueList.optional(),
  lanes: lanePlan.optional(), // absent when the option is off
  closures: z.array(closureSchema).optional(),
  serverTime: isoSchema, // send back as `since` next time
  full: z.boolean(), // false: delta, merge it; true: replace everything
  seasons: z.array(seasonSchema),
  groupIds: z.array(idSchema).optional(),
  groups: z.array(groupSchema),
  slots: z.array(slotSchema),
  swimmers: z.array(swimmerSchema),
  coaches: z.array(
    userSchema.pick({ id: true, displayName: true }).extend({ active: z.boolean().optional() }),
  ),
  sessions: z.array(sessionSchema),
  attendance: z.array(attendanceSchema), // complete roll call of every session above
});

// --- stats and exports (SPEC §7, §10) ---
const period = { from: dateSchema, to: dateSchema };
const orderedMsg = { message: "Période invalide ou supérieure à cinq ans." };

const GRANULARITIES = ["session", "week", "month", "season", "year"] as const;
export const statsQuery = z
  .object({
    groupId: idSchema.optional(),
    coachId: idSchema.optional(),
    swimmerId: idSchema.optional(),
    ...period,
    granularity: z.enum(GRANULARITIES).default("month"),
  })
  .refine(validReportRange, orderedMsg);
export const swimmerStatsQuery = z
  .object({ groupId: idSchema.optional(), coachId: idSchema.optional(), ...period })
  .refine(validReportRange, orderedMsg);

// `?groupIds=a,b` or `?groupIds=a&groupIds=b`
const idList = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : [v]).flatMap((s) => s.split(",")).filter(Boolean))
  .pipe(z.array(idSchema));
export const EXPORT_LAYOUTS = ["detail", "matrix", "summary"] as const;
export const exportsQuery = z
  .object({
    format: z.enum(["xlsx", "csv"]).default("xlsx"),
    layout: z.enum(EXPORT_LAYOUTS).default("detail"), // csv only: the xlsx always has its 5 sheets
    groupIds: idList.optional(),
    coachIds: idList.optional(),
    ...period,
  })
  .refine(validReportRange, orderedMsg);

const counts = {
  present: z.number().int(),
  absent: z.number().int(),
  excuse: z.number().int(),
  retard: z.number().int(),
  rate: z.number().min(0).max(1).nullable(), // (present + retard) / …, null when nothing to divide
};
const statBucketSchema = z.object({
  key: z.string(), // session id | 2027-W09 | 2027-03 | 2026-2027 | 2027
  from: dateSchema,
  to: dateSchema,
  sessions: z.number().int(), // sessions with a roll call
  marks: z.number().int(),
  ...counts,
});
const swimmerStatSchema = z.object({
  swimmerId: idSchema,
  firstName: z.string(),
  lastName: z.string(),
  groupId: idSchema,
  groupName: z.string(),
  sessions: z.number().int(), // roll-called, non-cancelled sessions of the swimmer's group
  ...counts,
});
export interface CoachStat {
  coachId: string;
  displayName: string;
  sessions: number;
  rollCallsDone: number;
  rollCallsMissing: number; // ended without any mark
  groups: { id: string; name: string }[];
}
// Response bodies of GET /stats and GET /stats/swimmers (reportRoutes).
export const statsResponseSchema = z.object({
  provisional: z.number().int().optional(),
  granularity: z.enum(GRANULARITIES),
  buckets: z.array(statBucketSchema),
});
export const swimmerStatsResponseSchema = z.object({ swimmers: z.array(swimmerStatSchema) });

// --- Admin responses (the admin screens are online only and parse what /api/admin/* sends) ---
const sessionSlice = {
  id: idSchema,
  groupName: z.string(),
  date: dateSchema,
  startTime: timeSchema,
};
export const usersResponseSchema = z.object({ users: z.array(userSchema) });
export const createUserResponseSchema = z.object({
  user: userSchema,
  temporaryPassword: z.string(),
});
export const updateUserResponseSchema = z.object({
  user: userSchema,
  freedSessions: z.number().int(),
  // locked sessions of a deactivated coach: the admin must reassign them
  lockedSessions: z.array(z.object({ ...sessionSlice, groupId: idSchema, endTime: timeSchema })),
});
export const resetPasswordResponseSchema = z.object({ temporaryPassword: z.string() });
const adminGroupSchema = groupSchema.extend({ swimmerCount: z.number().int() });
export const groupDeletionSchema = z.object({
  applicants: z.int().nonnegative().optional(),
  name: nameSchema,
  activeSwimmers: z.number().int().nonnegative(),
  archivedSwimmers: z.number().int().nonnegative(),
  slots: z.number().int().nonnegative(),
  sessions: z.number().int().nonnegative(),
  closedSessions: z.number().int().nonnegative(),
  marks: z.number().int().nonnegative(),
  externalMarks: z.number().int().nonnegative(),
  forceRequired: z.boolean(),
  confirmation: z.string().regex(/^[a-f0-9]{64}$/),
});
export const forceGroupDeletionInput = groupDeletionSchema
  .pick({ name: true, confirmation: true })
  .extend({ force: z.literal(true) })
  .strict();
export type GroupDeletion = z.infer<typeof groupDeletionSchema>;
export type ForceGroupDeletion = z.infer<typeof forceGroupDeletionInput>;

export const adminGroupsResponseSchema = z.object({ groups: z.array(adminGroupSchema) });
export const slotsResponseSchema = z.object({ slots: z.array(slotSchema) });
export const laneBoard = z.object({
  revision: idSchema.nullable(),
  plan: laneSettings,
  venues: venueList,
  places: z.array(z.string()), // names worth proposing for a pool
  groups: z.array(adminGroupSchema), // in use only, like their slots
  // `swimmers`: how many are awaited that weekday, whatever their usual group.
  slots: z.array(slotSchema.extend({ swimmers: z.int() })),
});
export type LaneBoard = z.infer<typeof laneBoard>;
export const saveLanesInput = z.strictObject({
  revision: idSchema.nullable(),
  plan: laneSettings,
});
/** `lanes: null` = back to the usual lanes. */
export const sessionLanesInput = z.strictObject({
  sessionId: idSchema,
  lanes: laneList.nullable(),
  steps: laneSteps.optional(),
});
const planningSessionSchema = sessionSchema.extend({
  groupPriority: z.number().optional(),
  facilityClosed: z.boolean().optional(),
  laneUse: laneUseSchema.nullish(),
  groupName: z.string(),
  groupColor: colorSchema,
  coachName: z.string().nullable(),
  attendanceCount: z.number().int(),
  swimmerCount: z.number().int(),
});
export const planningResponseSchema = z.object({
  sessions: z.array(planningSessionSchema),
  removed: z.array(planningSessionSchema).optional(), // for those who may put them back
});
export const seasonsResponseSchema = z.object({ seasons: z.array(seasonSchema) });
export const closeSeasonResponseSchema = z.object({
  season: seasonSchema,
  nextSeason: seasonSchema,
  nextSeasonCreated: z.boolean(),
  archive: z.object({ folder: z.string(), files: z.array(z.string()) }),
});
export const archivesResponseSchema = z.object({
  archives: z.array(
    z.object({
      season: z.string(),
      files: z.array(z.object({ name: z.string(), size: z.number(), modifiedAt: isoSchema })),
    }),
  ),
});
const nullableRate = z.number().nullable(); // null when there is no mark
export const overviewSchema = z.object({
  season: seasonSchema.nullable(),
  freeSessions: z.array(
    z.object({
      ...sessionSlice,
      groupId: idSchema,
      groupColor: colorSchema,
      endTime: timeSchema,
      locked: z.boolean(),
    }),
  ),
  /** Null until the office ticks a first status this season. */
  incompleteFiles: z.number().int().nullable().optional(),
  trials: z.number().int().optional(),
  incompatible: z
    .array(
      z.object({
        id: idSchema,
        groupId: idSchema,
        groupName: z.string(),
        coachName: z.string(),
        when: z.string(),
      }),
    )
    .optional(),
  missingRollCalls: z.object({
    count: z.number().int(),
    items: z.array(
      z.object({
        ...sessionSlice,
        groupId: idSchema,
        state: z.string().optional(),
        coachName: z.string().nullable(),
      }),
    ),
  }),
  presence: z.object({
    rate: nullableRate,
    byGroup: z.array(
      z.object({
        groupId: idSchema,
        groupName: z.string(),
        marks: z.number().int(),
        rate: nullableRate,
      }),
    ),
  }),
  coaches: z.array(
    z.object({
      coachId: idSchema,
      displayName: z.string(),
      sessions: z.number().int(),
      rollCallsDone: z.number().int(),
    }),
  ),
});
export const auditResponseSchema = z.object({
  items: z.array(
    z.object({
      id: idSchema,
      userId: idSchema,
      userName: z.string(),
      action: z.string(),
      entity: z.string(),
      entityId: z.string(),
      createdAt: isoSchema,
      payload: z.unknown(),
    }),
  ),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});

// --- API error body ---
export const errorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string().optional() }),
});

// --- inferred types ---
export type User = z.infer<typeof userSchema>;
export type Season = z.infer<typeof seasonSchema>;
export type Group = z.infer<typeof groupSchema>;
export type Slot = z.infer<typeof slotSchema>;
export type Swimmer = z.infer<typeof swimmerSchema>;
export type Session = z.infer<typeof sessionSchema>;
export type Attendance = z.infer<typeof attendanceSchema>;
export type CreateUserInput = z.infer<typeof createUserInput>;
export type UpdateUserInput = z.infer<typeof updateUserInput>;
export type CreateGroupInput = z.infer<typeof createGroupInput>;
export type UpdateGroupInput = z.infer<typeof updateGroupInput>;
export type CreateSlotInput = z.infer<typeof createSlotInput>;
export type UpdateSlotInput = z.infer<typeof updateSlotInput>;
export type CreateSwimmerInput = z.infer<typeof createSwimmerInput>;
export type UpdateSwimmerInput = z.infer<typeof updateSwimmerInput>;
export type CreateSessionInput = z.infer<typeof createSessionInput>;
export type UpdateSessionInput = z.infer<typeof updateSessionInput>;
export type CreateSeasonInput = z.infer<typeof createSeasonInput>;
export type Overview = z.infer<typeof overviewSchema>;
export type AssignSessionsInput = z.infer<typeof assignSessionsInput>;
export type RemoveSessionsInput = z.infer<typeof removeSessionsInput>;
export type AssignInput = z.infer<typeof assignInput>;
export type AdminGroup = z.infer<typeof adminGroupSchema>;
export type PlanningSession = z.infer<typeof planningSessionSchema>;
export type UpdateUserResponse = z.infer<typeof updateUserResponseSchema>;
export type PutAttendanceInput = z.infer<typeof putAttendanceInput>;
export type Mutation = z.infer<typeof mutationSchema>;
export type MutationType = Mutation["type"];
export type ServerState = z.infer<typeof serverStateSchema>;
export type Rejection = z.infer<typeof rejectionSchema>;
export type PushResult = z.infer<typeof pushResultSchema>;
export type Bootstrap = z.infer<typeof bootstrapSchema>;
export type Granularity = (typeof GRANULARITIES)[number];
export type ExportsQuery = z.infer<typeof exportsQuery>;
export type StatBucket = z.infer<typeof statBucketSchema>;
export type SwimmerStat = z.infer<typeof swimmerStatSchema>;
