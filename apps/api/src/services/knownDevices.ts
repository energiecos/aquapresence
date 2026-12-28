// Browsers that signed in to an account, so a lost one can be told to erase its local data. The
// session cookie is gone 30 minutes after the last use: this one only identifies the browser and
// never grants access. Only its hash is stored.
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Db, DbLike } from "../db/index.js";
import { knownDevices } from "../db/schema.js";
import { audit } from "./audit.js";
import { deviceName } from "./auth.js";

const DAY_MS = 86_400_000;
const DEVICE_COOKIE = process.env.NODE_ENV === "production" ? "__Host-aq_device" : "aq_device";

/** Hash of the browser's identifier, or null when it has none. */
export function deviceHash(req: FastifyRequest) {
  const token = req.cookies[DEVICE_COOKIE];
  return token && /^[\w-]{43}$/.test(token)
    ? createHash("sha256").update(token).digest("hex")
    : null;
}

/** `login`: the owner proved their identity here, so a previous erase request is over. */
export function rememberDevice(
  db: Db,
  req: FastifyRequest,
  reply: FastifyReply,
  userId: string,
  login = false,
) {
  let tokenHash = deviceHash(req);
  if (!tokenHash || login) {
    const token = tokenHash ? req.cookies[DEVICE_COOKIE]! : randomBytes(32).toString("base64url");
    tokenHash = createHash("sha256").update(token).digest("hex");
    reply.setCookie(DEVICE_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 400 * 86_400,
    });
  }
  const now = new Date();
  const seen = { lastSeen: now.toISOString(), device: deviceName(req.headers["user-agent"]) };
  if (login) reportNewDevice(db, userId, tokenHash, seen.device);
  db.insert(knownDevices)
    .values({ tokenHash, userId, ...seen, created: login ? seen.lastSeen : null })
    .onConflictDoUpdate({
      target: [knownDevices.userId, knownDevices.tokenHash],
      set: login
        ? {
            ...seen,
            // A device reported lost that comes back is announced again.
            created: sql`CASE WHEN ${knownDevices.eraseAt} IS NULL THEN ${knownDevices.created} ELSE ${seen.lastSeen} END`,
            eraseAt: null,
            erasedAt: null,
          }
        : seen,
      // `me` is polled: one write an hour is enough.
      setWhere: login
        ? undefined
        : lt(knownDevices.lastSeen, new Date(now.getTime() - 3_600_000).toISOString()),
    })
    .run();
}

/** Journal entry when the account already had another browser and this one is unknown or lost. */
function reportNewDevice(db: Db, userId: string, tokenHash: string, device: string | null) {
  const known = db.select().from(knownDevices).where(eq(knownDevices.userId, userId)).all();
  if (!known.length || known.some((d) => d.tokenHash === tokenHash && !d.eraseAt)) return;
  audit(db, userId, "auth.new_device", "user", userId, { device });
}

/** First sign-ins of the account's other browsers in the last 30 days. */
export const recentSignIns = (db: DbLike, req: FastifyRequest, userId: string) =>
  db
    .select({ device: knownDevices.device, at: knownDevices.created })
    .from(knownDevices)
    .where(
      and(
        eq(knownDevices.userId, userId),
        ne(knownDevices.tokenHash, deviceHash(req) ?? ""),
        gt(knownDevices.created, new Date(Date.now() - 30 * DAY_MS).toISOString()),
      ),
    )
    .orderBy(desc(knownDevices.created))
    .limit(10)
    .all();

/** Asks every browser of the account, except `keep`, to erase it. Returns how many are concerned. */
export function requestErase(db: DbLike, userId: string, keep: string | null = null) {
  return db
    .update(knownDevices)
    .set({ eraseAt: new Date().toISOString() })
    .where(
      and(
        eq(knownDevices.userId, userId),
        ne(knownDevices.tokenHash, keep ?? ""),
        isNull(knownDevices.eraseAt),
      ),
    )
    .run().changes;
}

const pending = (tokenHash: string) =>
  and(
    eq(knownDevices.tokenHash, tokenHash),
    isNotNull(knownDevices.eraseAt),
    isNull(knownDevices.erasedAt),
  );

/** Accounts this browser must erase. */
export function accountsToErase(db: DbLike, req: FastifyRequest) {
  const hash = deviceHash(req);
  if (!hash) return [];
  return db
    .select({ id: knownDevices.userId })
    .from(knownDevices)
    .where(pending(hash))
    .all()
    .map((r) => r.id);
}

export function confirmErased(db: Db, req: FastifyRequest, ids: string[]) {
  const hash = deviceHash(req);
  if (!hash) return;
  db.transaction((tx) => {
    for (const id of ids) {
      const done = tx
        .update(knownDevices)
        .set({ erasedAt: new Date().toISOString() })
        .where(and(pending(hash), eq(knownDevices.userId, id)))
        .run().changes;
      if (done) audit(tx, id, "auth.device_erased", "user", id);
    }
  });
}

export const eraseRequests = (db: DbLike, userId: string) =>
  db
    .select({
      device: knownDevices.device,
      requestedAt: knownDevices.eraseAt,
      erasedAt: knownDevices.erasedAt,
    })
    .from(knownDevices)
    .where(and(eq(knownDevices.userId, userId), isNotNull(knownDevices.eraseAt)))
    .all();

/** Unsent drafts expire after 7 days on the device itself: 90 days leave a wide margin. */
export function purgeKnownDevices(db: DbLike, now = Date.now()) {
  const before = (days: number) => new Date(now - days * DAY_MS).toISOString();
  db.delete(knownDevices)
    .where(
      or(
        lt(knownDevices.erasedAt, before(30)),
        and(isNull(knownDevices.eraseAt), lt(knownDevices.lastSeen, before(90))),
        lt(knownDevices.eraseAt, before(400)),
      ),
    )
    .run();
}
