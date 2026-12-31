import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toParisTime } from "@aquapresence/shared";
import { and, eq, lte } from "drizzle-orm";
import { generateVAPIDKeys, sendNotification, type PushSubscription } from "web-push";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { devicePush, users } from "../db/schema.js";
import { dataDir } from "./archive.js";
import { requiresMfa, toUser } from "./auth.js";
import { signals } from "./deviceSignals.js";

export function deviceOrigin() {
  try {
    const u = new URL(process.env.APP_ORIGIN ?? "");
    if (u.origin !== process.env.APP_ORIGIN) return;
    if (
      u.protocol === "https:" ||
      (process.env.NODE_ENV !== "production" &&
        u.hostname === "localhost" &&
        u.protocol === "http:")
    )
      return u;
  } catch {
    /* optional */
  }
}

let warnedOrigin = "";
export function pushConfig() {
  const origin = deviceOrigin();
  if (process.env.WEB_PUSH_ENABLED !== "true" || origin?.protocol !== "https:") return;
  try {
    const path = join(dataDir(), "web-push.json");
    if (!existsSync(path))
      writeFileSync(path, JSON.stringify({ ...generateVAPIDKeys(), origin: origin.origin }), {
        flag: "wx",
        mode: 0o600,
      });
    const pair = z
      .object({
        publicKey: z.string().length(87),
        privateKey: z.string().length(43),
        origin: z.string().optional(),
      })
      .parse(JSON.parse(readFileSync(path, "utf8")));
    // INFRA2-6: keys created before 2.20.2 are bound to the origin of their first start.
    if (!pair.origin)
      writeFileSync(path, JSON.stringify({ ...pair, origin: origin.origin }), { mode: 0o600 });
    // INFRA2-6: a copy of /data started under another host name must not reach real phones.
    else if (pair.origin !== origin.origin) {
      if (warnedOrigin !== origin.origin)
        console.warn(
          "Web Push désactivé : les clés appartiennent à une autre adresse que APP_ORIGIN. Copie de test ? Sinon, supprimer web-push.json et faire réinscrire les appareils.",
        );
      warnedOrigin = origin.origin;
      return;
    }
    return { publicKey: pair.publicKey, privateKey: pair.privateKey, subject: origin.origin };
  } catch {
    console.warn("Web Push indisponible. Vérifier la clé et les droits du volume de données.");
  }
}

const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const preferences = z.object({
  active: z
    .array(
      z.enum([
        "reminder",
        "missed",
        "closed",
        "message",
        "replacement",
        "trial",
        "backup",
        "vacancy",
      ]),
    )
    .min(1)
    .max(8),
  from: hour,
  to: hour,
});
export const subscription = z.object({
  endpoint: z
    .string()
    .max(2048)
    .regex(
      /^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm\/send|wp)|updates\.push\.services\.mozilla\.com\/wpush|(?:[a-z0-9-]+\.)*push\.apple\.com)\/[a-zA-Z0-9_:\/=.-]+$/,
    )
    .refine((v) => {
      try {
        return new URL(v).href === v;
      } catch {
        return false;
      }
    }),
  keys: z.object({
    p256dh: z.string().regex(/^B[A-Za-z0-9_-]{86}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
});
type Sender = (sub: PushSubscription) => Promise<unknown>;

// ACL2-6: a talkative colleague cannot buzz a phone more than once per quarter hour.
// shortcut: in memory, a restart allows one extra message alert; persist it if that matters.
const MESSAGE_GAP = 15 * 60_000;
const lastMessage = new Map<string, number>();

export async function deliverPush(db: Db, send: Sender, now = new Date()) {
  const time = toParisTime(now.toISOString());
  const due = db
    .select({ id: devicePush.id })
    .from(devicePush)
    .where(lte(devicePush.retry, now.getTime()))
    .all();
  for (const { id } of due) {
    const filter = eq(devicePush.id, id);
    const row = db
      .select({ device: devicePush, account: users })
      .from(devicePush)
      .innerJoin(users, eq(users.id, devicePush.userId))
      .where(filter)
      .get();
    if (!row) continue;
    const { device, account } = row;
    const sub = subscription.safeParse(JSON.parse(device.subscription));
    if (
      !account.active ||
      account.mustChangePassword ||
      !sub.success ||
      sub.data.endpoint !== device.endpoint
    ) {
      db.delete(devicePush).where(filter).run();
      continue;
    }
    const { from, to, active } = preferences.parse(JSON.parse(device.prefs));
    if (from <= to ? time >= from && time < to : time >= from || time < to) continue;
    const user = toUser(account, db);
    if (requiresMfa(db, user)) continue;
    const current = signals(db, user, now);
    const stamps = active.flatMap((k) => (current[k] ? [k + "-" + current[k]] : []));
    const stamp = stamps.join(",");
    if (stamp === device.stamp) continue;
    const guard = and(
      filter,
      eq(devicePush.prefs, device.prefs),
      eq(devicePush.subscription, device.subscription),
    );
    const fresh = stamps.filter((s) => !device.stamp.split(",").includes(s));
    const onlyMessages = fresh.length > 0 && fresh.every((s) => s.startsWith("message-"));
    // Left unstamped, the message is announced once the gap has passed.
    if (onlyMessages && now.getTime() - (lastMessage.get(device.id) ?? 0) < MESSAGE_GAP) continue;
    try {
      if (fresh.length) await send(sub.data);
      if (fresh.some((s) => s.startsWith("message-"))) lastMessage.set(device.id, now.getTime());
      db.update(devicePush).set({ stamp, failures: 0, retry: 0 }).where(guard).run();
    } catch (error) {
      // AUTH2-5: gone (404/410) or failing for good (about a day of retries): forget it.
      if (
        [404, 410].includes((error as { statusCode?: number })?.statusCode ?? 0) ||
        device.failures + 1 >= 10
      )
        db.delete(devicePush).where(guard).run();
      else
        db.update(devicePush)
          .set({
            failures: device.failures + 1,
            retry: now.getTime() + 60000 * 2 ** Math.min(device.failures, 6),
          })
          .where(guard)
          .run();
    }
  }
}

export function startPush(db: Db) {
  const config = pushConfig();
  if (!config) return async () => {};
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (!running)
      running = deliverPush(db, (sub) =>
        sendNotification(sub, "alert", { vapidDetails: config, TTL: 120, timeout: 6000 }),
      )
        .catch(() =>
          console.warn(
            "Traitement des notifications interrompu. Nouvel essai au prochain passage.",
          ),
        )
        .finally(() => {
          running = undefined;
        });
  }, 60000);
  return async () => {
    clearInterval(timer);
    await running;
  };
}
