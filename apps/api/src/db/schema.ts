// SPEC §6. Timestamps = ISO UTC text; session dates = "YYYY-MM-DD", times = "HH:mm" (Paris). IDs = UUID v7.
import type { AwayPeriod, Delegation, EmergencyContact, TrainingFile } from "@aquapresence/shared";
import {
  ATTENDANCE_STATUSES,
  MESSAGE_KINDS,
  MESSAGE_STATES,
  ROLES,
  SEASON_STATUSES,
  SESSION_STATUSES,
} from "@aquapresence/shared";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

const bool = (name: string) => integer(name, { mode: "boolean" });

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ROLES }).notNull(),
  mustChangePassword: bool("must_change_password").notNull().default(true),
  active: bool("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const syncContacts = sqliteTable("sync_contacts", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  contact: text("contact").notNull(),
  pull: text("pull"),
  lastError: text("last_error"),
  pushed: text("pushed"),
  rejected: integer("rejected"),
});

export const userDelegations = sqliteTable("user_delegations", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  grants: text("grants", { mode: "json" }).$type<Delegation>().notNull(),
});

export const adminMfa = sqliteTable("admin_mfa", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  secret: text("secret").notNull(),
  lastStep: integer("last_step").notNull(),
  recoveryHashes: text("recovery_hashes", { mode: "json" }).$type<string[]>().notNull(),
});

export const authSessions = sqliteTable("auth_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
  device: text("device"), // generic label, see deviceName()
});

export const seasons = sqliteTable("seasons", {
  id: text("id").primaryKey(),
  label: text("label").notNull().unique(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  status: text("status", { enum: SEASON_STATUSES }).notNull().default("active"),
  closedAt: text("closed_at"),
});

// No owner column on purpose: responsibility is per session.
export const groups = sqliteTable("groups", {
  priority: integer("priority").notNull().default(100),
  coachIds: text("coach_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  color: text("color").notNull(),
  archived: bool("archived").notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const slots = sqliteTable(
  "slots",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id),
    weekday: integer("weekday").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    location: text("location"),
    defaultCoachId: text("default_coach_id").references(() => users.id),
    coachLocked: bool("coach_locked").notNull().default(false),
    active: bool("active").notNull().default(true),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [check("slots_weekday_check", sql`${t.weekday} BETWEEN 1 AND 7`)],
);

export const swimmers = sqliteTable(
  "swimmers",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id),
    createdBy: text("created_by").references(() => users.id),
    deletedAt: text("deleted_at"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    birthYear: integer("birth_year"),
    birthDate: text("birth_date"),
    notes: text("notes"),
    emergency: text("emergency", { mode: "json" }).$type<EmergencyContact | null>(),
    away: text("away", { mode: "json" }).$type<AwayPeriod | null>(),
    archived: bool("archived").notNull().default(false),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    updatedBy: text("updated_by").references(() => users.id),
  },
  (t) => [index("swimmers_group_idx").on(t.groupId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(), // client-generated
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id),
    facilityClosed: bool("facility_closed").notNull().default(false),
    seasonId: text("season_id")
      .notNull()
      .references(() => seasons.id),
    slotId: text("slot_id").references(() => slots.id),
    date: text("date").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    location: text("location"),
    coachId: text("coach_id").references(() => users.id), // the single responsible coach
    coachLocked: bool("coach_locked").notNull().default(false),
    coachAssignedAt: text("coach_assigned_at"),
    coachAssignedBy: text("coach_assigned_by").references(() => users.id),
    status: text("status", { enum: SESSION_STATUSES }).notNull().default("planned"),
    notes: text("notes"),
    training: text("training"),
    trainingFiles: text("training_files", { mode: "json" }).$type<TrainingFile[]>(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
  },
  (t) => [
    // SQLite treats NULLs as distinct: ad-hoc sessions (slot_id NULL) are not constrained.
    unique("sessions_slot_date_unique").on(t.slotId, t.date),
    index("sessions_group_date_idx").on(t.groupId, t.date),
    index("sessions_coach_date_idx").on(t.coachId, t.date),
    index("sessions_season_idx").on(t.seasonId),
  ],
);

export const attendance = sqliteTable(
  "attendance",
  {
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id),
    swimmerId: text("swimmer_id")
      .notNull()
      .references(() => swimmers.id),
    status: text("status", { enum: ATTENDANCE_STATUSES }).notNull(),
    comment: text("comment"),
    updatedAt: text("updated_at").notNull(), // client timestamp
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.swimmerId] }),
    index("attendance_swimmer_idx").on(t.swimmerId),
  ],
);

