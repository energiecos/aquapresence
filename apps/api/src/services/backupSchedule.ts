import { backupPolicy } from "@aquapresence/shared";
import type { FastifyInstance } from "fastify";
import type { Db } from "../db/index.js";
import { COOKIE } from "../plugins/auth.js";
import { audit } from "./audit.js";
import { assertFreshAdmin } from "./auth.js";
import { runManual } from "./backup.js";
import { withBackupLock } from "./backupLock.js";
import { savePolicy, settings } from "./backupPolicy.js";

// Mounted only inside the administrator router.
export function registerBackupSchedule(app: FastifyInstance, db: Db) {
  app.get("/backup-schedule", async () => settings());
  app.patch("/backup-schedule", async (req) => {
    const policy = backupPolicy.parse(req.body);
    return withBackupLock(db, async () => {
      // An unattended session must not switch off the copies.
      assertFreshAdmin(db, req.cookies[COOKIE]!, req.user!);
      savePolicy(policy);
      audit(db, req.user!.id, "backup.schedule", "backup", "schedule", policy);
      return settings();
    });
  });
  app.post(
    "/backup-schedule/run",
    {
      // After the role check: a refused caller must not use up the administrators' tries.
      preHandler: app.rateLimit({
        max: 4,
        timeWindow: "10 minutes",
        keyGenerator: (req) => req.user!.id,
      }),
    },
    async (req) => {
      audit(db, req.user!.id, "backup.run", "backup", "manual");
      await runManual(db);
      return settings();
    },
  );
}
