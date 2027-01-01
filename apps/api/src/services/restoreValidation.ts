import { z } from "zod";
import {
  ATTENDANCE_STATUSES,
  MESSAGE_KINDS,
  MESSAGE_STATES,
  SESSION_STATUSES,
  SEASON_STATUSES,
  dateSchema,
  timeSchema,
  closureInput,
  rateInput,
  limitRule,
  rejectionSchema,
  watchRules,
  sheetData,
  supervisionSchema,
  hourDeclaration,
  intakeChoices,
  planInput,
  trainingFile,
  trainingFileName,
  trainingInput,
  trainingText,
  awayPeriod,
  emergencyContact,
  enrollmentPeriod,
  lanePlan,
} from "@aquapresence/shared";
import type { Db } from "../db/index.js";
import { AppError } from "../errors.js";

// Use the same parsers as the consuming services. Do not copy data, names or
// raw parser errors into the message returned to the administrator.
export class InvalidBackupSection extends AppError {
  constructor(section: string) {
    super(
      "VALIDATION_ERROR",
      "Copie incompatible dans la rubrique « " +
        section +
        " ». Vérifie la version et essaie une autre sauvegarde. Aucune donnée restaurée.",
    );
  }
}

const timeRange = z
  .object({ startTime: timeSchema, endTime: timeSchema })
  .refine((r) => r.startTime < r.endTime);
const period = z
  .object({ startDate: dateSchema, endDate: dateSchema })
  .refine((r) => r.startDate <= r.endDate);
const states = z.enum(SEASON_STATUSES);
const sessionStates = z.enum(SESSION_STATUSES);
const attendanceStates = z.enum(ATTENDANCE_STATUSES);
const message = z.object({ kind: z.enum(MESSAGE_KINDS), status: z.enum(MESSAGE_STATES) });
const appliedIntake = z.record(z.string().min(1), z.string().min(1));
const swap = z.object({
  declined: z.array(z.string()),
  state: z.enum(["open", "pending", "accepted", "cancelled"]),
});
const rejected = rejectionSchema
  .omit({ id: true })
  .extend({ sessionId: z.string().nullish() })
  .strict();
const policy = supervisionSchema.nullable();

export function validateRestoredData(db: Db) {
  // Iterate on the SQLite connection so validation never materializes a second copy of a table.
  const rows = (query: string) =>
    db.$client.prepare(query).iterate() as Iterable<Record<string, unknown>>;
  let section = "Saisons et inscriptions";
  const requireMatch = (ok: boolean) => {
    if (!ok) throw new InvalidBackupSection(section);
  };
  try {
    for (const row of rows(
      "SELECT start_date AS startDate,end_date AS endDate,status FROM seasons",
    )) {
      period.parse(row);
      states.parse(row.status);
    }
    for (const row of rows("SELECT emergency FROM swimmers WHERE emergency IS NOT NULL"))
      emergencyContact.nullable().parse(JSON.parse(String(row.emergency)));
    for (const row of rows("SELECT away FROM swimmers WHERE away IS NOT NULL"))
      awayPeriod.nullable().parse(JSON.parse(String(row.away)));
    for (const row of rows(
      "SELECT start_date AS startDate,end_date AS endDate,days FROM enrollments",
    )) {
      period.parse(row);
      enrollmentPeriod.shape.days.parse(row.days && JSON.parse(String(row.days)));
    }
    for (const row of rows("SELECT start_date AS startDate,end_date AS endDate FROM camps"))
      period.parse(row);
    for (const row of rows("SELECT group_id AS groupId,minimum,maximum FROM capacity_rules"))
      limitRule.parse(row);

    section = "Créneaux et séances";
    for (const row of rows("SELECT start_time AS startTime,end_time AS endTime FROM slots"))
      timeRange.parse(row);
    for (const row of rows(
      "SELECT start_time AS startTime,end_time AS endTime,date,status,training,training_files AS files FROM sessions",
    )) {
      trainingText.nullable().parse(row.training);
      trainingFile.array().parse(JSON.parse(String(row.files ?? "[]")));
      dateSchema.parse(row.date);
      timeRange.parse(row);
      sessionStates.parse(row.status);
    }
    for (const row of rows(
      "SELECT start_date AS startDate,end_date AS endDate,start_time AS startTime,end_time AS endTime,reason,location FROM closures",
    ))
      closureInput.parse(row);
    for (const row of rows("SELECT payload FROM lane_plan"))
      lanePlan.parse(JSON.parse(String(row.payload)));
    section = "Cahier d’entraînement";
    for (const row of rows("SELECT title,content FROM trainings")) trainingInput.parse(row);
    for (const row of rows("SELECT name FROM training_files")) trainingFileName.parse(row.name);
    section = "Présences";
    for (const row of rows("SELECT DISTINCT status FROM attendance"))
      attendanceStates.parse(row.status);

    section = "Planning prévisionnel";
    for (const row of rows("SELECT season_id AS seasonId,proposal FROM plan_scenarios"))
      requireMatch(planInput.parse(JSON.parse(String(row.proposal))).seasonId === row.seasonId);
    for (const row of rows("SELECT proposal FROM plan_revisions"))
      planInput.parse(JSON.parse(String(row.proposal)));
    for (const row of rows("SELECT payload FROM supervision_policy"))
      policy.parse(JSON.parse(String(row.payload)));
    for (const row of rows("SELECT season_id AS seasonId,payload FROM coach_hours"))
      requireMatch(
        hourDeclaration.parse(JSON.parse(String(row.payload))).seasonId === row.seasonId,
      );

    section = "Rentrée";
    for (const row of rows("SELECT state,payload FROM season_intakes")) {
      const data = JSON.parse(String(row.payload));
      if (row.state === "applied") appliedIntake.parse(data);
      else {
        requireMatch(row.state === "draft" || row.state === "approved");
        intakeChoices.parse(data);
      }
    }
    section = "Tarifs et relevés";
    for (const row of rows(
      "SELECT start_date AS startDate,end_date AS endDate,start_time AS startTime,end_time AS endTime,coach_id AS coachId,cents FROM coach_rates",
    ))
      rateInput.parse(row);
    for (const row of rows("SELECT coach_id AS coachId,month,revision,payload FROM timesheets")) {
      const sheet = sheetData.parse(JSON.parse(String(row.payload)));
      requireMatch(
        sheet.coachId === row.coachId &&
          sheet.month === row.month &&
          sheet.revision === row.revision,
      );
    }
    section = "Assiduité";
    for (const row of rows("SELECT payload FROM watch_settings"))
      watchRules.parse(JSON.parse(String(row.payload)));
    section = "Messages et remplacements";
    for (const row of rows("SELECT DISTINCT kind,status FROM communications")) message.parse(row);
    for (const row of rows(
      "SELECT start_date AS startDate,end_date AS endDate,start_time AS startTime,end_time AS endTime FROM coach_absences",
    )) {
      period.parse(row);
      timeRange.parse(row);
    }
    for (const row of rows("SELECT state,declined FROM substitutions"))
      swap.parse({ ...row, declined: JSON.parse(String(row.declined)) });
    section = "Synchronisation";
    for (const row of rows("SELECT result,rejection_json AS rejection FROM processed_mutations")) {
      if (row.result === "applied") requireMatch(row.rejection === null);
      else {
        requireMatch(row.result === "rejected" && row.rejection !== null);
        rejected.parse(JSON.parse(String(row.rejection)));
      }
    }
  } catch {
    throw new InvalidBackupSection(section);
  }
}