export const processedMutations = sqliteTable("processed_mutations", {
  id: text("id").primaryKey(), // mutation uuid: sync idempotence
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  result: text("result", { enum: ["applied", "rejected"] }).notNull(),
  rejectionJson: text("rejection_json"), // { code, message, serverState? }: a replay answers the same
  processedAt: text("processed_at").notNull(),
});

export const club = sqliteTable("club", {
  id: integer("id").primaryKey(),
  revision: text("revision").notNull(),
  identity: text("identity").notNull(),
});

export const auditLog = sqliteTable("audit_log", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  action: text("action").notNull(), // session.claim | takeover | release | assign | lock | unlock, swimmer.*
  entity: text("entity").notNull(),
  entityId: text("entity_id").notNull(),
  payloadJson: text("payload_json"),
  createdAt: text("created_at").notNull(),
});

export const coachRates = sqliteTable("coach_rates", {
  id: text("id").primaryKey(),
  coachId: text("coach_id")
    .notNull()
    .references(() => users.id),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  cents: integer("cents").notNull(),
});
export const closures = sqliteTable("closures", {
  id: text("id").primaryKey(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  reason: text("reason").notNull(),
  location: text("location").notNull(),
});
export const notices = sqliteTable("notices", {
  id: text("id").primaryKey(),
  revision: text("revision").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  audience: text("audience", { enum: ["all", "coach", "admin"] }).notNull(),
  level: text("level", { enum: ["info", "important", "event"] }).notNull(),
  starts: text("starts").notNull(),
  ends: text("ends").notNull(),
  enabled: bool("enabled").notNull(),
});

export const communications = sqliteTable(
  "communications",
  {
    id: text("id").primaryKey(),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    kind: text("kind", { enum: MESSAGE_KINDS }).notNull(),
    body: text("body").notNull(),
    status: text("status", { enum: MESSAGE_STATES }).notNull().default("new"),
    reply: text("reply"),
    groupId: text("group_id").references(() => groups.id, { onDelete: "set null" }),
    sessionId: text("session_id").references(() => sessions.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("communications_kind_idx").on(t.kind, t.updatedAt),
    index("communications_group_idx").on(t.groupId),
  ],
);

export const messageReads = sqliteTable(
  "message_reads",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    messageId: text("message_id")
      .notNull()
      .references(() => communications.id, { onDelete: "cascade" }),
    revision: text("revision").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.messageId] })],
);

export const coachAbsences = sqliteTable("coach_absences", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  approval: bool("approval").notNull(),
  cancelled: bool("cancelled").notNull().default(false),
});
export const substitutions = sqliteTable(
  "substitutions",
  {
    id: text("id").primaryKey(),
    absenceId: text("absence_id")
      .notNull()
      .references(() => coachAbsences.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    candidateId: text("candidate_id").references(() => users.id),
    state: text("state", { enum: ["open", "pending", "accepted", "cancelled"] })
      .notNull()
      .default("open"),
    declined: text("declined", { mode: "json" }).$type<string[]>().notNull().default([]),
  },
  (t) => [unique().on(t.absenceId, t.sessionId)],
);

export const scenarios = sqliteTable(
  "plan_scenarios",
  {
    id: text("id").primaryKey(),
    seasonId: text("season_id")
      .notNull()
      .references(() => seasons.id),
    name: text("name").notNull(),
    revision: integer("revision").notNull(),
    author: text("author").notNull(),
    updatedAt: text("updated_at").notNull(),
    proposal: text("proposal").notNull(),
  },
  (t) => [unique().on(t.seasonId, t.name)],
);
export const publications = sqliteTable("plan_publications", {
  id: text("id").primaryKey(),
  seasonId: text("season_id")
    .notNull()
    .references(() => seasons.id),
  title: text("title").notNull(),
  author: text("author").notNull(),
  publishedAt: text("published_at").notNull(),
  created: integer("created").notNull(),
  withdrawnAt: text("withdrawn_at"),
  removed: integer("removed"),
});
export const planMembers = sqliteTable(
  "plan_members",
  {
    sessionId: text("session_id")
      .primaryKey()
      .references(() => sessions.id, { onDelete: "cascade" }),
    publicationId: text("publication_id")
      .notNull()
      .references(() => publications.id, { onDelete: "cascade" }),
    snapshot: text("snapshot").notNull(),
  },
  (t) => [index("plan_batch_idx").on(t.publicationId)],
);

export const planRevisions = sqliteTable(
  "plan_revisions",
  {
    scenarioId: text("scenario_id")
      .notNull()
      .references(() => scenarios.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    name: text("name").notNull(),
    author: text("author").notNull(),
    updatedAt: text("updated_at").notNull(),
    proposal: text("proposal").notNull(),
  },
  (t) => [primaryKey({ columns: [t.scenarioId, t.revision] })],
);

export const enrollments = sqliteTable(
  "enrollments",
  {
    swimmerId: text("swimmer_id")
      .primaryKey()
      .references(() => swimmers.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull(),
    seasonId: text("season_id")
      .notNull()
      .references(() => seasons.id),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    days: text("days", { mode: "json" }).$type<number[] | null>(), // null = every session
  },
  (t) => [index("enrollment_person_idx").on(t.personId)],
);
/** The swimmer comes on the weekday of `date`: `days` holds a JSON list of ISO weekdays, or null. */
export const onDay = (date: unknown, days: unknown = enrollments.days) =>
  sql`(${days} IS NULL OR instr(${days}, (strftime('%w', ${date}) + 6) % 7 + 1))`;

export const trash = sqliteTable(
  "trash",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["group", "swimmer"] }).notNull(),
    targetId: text("target_id").notNull(),
    label: text("label").notNull(),
    author: text("author").notNull(),
    createdAt: text("created_at").notNull(),
    purgeAfter: text("purge_after").notNull(),
    summary: text("summary").notNull(),
    contents: text("contents").notNull(),
  },
  (t) => [unique().on(t.kind, t.targetId)],
);
export const trashPolicy = sqliteTable("trash_policy", {
  id: integer("id").primaryKey(),
  days: integer("days").notNull(),
});

