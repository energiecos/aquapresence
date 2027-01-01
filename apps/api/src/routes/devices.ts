import { createHash, ECDH } from "node:crypto";
import { uuidv7 } from "@aquapresence/shared";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { deviceLocks, devicePush } from "../db/schema.js";
import { AppError } from "../errors.js";
import { COOKIE, requireAuth } from "../plugins/auth.js";
import { deviceName, findSession } from "../services/auth.js";
import { audit } from "../services/audit.js";
import { deviceOrigin, preferences, pushConfig, subscription } from "../services/push.js";

const sessionKey = (req: FastifyRequest) =>
  createHash("sha256").update(req.cookies[COOKIE]!).digest("hex");
const limit = () => {
  throw new AppError("CONFLICT", "Retire un appareil avant d’en inscrire un autre.");
};
const invalid = (): never => {
  throw new AppError("VALIDATION_ERROR", "Appareil ou vérification non pris en charge.");
};
export function registerDevices(app: FastifyInstance) {
  const db = app.db;
  const origin = deviceOrigin(),
    push = pushConfig();
  const challenges = new Map<string, { value: string; expires: number }>();
  function sameOrigin(req: FastifyRequest) {
    if (!origin || req.headers.origin !== origin.origin) throw new AppError("FORBIDDEN");
    return origin;
  }
  // By account: a whole club can share one address.
  const limited = (max: number) => [
    requireAuth,
    app.rateLimit({ max, timeWindow: 60000, keyGenerator: (req) => req.user!.id }),
  ];
  const write = { preHandler: limited(30), bodyLimit: 32000 };
  app.get("/devices", { preHandler: limited(60) }, async (req) => {
    const owner = req.user!.id;
    return {
      origin: origin?.origin ?? null,
      key: push?.publicKey ?? null,
      locks: db
        .select({ id: deviceLocks.id, created: deviceLocks.created, device: deviceLocks.device })
        .from(deviceLocks)
        .where(eq(deviceLocks.userId, owner))
        .all(),
      alerts: db
        .select({
          id: devicePush.id,
          created: devicePush.created,
          failures: devicePush.failures,
          device: devicePush.device,
        })
        .from(devicePush)
        .where(eq(devicePush.userId, owner))
        .all(),
    };
  });
  app.post("/devices/remove", write, async (req) => {
    const { id, kind } = z
      .object({ id: z.string().min(1).max(2048), kind: z.enum(["alerts", "locks"]) })
      .parse(req.body);
    const table = kind === "alerts" ? devicePush : deviceLocks;
    // AUTH2-6: enrolments and removals leave a trace, without the push address.
    if (
      db
        .delete(table)
        .where(and(eq(table.userId, req.user!.id), eq(table.id, id)))
        .run().changes
    )
      audit(db, req.user!.id, "device." + kind + ".remove", "user", req.user!.id, { id });
    return { ok: true };
  });
  app.post("/devices/alerts", write, async (req) => {
    const { prefs, sub, existing } = z
      .object({ prefs: preferences, sub: subscription, existing: z.string().optional() })
      .parse(req.body);
    sameOrigin(req);
    if (
      !push ||
      (req.user!.role !== "admin" && prefs.active.some((k) => k === "backup" || k === "vacancy"))
    )
      throw new AppError("FORBIDDEN");
    try {
      ECDH.convertKey(Buffer.from(sub.keys.p256dh, "base64url"), "prime256v1");
    } catch {
      return invalid();
    }
    const userId = req.user!.id;
    const prev = db.select().from(devicePush).where(eq(devicePush.endpoint, sub.endpoint)).get();
    if (existing && prev?.id !== existing) throw new AppError("CONFLICT");
    if (prev && prev.userId !== userId)
      throw new AppError("CONFLICT", "Abonnement déjà associé à un autre compte.");
    const data = {
      prefs: JSON.stringify(prefs),
      subscription: JSON.stringify(sub),
      failures: 0,
      retry: 0,
    };
    if (prev) {
      db.update(devicePush).set(data).where(eq(devicePush.id, prev.id)).run();
      return { id: prev.id };
    }
    if (
      db.select({ id: devicePush.id }).from(devicePush).where(eq(devicePush.userId, userId)).all()
        .length >= 8
    )
      limit();
    const id = uuidv7();
    db.insert(devicePush)
      .values({
        ...data,
        id,
        userId,
        endpoint: sub.endpoint,
        stamp: "",
        created: new Date().toISOString(),
        device: deviceName(req.headers["user-agent"]),
      })
      .run();
    audit(db, userId, "device.alerts.add", "user", userId, { id });
    return { id };
  });
  app.post("/devices/challenge", write, async (req) => {
    const site = sameOrigin(req);
    const options = await generateRegistrationOptions({
      rpName: "AquaPresence",
      rpID: site.hostname,
      userName: req.user!.displayName, // WEB2-6: the login stays off the device passkey list
      userID: new TextEncoder().encode(req.user!.id),
      attestationType: "none",
      supportedAlgorithmIDs: [-7],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "discouraged",
        userVerification: "required",
      },
      timeout: 45000,
    });
    for (const [key, c] of challenges) if (c.expires <= Date.now()) challenges.delete(key);
    challenges.set(sessionKey(req), { value: options.challenge, expires: Date.now() + 120000 });
    return options;
  });
  app.post("/devices/locks", write, async (req) => {
    const site = sameOrigin(req);
    const key = sessionKey(req),
      challenge = challenges.get(key);
    challenges.delete(key);
    if (!challenge || challenge.expires <= Date.now()) return invalid();
    const result = await verifyRegistrationResponse({
      response: req.body as RegistrationResponseJSON,
      expectedOrigin: site.origin,
      expectedRPID: site.hostname,
      expectedChallenge: challenge.value,
      requireUserVerification: true,
      supportedAlgorithmIDs: [-7],
    }).catch(invalid);
    if (
      !result.verified ||
      result.registrationInfo.credentialDeviceType !== "singleDevice" ||
      result.registrationInfo.credentialBackedUp
    )
      return invalid();
    const userId = req.user!.id;
    if (findSession(db, req.cookies[COOKIE]!)?.user.id !== userId)
      throw new AppError("UNAUTHENTICATED");
    if (
      db
        .select({ id: deviceLocks.id })
        .from(deviceLocks)
        .where(eq(deviceLocks.userId, userId))
        .all().length >= 8
    )
      limit();
    const id = result.registrationInfo.credential.id;
    if (
      !db
        .insert(deviceLocks)
        .values({
          id,
          userId,
          created: new Date().toISOString(),
          device: deviceName(req.headers["user-agent"]),
        })
        .onConflictDoNothing()
        .run().changes
    )
      return invalid();
    audit(db, userId, "device.locks.add", "user", userId, { id });
    return { id };
  });
}
