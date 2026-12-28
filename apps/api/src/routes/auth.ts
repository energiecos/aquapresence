import { changePasswordInput, loginInput, passwordSchema } from "@aquapresence/shared";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  authSessions,
  auditLog,
  calendarFeeds,
  deviceLocks,
  devicePush,
  users,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import { clearSessionCookie, COOKIE, requireAuth, setSessionCookie } from "../plugins/auth.js";
import { audit } from "../services/audit.js";
import {
  assertCurrentSession,
  ownProfile,
  weakPassword,
  canonicalName,
  createSession,
  hashPassword,
  isPublicPassword,
  recordActivity,
  revokeSession,
  revokeUserSessions,
  toUser,
  verifyPassword,
} from "../services/auth.js";
import {
  accountsToErase,
  confirmErased,
  deviceHash,
  eraseRequests,
  recentSignIns,
  rememberDevice,
  requestErase,
} from "../services/knownDevices.js";
import { consumeOtp, findMfa } from "../services/mfa.js";
import { beginAttempt, checkedFactor, securityEvent } from "../services/loginThrottle.js";
import { backupInProgress } from "../services/backupLock.js";
import { mfaRoutes } from "./mfa.js";

const revokeInput = z.object({
  lost: z.boolean().optional(),
  alerts: z.string().max(2048).nullish(), // this device's own registrations, to keep
  lock: z.string().max(2048).nullish(),
});

// Unknown usernames still require an Argon2 verification.
const dummyHash = hashPassword("dummy-password");

