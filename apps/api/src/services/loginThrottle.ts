import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Db } from "../db/index.js";
import { AppError } from "../errors.js";
import { audit } from "./audit.js";

const minute = 60_000;
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
// URL canonicalization also handles embedded IPv4 and zero-compressed addresses.
function network(ip: string) {
  if (isIP(ip) !== 6) return ip;
  const address = new URL("http://[" + ip + "]/").hostname.slice(1, -1);
  const [first, rest] = address.split("::");
  const left = first ? first.split(":") : [];
  const right = rest ? rest.split(":") : [];
  const parts = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  if (parts.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    const [a, b] = parts.slice(6).map((v) => parseInt(v, 16));
    return [a >> 8, a & 255, b >> 8, b & 255].join(".");
  }
  return parts.slice(0, 4).join(":");
}

export function securityEvent(req: FastifyRequest, event: string, name: string) {
  const data = {
    event,
    ip: req.ip,
    account: digest(name).slice(0, 20),
    agent: digest(req.headers["user-agent"] ?? "").slice(0, 16),
  };
  if (event === "auth.login" || event === "auth.logout") req.log.info(data);
  else req.log.warn(data);
}
type Entry = { count: number; until: number };
function current(db: Db, key: string, now: number) {
  return db.$client
    .prepare("SELECT count,until FROM login_throttle WHERE key=? AND until>?")
    .get(key, now) as Entry | undefined;
}
function save(db: Db, key: string, count: number, until: number) {
  db.$client
    .prepare("INSERT OR REPLACE INTO login_throttle (key,count,until) VALUES (?,?,?)")
    .run(key, count, until);
}
function reject(req: FastifyRequest, reply: FastifyReply, name: string, ms: number): never {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  reply.header("Retry-After", seconds);
  securityEvent(req, "auth.rate_limited", name);
  throw new AppError("RATE_LIMITED", "Trop de tentatives. Réessaie dans " + seconds + " s.");
}

// Password failures from one network must not lock out another network.
// Reserve synchronous SQLite slots before starting Argon2. Successful challenges refund them.
export function beginAttempt(db: Db, req: FastifyRequest, reply: FastifyReply, name: string) {
  const now = Date.now();
  const net = digest(network(req.ip));
  const pair = "pair:" + digest(net + name);
  const source = "ip:" + net;
  const account = "acct:" + digest(name);
  const aggregate = current(db, account, now);
  for (const [k, limit] of [
    [pair, 5],
    [source, 30],
  ] as const) {
    const existing = current(db, k, now);
    if (existing && existing.count >= limit) reject(req, reply, name, existing.until - now);
  }
  const wait =
    aggregate && aggregate.count >= 5
      ? Math.min(2000, 100 * 2 ** Math.min(5, Math.floor((aggregate.count - 5) / 5)))
      : 0;
  db.$client.prepare("DELETE FROM login_throttle WHERE until<=?").run(now);
  const reservations = [pair, source, account].map((key) => {
    const prior = current(db, key, now);
    const until = prior?.until ?? now + (key === account ? 15 : 1) * minute;
    save(db, key, (prior?.count ?? 0) + 1, until);
    return { key, until };
  });
  if (aggregate?.count === 29) securityEvent(req, "auth.login_alert", name);
  return {
    wait,
    refund() {
      for (const { key, until } of reservations) {
        db.$client
          .prepare("UPDATE login_throttle SET count=count-1 WHERE key=? AND until=?")
          .run(key, until);
        db.$client.prepare("DELETE FROM login_throttle WHERE key=? AND count<=0").run(key);
      }
    },
    deny() {
      securityEvent(req, "auth.login_failed", name);
      if (wait) reject(req, reply, name, wait);
      throw new AppError("INVALID_CREDENTIALS");
    },
  };
}

// Called synchronously around the OTP transaction. The failure survives its rollback.
export function checkedFactor<T>(
  db: Db,
  req: FastifyRequest,
  reply: FastifyReply,
  id: string,
  name: string,
  fn: () => T,
): T {
  const key = "factor:" + id;
  const strike = "strike:" + id;
  const now = Date.now();
  const state = current(db, key, now);
  if (state && state.count >= 5) reject(req, reply, name, state.until - now);
  try {
    const result = fn();
    db.$client.prepare("DELETE FROM login_throttle WHERE key IN (?,?)").run(key, strike);
    return result;
  } catch (error) {
    if (error instanceof AppError && error.code === "INVALID_CREDENTIALS") {
      const count = (state?.count ?? 0) + 1;
      const locks = current(db, strike, now)?.count ?? 0;
      const duration = 15 * minute * 2 ** Math.min(locks, 4);
      save(db, key, count, now + (count >= 5 ? duration : 15 * minute));
      if (count >= 5) save(db, strike, locks + 1, now + 24 * 60 * minute);
      audit(db, id, "auth.mfa_failed", "user", id, {
        count,
        lockMinutes: count >= 5 ? duration / minute : 0,
      });
      securityEvent(req, "auth.mfa_failed", name);
    }
    throw error;
  }
}
