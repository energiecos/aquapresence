// Offline sync: thin layer over services/sync.ts. Any active account; write rights are checked per mutation.
import { bootstrapQuery, pushInput } from "@aquapresence/shared";
import type { FastifyPluginAsync } from "fastify";
import { requireAuth } from "../plugins/auth.js";
import { bootstrap, push } from "../services/sync.js";
import { observe } from "../services/syncContacts.js";

export const syncRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  app.addHook("preHandler", requireAuth);
  app.addHook(
    "preHandler",
    app.rateLimit({ max: 240, timeWindow: 60000, keyGenerator: (req) => req.user!.id }),
  );
  app.addHook("onResponse", async (req, reply) => {
    if (req.user && reply.statusCode >= 400 && reply.statusCode !== 429)
      observe(db, req.user.id, "error");
  });
  app.get("/bootstrap", async (req) => {
    const result = bootstrap(db, req.user!, bootstrapQuery.parse(req.query).since);
    observe(db, req.user!.id, "pull");
    return result;
  });
  app.post("/push", async (req) => {
    const result = push(db, req.user!, pushInput.parse(req.body).mutations);
    observe(db, req.user!.id, "push", result.rejected.length);
    return result;
  });
};
