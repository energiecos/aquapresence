import { join } from "node:path";
import { z } from "zod";
import { backupTargetId, type BackupSettings } from "@aquapresence/shared";
import { withBackupLock } from "./backupLock.js";
import { verifyRecovery } from "./recovery.js";
import { lstat, statfs } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { observations } from "./syncContacts.js";
import { users } from "../db/schema.js";
import { dataDir } from "./archive.js";
import { settings, assertDestination, backupDestinations } from "./backupPolicy.js";
import { securityPosture } from "./posture.js";
import { requireAdmin } from "../plugins/auth.js";

export function registerSupervision(app: FastifyInstance, version: string) {
  app.post("/api/admin/supervision/check", { preHandler: requireAdmin }, async (req) => {
    const { id } = z
      .object({ id: z.union([z.literal("local"), backupTargetId]) })
      .strict()
      .parse(req.body);
    return withBackupLock(app.db, async () => {
      const root = dataDir();
      const b = settings(root);
      const target = b.destinations.find((d) => d.id === id);
      const folder = target?.status?.folder;
      const dir = backupDestinations(root).paths.get(id);
      let bytes: number | null = null,
        ok = false;
      try {
        if (!dir || (id !== "local" && !b.policy.targets.includes(id))) throw Error();
        if (id === "local") {
          if (!(await lstat(dir)).isDirectory()) throw Error();
        } else await assertDestination(dir, root);
        const disk = await statfs(dir);
        bytes = disk.bavail * disk.bsize;
        if (folder && /^complet_(manuel_)?[0-9T_.Z-]+$/.test(folder)) {
          await verifyRecovery(join(dir, folder));
          ok = true;
        }
      } catch {
        /* Return no host path or raw storage error. */
      }
      return { id, checked: new Date().toISOString(), bytes, ok, folder };
    });
  });
  app.get("/api/admin/supervision", { preHandler: requireAdmin }, async (req) => {
    const root = dataDir();
    const disk = await statfs(root)
      .then((s) => ({ bytes: s.bavail * s.bsize, total: s.blocks * s.bsize }))
      .catch(() => null);
    const db = app.db;
    const members = db
      .select({ id: users.id, name: users.displayName, active: users.active })
      .from(users)
      .all();
    const seen = observations(db);
    const activity = members
      .filter((m) => m.active)
      .map((m) => ({ name: m.name, ...seen.get(m.id) }))
      .sort((a, b) => (b.contact ?? "").localeCompare(a.contact ?? ""));
    let backups: BackupSettings | null = null;
    try {
      backups = settings(root);
    } catch {
      /* Keep the diagnostic screen accessible if the schedule is unreadable. */
    }
    return {
      version,
      checked: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
      disk,
      backups,
      security: securityPosture(db, req, backups),
      activity,
    };
  });
}
