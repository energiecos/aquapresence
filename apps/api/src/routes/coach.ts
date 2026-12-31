import {
  createSessionInput,
  createSwimmerInput,
  enrollmentWrite,
  idSchema,
  putAttendanceInput,
  updateSessionInput,
  updateSwimmerInput,
} from "@aquapresence/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { documentLimit, requireAuth } from "../plugins/auth.js";
import { runSessionAction, type CoachAction } from "../services/assignment.js";
import { getAttendance, replaceAttendance } from "../services/attendance.js";
import { liveNotices } from "../services/calendar.js";
import { registerCoachHours } from "../services/coachHours.js";
import { registerCommunications } from "../services/communications.js";
import { personalHistory, separateEnrollment, setEnrollment } from "../services/enrollments.js";
import { contentDisposition } from "../services/exports.js";
import { rollCallPdf } from "../services/printouts.js";
import { createSession, todaySessions, updateSession } from "../services/sessions.js";
import { registerSubstitutions } from "../services/substitutions.js";
import { createSwimmer, deleteSwimmer, updateSwimmer } from "../services/swimmers.js";
import { registerTimesheets } from "../services/timesheets.js";
import { registerTrainings } from "../services/trainings.js";
import { registerTrials } from "../services/trials.js";

const paramsId = z.object({ id: idSchema });

export const coachRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  app.addHook("preHandler", requireAuth);
  registerCommunications(app);
  registerSubstitutions(app);
  registerCoachHours(app);
  registerTimesheets(app);
  registerTrainings(app);
  registerTrials(app);
  const id = (req: { params: unknown }) => paramsId.parse(req.params).id;

  app.get("/notices", async (req) => ({ notices: liveNotices(db, req.user!.role) }));

  // Direct writes. The front sends swimmers, sessions and roll calls through /sync/push instead: both
  // call the same services, and most ownership tests come in through here.
  // swimmers
  app.get("/swimmers/:id/history", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    return personalHistory(db, req.user!, id(req));
  });
  app.post("/swimmers/:id/separate", async (req) => {
    const { updatedAt } = z
      .object({ updatedAt: z.iso.datetime(), confirm: z.literal("SEPARER") })
      .parse(req.body);
    return separateEnrollment(db, req.user!, id(req), updatedAt);
  });
  app.post("/swimmers/:id/enrollments", async (req) =>
    setEnrollment(db, req.user!, id(req), enrollmentWrite.parse(req.body)),
  );
  app.post("/swimmers", async (req, reply) => {
    reply.code(201);
    return { swimmer: createSwimmer(db, req.user!, createSwimmerInput.parse(req.body)) };
  });
  app.delete("/swimmers/:id", async (req) => {
    const { updatedAt } = z
      .object({ updatedAt: z.iso.datetime().optional() })
      .parse(req.body ?? {});
    return deleteSwimmer(db, req.user!, id(req), updatedAt);
  });
  app.patch("/swimmers/:id", async (req) => ({
    swimmer: updateSwimmer(db, req.user!, id(req), updateSwimmerInput.parse(req.body)),
  }));

  // sessions
  app.get("/today", async (req) => todaySessions(db, req.user!));
  app.post("/sessions", async (req, reply) => {
    reply.code(201);
    return { session: createSession(db, req.user!, createSessionInput.parse(req.body)) };
  });
  app.patch("/sessions/:id", async (req) => ({
    session: updateSession(db, req.user!, id(req), updateSessionInput.parse(req.body), true),
  }));
  for (const action of [
    "claim",
    "takeover",
    "release",
    "cancel",
  ] as const satisfies CoachAction[]) {
    app.post(`/sessions/:id/${action}`, async (req) => ({
      session: runSessionAction(db, req.user!, action, id(req)),
    }));
  }

  // attendance
  app.get("/sessions/:id/attendance", async (req) => ({
    attendance: getAttendance(db, req.user!, id(req)),
  }));
  app.get("/sessions/:id/sheet.pdf", documentLimit(app), async (req, reply) => {
    const file = await rollCallPdf(db, req.user!, id(req));
    return reply
      .type("application/pdf")
      .header("Cache-Control", "private, no-store")
      .header("Content-Disposition", contentDisposition(file.name))
      .send(file.body);
  });
  app.put("/sessions/:id/attendance", async (req) => ({
    attendance: replaceAttendance(db, req.user!, id(req), putAttendanceInput.parse(req.body)),
  }));
};
