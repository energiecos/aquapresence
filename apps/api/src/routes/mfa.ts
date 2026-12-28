import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { checkedFactor } from "../services/loginThrottle.js";
import { z } from "zod";
import { adminMfa, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { COOKIE, requireAuth, setSessionCookie } from "../plugins/auth.js";
import { audit } from "../services/audit.js";
import {
  assertCurrentSession,
  privileged,
  createSession,
  revokeUserSessions,
  verifyPassword,
} from "../services/auth.js";
import {
  consumeOtp,
  sealMfa,
  enrollment,
  findMfa,
  hashCode,
  recoveryCodes,
  verifyStep,
} from "../services/mfa.js";

const input = z.object({
  password: z.string().min(1).max(200),
  otp: z.string().trim().min(1).max(64).optional(),
});

export const mfaRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  const pending = new Map<string, { key: Buffer; tokenHash: string; expires: number }>();
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", async (req, reply) => {
    if (!privileged(req.user!) && !findMfa(db, req.user!.id)) throw new AppError("FORBIDDEN");
    reply.header("Cache-Control", "no-store");
    if (req.user!.mustChangePassword) throw new AppError("PASSWORD_CHANGE_REQUIRED");
  });
  app.get("/", async (req) => ({
    enabled: !!findMfa(db, req.user!.id),
    ...(privileged(req.user!) &&
      process.env.REQUIRE_PRIVILEGED_MFA === "true" && { required: true }),
  }));

  const limit = app.rateLimit({
    max: 5,
    timeWindow: "1 minute",
    keyGenerator: (req) => req.user!.id,
  });
  for (const action of ["setup", "confirm", "disable"] as const) {
    app.post("/" + action, { preHandler: limit }, async (req, reply) => {
      const { password, otp } = input.parse(req.body);
      const me = req.user!;
      if (action === "disable" && privileged(me) && process.env.REQUIRE_PRIVILEGED_MFA === "true")
        throw new AppError("FORBIDDEN", "Double authentification obligatoire.");
      const token = req.cookies[COOKIE]!;
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const row = db.select().from(users).where(eq(users.id, me.id)).get();
      if (!row || !(await verifyPassword(row.passwordHash, password)))
        throw new AppError("INVALID_CREDENTIALS", "Mot de passe incorrect.");
      const change = () =>
        db.transaction((tx) => {
          assertCurrentSession(tx, token, me);
          const factor = findMfa(tx, me.id);
          if (action !== "disable" && factor)
            throw new AppError("CONFLICT", "La double authentification est déjà activée.");
          const now = Date.now();
          for (const [id, p] of pending) if (p.expires <= now) pending.delete(id);
          if (action === "setup") {
            const { key, secret, uri } = enrollment(me.username);
            pending.set(me.id, { key, tokenHash, expires: now + 600_000 });
            return { body: { secret, uri } };
          }
          if (!otp) throw new AppError("VALIDATION_ERROR", "Code obligatoire.");
          let body: { codes: string[] } | { enabled: false };
          if (action === "confirm") {
            const p = pending.get(me.id);
            if (!p || p.tokenHash !== tokenHash)
              throw new AppError("CONFLICT", "Configuration expirée. Recommence l’activation.");
            const lastStep = verifyStep(p.key, otp);
            const codes = recoveryCodes();
            tx.insert(adminMfa)
              .values({
                userId: me.id,
                secret: sealMfa(me.id, p.key),
                lastStep,
                recoveryHashes: codes.map(hashCode),
              })
              .run();
            body = { codes };
          } else {
            if (!factor) throw new AppError("CONFLICT", "La double authentification est inactive.");
            consumeOtp(tx, factor, otp);
            tx.delete(adminMfa).where(eq(adminMfa.userId, me.id)).run();
            body = { enabled: false };
          }
          pending.delete(me.id);
          audit(tx, me.id, action === "confirm" ? "mfa.enable" : "mfa.disable", "user", me.id);
          revokeUserSessions(tx, me.id);
          return { token: createSession(tx, me.id, req.headers["user-agent"]), body };
        });
      const result =
        action === "disable" ? checkedFactor(db, req, reply, me.id, me.username, change) : change();
      if (result.token) setSessionCookie(reply, result.token);
      return result.body;
    });
  }
};
