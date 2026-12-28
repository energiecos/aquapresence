// Thin HTTP layer: parse (schemas from shared), call a service, answer. Explicit delegations are checked by the route guard.
import {
  assignInput,
  assignSessionsInput,
  auditQuery,
  canAccess,
  createGroupInput,
  createSeasonInput,
  createSlotInput,
  createUserInput,
  dateRangeQuery,
  dateSchema,
  forceGroupDeletionInput,
  idSchema,
  importSwimmersInput,
  removeSessionsInput,
  restoreSessionsInput,
  updateGroupInput,
  updateSlotInput,
  updateUserInput,
} from "@aquapresence/shared";
import type { FastifyPluginAsync } from "fastify";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { documentLimit, COOKIE } from "../plugins/auth.js";
import { requireAdministration } from "../plugins/delegations.js";
import { registerAdmissions } from "../services/admissions.js";
import { closeSeason, listArchives, resolveArchive } from "../services/archive.js";
import { assignSession, assignSessions } from "../services/assignment.js";
import { listAudit } from "../services/audit.js";
import { registerBackupSchedule } from "../services/backupSchedule.js";
import { registerCalendar } from "../services/calendar.js";
import { registerCamps } from "../services/camps.js";
import { registerCoachPolicy } from "../services/coachPolicy.js";
import { enrollmentPreview } from "../services/enrollmentPreview.js";
import { CSV_TYPE, XLSX_TYPE, contentDisposition } from "../services/exports.js";
import { deleteGroup, previewGroupDeletion } from "../services/groupDeletion.js";
import {
  createGroup,
  createSlot,
  listGroups,
  listSlots,
  updateGroup,
  updateSlot,
} from "../services/groups.js";
import { importSwimmers } from "../services/importSwimmers.js";
import { registerIntake } from "../services/intake.js";
import { registerLanes } from "../services/lanes.js";
import { registerMemberFiles } from "../services/memberFiles.js";
import { overview, planning } from "../services/overview.js";
import { registerPayroll } from "../services/payroll.js";
import { registerPlanner } from "../services/planner.js";
import { registerPortableBackup } from "../services/portableBackup.js";
import { weekPdf } from "../services/printouts.js";
import { registerRoster } from "../services/roster.js";
import { activateSeason, createSeason, listSeasons, reopenSeason } from "../services/seasons.js";
import { removeSessions, restoreSessions } from "../services/sessionRemoval.js";
import { registerTrash } from "../services/trash.js";
import {
  createUser,
  listUsers,
  resetPassword,
  signOutUser,
  updateUser,
} from "../services/users.js";
import { registerVenues } from "../services/venueRoutes.js";

const paramsId = z.object({ id: idSchema });