export const authRoutes: FastifyPluginAsync = async (app) => {
  await app.register(mfaRoutes, { prefix: "/mfa" });
  const { db } = app;
  const limit = { max: 5, timeWindow: "1 minute" };
  let hashing = 0;
  app.post("/login", async (req, reply) => {
    const { username, password, otp } = loginInput.parse(req.body);
    const canonical = canonicalName(username);
    const attempt = beginAttempt(db, req, reply, canonical);
    // Before taking a slot: a few networks aiming at one account must not keep everyone else out.
    if (attempt.wait) await delay(attempt.wait);
    for (let tries = 0; hashing >= 2; tries++) {
      if (tries === 20) {
        reply.header("Retry-After", 2);
        securityEvent(req, "auth.rate_limited", canonical);
        throw new AppError("RATE_LIMITED", "Serveur occupé. Réessaie dans quelques secondes.");
      }
      await delay(100);
    }
    const matches = db
      .select({ username: users.username })
      .from(users)
      .all()
      .filter((u) => canonicalName(u.username) === canonical);
    const login = matches.length === 1 ? matches[0]!.username : username;
    const row = db.select().from(users).where(eq(users.username, login)).get();
    let ok = false;
    hashing++;
    try {
      ok = await verifyPassword(row?.passwordHash ?? (await dummyHash), password);
    } finally {
      hashing--;
    }
    if (
      !ok ||
      !row?.active ||
      (process.env.NODE_ENV === "production" && isPublicPassword(password))
    )
      return attempt.deny();
    if (row.mustChangePassword) {
      const changed = db
        .select({ at: auditLog.createdAt })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.entityId, row.id),
            inArray(auditLog.action, [
              "user.create",
              "user.reset-password",
              "user.recover-admin",
              "user.recover-factor",
            ]),
          ),
        )
        .orderBy(desc(auditLog.createdAt))
        .limit(1)
        .get();
      const issued = Date.parse(changed?.at ?? row.updatedAt);
      if (!Number.isFinite(issued) || Date.now() - issued >= 48 * 3600_000) return attempt.deny();
    }
    const issue = () =>
      db.transaction((tx) => {
        // A reset or deactivation may have completed while Argon2 was running.
        const current = tx.select().from(users).where(eq(users.id, row.id)).get();
        if (
          !current?.active ||
          current.passwordHash !== row.passwordHash ||
          current.role !== row.role
        ) {
          throw new AppError("INVALID_CREDENTIALS");
        }
        const mfa = findMfa(tx, current.id);
        if (mfa) {
          if (!otp) return null;
          consumeOtp(tx, mfa, otp);
        }
        // Older hashes do not contain the password length. Upgrade at the next successful sign-in.
        if (!current.mustChangePassword && !passwordSchema.safeParse(password).success) {
          current.mustChangePassword = true;
          current.updatedAt = new Date().toISOString();
          tx.update(users)
            .set({ mustChangePassword: true, updatedAt: current.updatedAt })
            .where(eq(users.id, current.id))
            .run();
          revokeUserSessions(tx, current.id);
          audit(tx, current.id, "user.update", "user", current.id, { mustChangePassword: true });
        }
        const previous = req.cookies[COOKIE];
        if (previous) revokeSession(tx, previous);
        return {
          user: ownProfile(tx, toUser(current, tx)),
          token: createSession(tx, row.id, req.headers["user-agent"]),
        };
      });
    const result =
      otp && findMfa(db, row.id)
        ? checkedFactor(db, req, reply, row.id, canonical, issue)
        : issue();
    attempt.refund();
    if (!result) return { mfaRequired: true };
    securityEvent(req, "auth.login", canonical);
    setSessionCookie(reply, result.token);
    rememberDevice(db, req, reply, row.id, true);
    return { user: result.user };
  });

  // Idempotent: also works with an expired or unknown cookie.
  app.post("/logout", async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (token) revokeSession(db, token);
    if (req.user) securityEvent(req, "auth.logout", req.user.username);
    clearSessionCookie(reply);
    return reply.status(204).send();
  });

  app.get("/me", { preHandler: requireAuth }, async (req, reply) => {
    rememberDevice(db, req, reply, req.user!.id);
    return { user: req.user, remainingMs: req.remainingMs };
  });

  // Public on purpose: a lost browser has no session left. Its own cookie is the only key accepted.
  app.get("/device", async (req) => ({ erase: accountsToErase(db, req) }));
  app.post("/device/erased", async (req, reply) => {
    const { ids } = z.object({ ids: z.array(z.uuid()).max(50) }).parse(req.body);
    confirmErased(db, req, ids);
    return reply.status(204).send();
  });

  app.get("/sign-ins", { preHandler: requireAuth }, async (req) => ({
    now: new Date().toISOString(),
    signIns: recentSignIns(db, req, req.user!.id),
  }));

  app.get("/sessions", { preHandler: requireAuth }, async (req) => {
    const current = createHash("sha256").update(req.cookies[COOKIE]!).digest("hex");
    return {
      erasures: eraseRequests(db, req.user!.id),
      sessions: db
        .select()
        .from(authSessions)
        .where(eq(authSessions.userId, req.user!.id))
        .all()
        .filter((s) => Date.parse(s.expiresAt) > Date.now())
        .map((s) => ({
          createdAt: s.createdAt,
          lastSeenAt: s.lastSeenAt,
          device: s.device,
          current: s.tokenHash === current,
        })),
    };
  });
  app.post("/sessions/revoke", { preHandler: requireAuth }, async (req) => {
    const current = createHash("sha256").update(req.cookies[COOKIE]!).digest("hex");
    const id = req.user!.id;
    // `lost`: also forget the other devices' alerts and locks, and the calendar link they may hold,
    // and ask those devices to erase their local data.
    const { lost, alerts, lock } = revokeInput.parse(req.body ?? {});
    return db.transaction((tx) => {
      const count = tx
        .delete(authSessions)
        .where(and(eq(authSessions.userId, id), ne(authSessions.tokenHash, current)))
        .run().changes;
      if (!lost) {
        audit(tx, id, "auth.sessions_revoked", "user", id, { count });
        return { count };
      }
      const removed = {
        alerts: tx
          .delete(devicePush)
          .where(and(eq(devicePush.userId, id), ne(devicePush.id, alerts ?? "")))
          .run().changes,
        locks: tx
          .delete(deviceLocks)
          .where(and(eq(deviceLocks.userId, id), ne(deviceLocks.id, lock ?? "")))
          .run().changes,
        calendar: tx.delete(calendarFeeds).where(eq(calendarFeeds.userId, id)).run().changes,
        erase: requestErase(tx, id, deviceHash(req)),
      };
      audit(tx, id, "auth.device_lost", "user", id, { count, ...removed });
      return { count, ...removed };
    });
  });
  app.post("/activity", { preHandler: requireAuth }, async (req, reply) => {
    const token = req.cookies[COOKIE]!;
    // A copy refuses any write made meanwhile. The next signal, seconds later, counts instead.
    if (!backupInProgress(db)) recordActivity(db, token);
    setSessionCookie(reply, token);
    return reply.status(204).send();
  });

  app.post(
    "/change-password",
    {
      preHandler: [requireAuth, app.rateLimit({ ...limit, keyGenerator: (req) => req.user!.id })],
    },
    async (req, reply) => {
      const { currentPassword, newPassword } = changePasswordInput.parse(req.body);
      const me = req.user!;
      const row = db.select().from(users).where(eq(users.id, me.id)).get()!;
      if (!(await verifyPassword(row.passwordHash, currentPassword))) {
        throw new AppError("INVALID_CREDENTIALS", "Le mot de passe actuel est incorrect.");
      }
      if (
        newPassword === currentPassword ||
        isPublicPassword(newPassword) ||
        weakPassword(me.username, newPassword)
      ) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Choisis un mot de passe personnel différent du précédent et des exemples, sans ton identifiant.",
        );
      }
      const passwordHash = await hashPassword(newPassword);
      const result = db.transaction((tx) => {
        assertCurrentSession(tx, req.cookies[COOKIE]!, me);
        const updated = tx
          .update(users)
          .set({ passwordHash, mustChangePassword: false, updatedAt: new Date().toISOString() })
          .where(eq(users.id, me.id))
          .returning()
          .get();
        revokeUserSessions(tx, me.id);
        audit(tx, me.id, "user.change-password", "user", me.id);
        return {
          user: ownProfile(tx, toUser(updated, tx)),
          token: createSession(tx, me.id, req.headers["user-agent"]),
        };
      });
      setSessionCookie(reply, result.token);
      return { user: result.user };
    },
  );
};