export const capacityRules = sqliteTable("capacity_rules", {
  groupId: text("group_id")
    .primaryKey()
    .references(() => groups.id, { onDelete: "cascade" }),
  minimum: integer("minimum").notNull(),
  maximum: integer("maximum").notNull(),
});
export const admissions = sqliteTable(
  "admissions",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    birthYear: integer("birth_year"),
    rank: integer("rank").notNull(),
    revision: text("revision").notNull(),
    createdAt: text("created_at").notNull(),
    trialSession: text("trial_session"),
    trialDate: text("trial_date"),
    outcome: text("outcome", { enum: ["present", "absent", "declined"] }),
    converted: bool("converted").notNull().default(false),
  },
  (t) => [
    index("admission_queue").on(t.groupId, t.converted, t.rank),
    index("admission_session").on(t.trialSession),
  ],
);

export const seasonIntakes = sqliteTable("season_intakes", {
  sourceId: text("source_id")
    .primaryKey()
    .references(() => seasons.id),
  targetId: text("target_id")
    .notNull()
    .references(() => seasons.id),
  revision: text("revision").notNull(),
  digest: text("digest").notNull(),
  state: text("state", { enum: ["draft", "approved", "applied"] }).notNull(),
  payload: text("payload").notNull(),
  author: text("author")
    .notNull()
    .references(() => users.id),
  updatedAt: text("updated_at").notNull(),
});

export const venueDirectory = sqliteTable("venue_directory", {
  id: integer("id").primaryKey(),
  revision: text("revision").notNull(),
  payload: text("payload").notNull(),
});

/** One row: the lanes of each pool, group, slot and session. See shared/lanes.ts. */
export const lanePlans = sqliteTable("lane_plan", {
  id: integer("id").primaryKey(),
  revision: text("revision").notNull(),
  payload: text("payload").notNull(),
});

export const supervisionPolicy = sqliteTable("supervision_policy", {
  id: integer("id").primaryKey(),
  revision: text("revision").notNull(),
  payload: text("payload").notNull(),
});