export const adminRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  app.addHook("preHandler", requireAdministration); // runs after the global session-resolving hook

  registerBackupSchedule(app, db);
  registerPortableBackup(app, db);
  registerCalendar(app, db);
  registerPlanner(app, db);
  registerTrash(app, db);
  registerAdmissions(app, db);
  registerIntake(app, db);
  registerVenues(app, db);
  registerLanes(app, db);
  registerCoachPolicy(app, db);
  registerCamps(app, db);
  registerPayroll(app, db);
  registerRoster(app, db);
  registerMemberFiles(app, db);
  // users
  app.get("/users", async () => ({ users: listUsers(db) }));
  app.post("/users", async (req, reply) => {
    reply.code(201);
    return createUser(db, req.user!, req.cookies[COOKIE]!, createUserInput.parse(req.body));
  });
  app.patch("/users/:id", async (req) =>
    updateUser(
      db,
      req.user!,
      req.cookies[COOKIE]!,
      paramsId.parse(req.params).id,
      updateUserInput.parse(req.body),
    ),
  );
  app.post("/users/:id/reset-password", async (req) =>
    resetPassword(db, req.user!, req.cookies[COOKIE]!, paramsId.parse(req.params).id),
  );
  app.post("/users/:id/sign-out", async (req) =>
    signOutUser(
      db,
      req.user!,
      req.cookies[COOKIE]!,
      paramsId.parse(req.params).id,
      z.object({ erase: z.boolean().optional() }).parse(req.body ?? {}).erase,
    ),
  );

  // groups & slots
  app.get("/swimmers/enrollment-preview", async () => enrollmentPreview(db));
  app.post("/swimmers/import", async (req) =>
    importSwimmers(db, req.user!, importSwimmersInput.parse(req.body)),
  );
  app.get("/groups", async () => ({ groups: listGroups(db) }));
  app.post("/groups", async (req, reply) => {
    reply.code(201);
    return { group: createGroup(db, req.user!, createGroupInput.parse(req.body)) };
  });
  app.get("/groups/:id/deletion", async (req) =>
    previewGroupDeletion(db, req.user!, paramsId.parse(req.params).id),
  );
  app.delete("/groups/:id", async (req) => {
    const input = z
      .union([forceGroupDeletionInput, z.strictObject({}).transform(() => undefined)])
      .parse(req.body ?? {});
    return deleteGroup(db, req.user!, paramsId.parse(req.params).id, input);
  });
  app.patch("/groups/:id", async (req) => ({
    group: updateGroup(
      db,
      req.user!,
      paramsId.parse(req.params).id,
      updateGroupInput.parse(req.body),
    ),
  }));
  app.get("/groups/:id/slots", async (req) => ({
    slots: listSlots(db, paramsId.parse(req.params).id),
  }));
  app.post("/groups/:id/slots", async (req, reply) => {
    reply.code(201);
    return {
      slot: createSlot(
        db,
        req.user!,
        paramsId.parse(req.params).id,
        createSlotInput.parse(req.body),
      ),
    };
  });
  app.patch("/slots/:id", async (req) =>
    updateSlot(db, req.user!, paramsId.parse(req.params).id, updateSlotInput.parse(req.body)),
  );

  // sessions
  app.post("/sessions/:id/assign", async (req) => ({
    session: assignSession(
      db,
      req.user!,
      paramsId.parse(req.params).id,
      assignInput.parse(req.body),
    ),
  }));
  app.post("/sessions/assign", async (req) =>
    assignSessions(db, req.user!, assignSessionsInput.parse(req.body)),
  );
  app.post("/sessions/remove", async (req) =>
    removeSessions(db, req.user!, removeSessionsInput.parse(req.body)),
  );
  app.post("/sessions/restore", async (req) =>
    restoreSessions(db, req.user!, restoreSessionsInput.parse(req.body).ids),
  );
  app.get("/planning", async (req) => {
    const range = dateRangeQuery.parse(req.query);
    return {
      sessions: planning(db, req.user!, range),
      ...(canAccess(req.user, "sessions") ? { removed: planning(db, req.user!, range, true) } : {}),
    };
  });

  app.get("/planning.pdf", documentLimit(app), async (req, reply) => {
    const { week } = z.object({ week: dateSchema }).parse(req.query);
    const file = await weekPdf(db, req.user!, week);
    return reply
      .type("application/pdf")
      .header("Cache-Control", "private, no-store")
      .header("Content-Disposition", contentDisposition(file.name))
      .send(file.body);
  });

  // seasons
  app.get("/seasons", async () => ({ seasons: listSeasons(db) }));
  app.post("/seasons", async (req, reply) => {
    reply.code(201);
    return { season: createSeason(db, req.user!, createSeasonInput.parse(req.body)) };
  });
  app.post("/seasons/:id/activate", async (req) => ({
    season: activateSeason(db, req.user!, paramsId.parse(req.params).id),
  }));

  app.post("/seasons/:id/reopen", async (req) => ({
    season: reopenSeason(
      db,
      req.user!,
      paramsId.parse(req.params).id,
      z
        .object({
          activeId: idSchema.nullable(),
          closedAt: z.string().nullable(),
          reason: z.string().trim().min(1).max(250),
        })
        .parse(req.body),
    ),
  }));
  app.post("/seasons/:id/close", async (req) =>
    closeSeason(db, req.user!, paramsId.parse(req.params).id),
  );

  // archives (written by the season closing)
  app.get("/archives", async () => ({ archives: await listArchives() }));
  app.get("/archives/:season/:file", async (req, reply) => {
    const { season, file } = z.object({ season: z.string(), file: z.string() }).parse(req.params);
    const body = await readFile(await resolveArchive(season, file));
    return reply
      .header("Content-Type", file.endsWith(".xlsx") ? XLSX_TYPE : CSV_TYPE)
      .header("Content-Disposition", contentDisposition(file))
      .send(body);
  });

  app.get("/overview", async (req) => overview(db, req.user!));
  app.get("/audit", async (req) => listAudit(db, auditQuery.parse(req.query)));
};
