import { registerDevices } from "./routes/devices.js";
import { registerSignals } from "./services/deviceSignals.js";
import { registerCoachIntake } from "./services/intake.js";
import { registerPersonalCalendar } from "./services/personalCalendar.js";
import { registerSearch } from "./services/search.js";
import { proxyIssue, trustedProxy } from "./services/posture.js";
import { registerSupervision } from "./services/supervision.js";
import { readFileSync } from "node:fs";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import type { Db } from "./db/index.js";
import { AppError, registerErrorHandlers } from "./errors.js";
import { registerAuth, requireAdmin } from "./plugins/auth.js";
import { adminRoutes } from "./routes/admin.js";
import { authRoutes } from "./routes/auth.js";
import { coachRoutes } from "./routes/coach.js";
import { clubRoutes } from "./routes/club.js";
import { reportRoutes } from "./routes/reports.js";
import { syncRoutes } from "./routes/sync.js";
import { registerWeb } from "./web.js";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

/** `webDir`: built front to serve (production); absent in dev, where Vite serves it. */
export function buildApp(db: Db, webDir?: string) {
  const trustProxy = trustedProxy();
  const app = Fastify({
    logger:
      process.env.NODE_ENV === "test"
        ? false
        : {
            serializers: {
              req(req) {
                return { method: req.method, route: req.routeOptions?.url };
              },
            },
          },
    requestTimeout: 120_000,
    trustProxy,
  });
  registerErrorHandlers(app);
  if (process.env.NODE_ENV === "production") {
    let warned = false;
    app.addHook("onRequest", async (req) => {
      if (warned || !req.headers["x-forwarded-for"]) return;
      const peer = req.socket.remoteAddress ?? "";
      const issue = proxyIssue(trustProxy, peer);
      if (!issue) return;
      warned = true;
      req.log.warn({ peer }, issue);
    });
  }
  app.addHook("onSend", async (req, reply, payload) => {
    if (process.env.NODE_ENV === "production")
      reply.header("Strict-Transport-Security", "max-age=15552000");
    reply
      .header("Cross-Origin-Resource-Policy", "same-origin")
      .header("Cross-Origin-Opener-Policy", "same-origin")
      .header("X-Content-Type-Options", "nosniff")
      .header("X-Frame-Options", "DENY")
      .header("Referrer-Policy", "no-referrer")
      .header("Permissions-Policy", "geolocation=(), camera=(), microphone=()")
      .header(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; frame-src blob:; " +
          "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      );
    if (req.routeOptions.url?.startsWith("/api/") || req.url.startsWith("/api/")) {
      reply.header("Cache-Control", "no-store");
    }
    return payload;
  });
  // `register` calls are queued in order: cookie and rate-limit are ready before the routes below.
  app.register(cookie);
  app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => new AppError("RATE_LIMITED"),
  });
  registerAuth(app, db);
  app.get("/api/health", async () => ({ status: "ok" }));
  app.get("/api/admin/versions", { preHandler: requireAdmin }, async () => ({
    changes: readFileSync(new URL("../../../docs/CHANGELOG.md", import.meta.url), "utf8"),
  }));
  app.register(async (nested) => {
    registerSearch(nested);
  });
  registerSupervision(app, version);
  app.register(authRoutes, { prefix: "/api/auth" });
  app.register(adminRoutes, { prefix: "/api/admin" });
  app.register(coachRoutes, { prefix: "/api" });
  app.register(clubRoutes);
  app.register(
    async (nested) => {
      registerPersonalCalendar(nested);
      registerSignals(nested);
      registerCoachIntake(nested);
      registerDevices(nested);
    },
    { prefix: "/api" },
  );
  app.register(reportRoutes, { prefix: "/api" });
  app.register(syncRoutes, { prefix: "/api/sync" });
  if (webDir) registerWeb(app, webDir);
  return app;
}