export const coachHours = sqliteTable(
  "coach_hours",
  {
    coachId: text("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    seasonId: text("season_id")
      .notNull()
      .references(() => seasons.id, { onDelete: "cascade" }),
    revision: text("revision").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [primaryKey({ columns: [t.coachId, t.seasonId] })],
);

export const camps = sqliteTable("camps", {
  groupId: text("group_id")
    .primaryKey()
    .references(() => groups.id, { onDelete: "cascade" }),
  seasonId: text("season_id")
    .notNull()
    .references(() => seasons.id),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
});

export const timesheets = sqliteTable(
  "timesheets",
  {
    coachId: text("coach_id")
      .notNull()
      .references(() => users.id),
    month: text("month").notNull(),
    revision: text("revision").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [primaryKey({ columns: [t.coachId, t.month] })],
);

export const watchSettings = sqliteTable("watch_settings", {
  id: integer("id").primaryKey(),
  revision: text("revision").notNull(),
  payload: text("payload").notNull(),
});
export const watchContacts = sqliteTable(
  "watch_contacts",
  {
    swimmerId: text("swimmer_id")
      .notNull()
      .references(() => swimmers.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    seasonId: text("season_id")
      .notNull()
      .references(() => seasons.id, { onDelete: "cascade" }),
    revision: text("revision").notNull(),
    state: text("state", { enum: ["pending", "contacted", "unanswered", "closed"] }).notNull(),
    contacted: text("contacted"),
    nextDate: text("next_date"),
    lastAbsence: text("last_absence").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.swimmerId, t.groupId, t.seasonId] })],
);

export const reportBudgets = sqliteTable("report_budgets", {
  seasonId: text("season_id")
    .primaryKey()
    .references(() => seasons.id, { onDelete: "cascade" }),
  cents: integer("cents").notNull(),
});
export const reportSettings = sqliteTable("report_settings", {
  id: integer("id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).notNull(),
});
export const reportJobs = sqliteTable("report_jobs", {
  id: text("id").primaryKey(),
  seasonId: text("season_id")
    .notNull()
    .references(() => seasons.id, { onDelete: "cascade" }),
  period: text("period").notNull(),
  attempt: text("attempt").notNull(),
  generated: text("generated"),
  pdf: text("pdf"),
  error: text("error"),
});

export const calendarFeeds = sqliteTable("calendar_feeds", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  hash: text("hash").notNull().unique(),
  created: text("created").notNull(),
});

const deviceFields = () => ({
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  created: text("created").notNull(),
  device: text("device"),
});
/** Browsers known for an account, see services/knownDevices.ts. */
export const knownDevices = sqliteTable(
  "known_devices",
  {
    tokenHash: text("token_hash").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    device: text("device"),
    lastSeen: text("last_seen").notNull(),
    eraseAt: text("erase_at"),
    erasedAt: text("erased_at"),
    created: text("created"), // first sign-in, null when only known from an older session
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.tokenHash] }),
    index("known_devices_token").on(t.tokenHash),
  ],
);
export const deviceLocks = sqliteTable("device_locks", deviceFields());
export const devicePush = sqliteTable("device_push", {
  ...deviceFields(),
  endpoint: text("endpoint").notNull().unique(),
  subscription: text("subscription").notNull(),
  prefs: text("prefs").notNull(),
  stamp: text("stamp").notNull(),
  failures: integer("failures").notNull().default(0),
  retry: integer("retry").notNull().default(0),
});

/** Training library shared by the coaches. */
export const trainings = sqliteTable("trainings", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  authorId: text("author_id")
    .notNull()
    .references(() => users.id),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Documents of the library, in base64: the database backups carry them, and the PC copy holds text only. */
export const trainingFiles = sqliteTable(
  "training_files",
  {
    id: text("id").primaryKey(),
    trainingId: text("training_id")
      .notNull()
      .references(() => trainings.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    content: text("content").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("training_files_idx").on(t.trainingId)],
);

/** A card tried in its group. The row goes once the lead coach and the office have approved it. */
export const trials = sqliteTable("trials", {
  swimmerId: text("swimmer_id")
    .primaryKey()
    .references(() => swimmers.id, { onDelete: "cascade" }),
  sourceId: text("source_id").references(() => swimmers.id, { onDelete: "set null" }),
  proposedBy: text("proposed_by").references(() => users.id),
  createdAt: text("created_at").notNull(),
  leadBy: text("lead_by").references(() => users.id),
  officeBy: text("office_by").references(() => users.id),
});

/** Office only: never in a sync pull, an export or a coach answer. Erased by purgeMemberFiles. */
export const memberFiles = sqliteTable(
  "member_files",
  {
    swimmerId: text("swimmer_id")
      .notNull()
      .references(() => swimmers.id, { onDelete: "cascade" }),
    seasonId: text("season_id")
      .notNull()
      .references(() => seasons.id, { onDelete: "cascade" }),
    licence: bool("licence").notNull().default(false),
    fee: bool("fee").notNull().default(false),
    consent: bool("consent").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.swimmerId, t.seasonId] })],
);
