import { registerSeasonReports } from "../services/seasonReports.js";
import { registerWatch } from "../services/watch.js";
import { scopedGroups } from "../services/access.js";
import { exportsQuery, statsQuery, swimmerStatsQuery } from "@aquapresence/shared";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { requireAuth } from "../plugins/auth.js";
import { buildExport, contentDisposition } from "../services/exports.js";
import { provisionalCount, stats, swimmerStats } from "../services/stats.js";

export const reportRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  app.addHook("preHandler", requireAuth);
  registerSeasonReports(app);
  // Only one limiter runs per request: this hook must not cover a route with its own, stricter one.
  app.register(async (reads) => {
    reads.addHook(
      "preHandler",
      reads.rateLimit({ max: 100, timeWindow: 60000, keyGenerator: (req) => req.user!.id }),
    );
    registerWatch(reads);
    registerStats(reads);
  });

  app.get(
    "/exports",
    {
      preHandler: app.rateLimit({
        max: 10,
        timeWindow: "1 minute",
        keyGenerator: (req) => req.user!.id,
      }),
    },
    async (req, reply) => {
      const q = exportsQuery.parse(req.query);
      const file = await buildExport(db, {
        ...q,
        groupIds: scopedGroups(db, req.user!, q.groupIds),
      });
      return reply
        .header("Content-Type", file.type)
        .header("Content-Disposition", contentDisposition(file.name))
        .send(file.body);
    },
  );
};

function registerStats(app: FastifyInstance) {
  const { db } = app;
  app.get("/stats", async (req) => {
    const { groupId, coachId, swimmerId, granularity, ...range } = statsQuery.parse(req.query);
    const filter = {
      ...range,
      groupIds: scopedGroups(db, req.user!, groupId ? [groupId] : undefined),
      coachIds: coachId ? [coachId] : undefined,
    };
    return {
      granularity,
      ...(!swimmerId && { provisional: provisionalCount(db, filter) }),
      buckets: stats(db, filter, granularity, swimmerId),
    };
  });
  app.get("/stats/swimmers", async (req) => {
    const { groupId, coachId, ...range } = swimmerStatsQuery.parse(req.query);
    return {
      swimmers: swimmerStats(db, {
        ...range,
        coachIds: coachId ? [coachId] : undefined,
        groupIds: scopedGroups(db, req.user!, groupId ? [groupId] : undefined),
      }),
    };
  });
}
