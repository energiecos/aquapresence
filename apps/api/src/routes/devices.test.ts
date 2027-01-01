import Database from "better-sqlite3";
import { snapshot } from "../services/backup.js";
import { createECDH, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { generateRequestDetails } from "web-push";
import { eq } from "drizzle-orm";
import { adminWorld, get, login, PASSWORD, post } from "../test-utils.js";
import {
  auditLog,
  authSessions,
  calendarFeeds,
  deviceLocks,
  devicePush,
  knownDevices,
} from "../db/schema.js";
import { purgeKnownDevices } from "../services/knownDevices.js";
import { deviceName, revokeUserSessions } from "../services/auth.js";
import { deliverPush, subscription, pushConfig } from "../services/push.js";

const origin = "https://club.test";
let dir: string;
let w: Awaited<ReturnType<typeof adminWorld>>;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "aq-test-device-"));
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("WEB_PUSH_ENABLED", "true");
  vi.stubEnv("DATA_DIR", dir);
  w = await adminWorld();
});
afterEach(async () => {
  await w.app.close();
  w.db.$client.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
const send = (name: string, payload: object, cookie = w.coachCookie, site = origin) =>
  w.app.inject({
    method: "POST",
    url: "/api/devices/" + name,
    headers: { cookie, origin: site, "x-requested-with": "test" },
    payload,
  });
const sub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc-123",
  keys: {
    auth: randomBytes(16).toString("base64url"),
    p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
  },
};
const prefs = { active: ["missed"], from: "21:00", to: "07:00" };
it("adresse du service, autorisation, origine et confidentialité", async () => {
  for (const endpoint of [
    "https://127.0.0.1/",
    "https://fcm.googleapis.com.evil.test/fcm/send/x",
    "https://web.push.apple.com@localhost/x",
    "https://web.push.apple.com/../x",
    "http://web.push.apple.com/x",
    "https://web.push.apple.com:444/x",
  ])
    expect(subscription.safeParse({ ...sub, endpoint }).success).toBe(false);
  expect((await get(w.app, "/api/devices")).statusCode).toBe(401);
  expect(
    (await send("alerts", { sub, prefs }, w.coachCookie, "https://wrong.test")).statusCode,
  ).toBe(403);
  expect((await send("alerts", { sub, prefs: { ...prefs, active: ["backup"] } })).statusCode).toBe(
    403,
  );
  expect((await send("alerts", { sub, prefs: { ...prefs, active: ["vacancy"] } })).statusCode).toBe(
    403,
  );
  const saved = await send("alerts", { sub, prefs });
  expect(saved.statusCode).toBe(200);
  expect((await send("alerts", { sub, prefs }, w.adminCookie)).statusCode).toBe(409);
  const list = await get(w.app, "/api/devices", w.coachCookie);
  expect(list.body).not.toContain(sub.endpoint);
  expect(list.body).not.toContain(sub.keys.auth);
  expect(list.json().key).toBe(pushConfig()?.publicKey);
  const details = generateRequestDetails(sub, "alert", { vapidDetails: pushConfig(), TTL: 120 });
  expect(details.headers.TTL).toBeDefined();
  await post(w.app, "/api/devices/remove", { kind: "alerts", id: saved.json().id }, w.adminCookie);
  expect(w.db.select().from(devicePush).all()).toHaveLength(1);
  await post(w.app, "/api/devices/remove", { kind: "alerts", id: saved.json().id }, w.coachCookie);
  expect(w.db.select().from(devicePush).all()).toHaveLength(0);
});
it("limite par compte : un compte trop actif ne gêne pas les autres sur le même réseau", async () => {
  const remove = (cookie: string) => send("remove", { kind: "alerts", id: "inconnu" }, cookie);
  for (let i = 0; i < 30; i++) expect((await remove(w.coachCookie)).statusCode).toBe(200);
  expect((await remove(w.coachCookie)).statusCode).toBe(429);
  expect((await remove(w.adminCookie)).statusCode).toBe(200);
});
it("silence de nuit, dédoublonnage, reprise et suppression après expiration", async () => {
  w.addSession(-1, { coachId: w.coach.id });
  expect((await send("alerts", { sub, prefs })).statusCode).toBe(200);
  const sender = vi.fn().mockResolvedValue({});
  const at = (hour: string) => deliverPush(w.db, sender, new Date(w.today + "T" + hour + ":00Z"));
  await at("02:00");
  expect(sender).not.toHaveBeenCalled();
  await at("10:00");
  await at("10:01");
  expect(sender).toHaveBeenCalledOnce();
  w.addSession(-2, { coachId: w.coach.id });
  sender.mockRejectedValueOnce({ statusCode: 503 }).mockRejectedValueOnce({ statusCode: 410 });
  await at("10:02");
  await at("10:02");
  expect(sender).toHaveBeenCalledTimes(2);
  await at("10:04");
  expect(w.db.select().from(devicePush).all()).toHaveLength(0);
});
it("défis limités à la session et révocation des deux inscriptions", async () => {
  const challenge = await send("challenge", {});
  expect(challenge.json().rp.id).toBe("club.test");
  expect(challenge.json().authenticatorSelection.userVerification).toBe("required");
  expect((await send("locks", {}, w.adminCookie)).statusCode).toBe(400);
  expect((await send("locks", {})).statusCode).toBe(400);
  expect((await send("locks", {})).statusCode).toBe(400);
  await send("alerts", { sub, prefs });
  w.db.insert(deviceLocks).values({ id: "test", userId: w.coach.id, created: w.today }).run();
  const f = join(dir, "test.db");
  snapshot(w.db, f);
  const copy = new Database(f, { readonly: true });
  try {
    for (const t of ["auth_sessions", "device_push", "device_locks"])
      expect(copy.prepare("select * from " + t).all()).toHaveLength(0);
  } finally {
    copy.close();
  }
  revokeUserSessions(w.db, w.coach.id);
  expect(w.db.select().from(devicePush).all()).toHaveLength(0);
  expect(w.db.select().from(deviceLocks).all()).toHaveLength(0);
});

it("keeps the push keys of another address silent, as on a copied volume (INFRA2-6)", () => {
  const first = pushConfig();
  expect(first?.publicKey).toBeTruthy();
  vi.stubEnv("APP_ORIGIN", "https://copie.test");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(pushConfig()).toBeUndefined();
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
  vi.stubEnv("APP_ORIGIN", origin);
  expect(pushConfig()?.publicKey).toBe(first?.publicKey);
});
it("une alerte message par quart d’heure, abonnement oublié après dix échecs", async () => {
  const alerts = { sub, prefs: { active: ["message"], from: "21:00", to: "07:00" } };
  expect((await send("alerts", alerts, w.adminCookie)).statusCode).toBe(200);
  const sender = vi.fn().mockResolvedValue({});
  const at = (hour: string) => deliverPush(w.db, sender, new Date(w.today + "T" + hour + ":00Z"));
  const say = (body: string) =>
    post(w.app, "/api/communications", { kind: "private", body }, w.coachCookie);
  await say("Premier");
  await at("10:00");
  expect(sender).toHaveBeenCalledTimes(1);
  await say("Deuxième");
  await at("10:05");
  expect(sender).toHaveBeenCalledTimes(1); // ACL2-6
  await at("10:16");
  expect(sender).toHaveBeenCalledTimes(2);
  w.db.update(devicePush).set({ failures: 9 }).run();
  sender.mockRejectedValueOnce({ statusCode: 503 });
  await say("Troisième");
  await at("10:40");
  expect(w.db.select().from(devicePush).all()).toHaveLength(0); // AUTH2-5
});

it("appareil perdu : retire les autres accès, garde l’appareil courant et les autres comptes", async () => {
  const phone = await login(w.app, "coach");
  const now = new Date().toISOString();
  const push = (id: string, userId: string) => ({
    id,
    userId,
    endpoint: id,
    subscription: "{}",
    prefs: "{}",
    stamp: "",
    created: now,
  });
  w.db
    .insert(devicePush)
    .values([push("mine", w.coach.id), push("lost", w.coach.id), push("other", w.coach2.id)])
    .run();
  w.db
    .insert(deviceLocks)
    .values([
      { id: "k-mine", userId: w.coach.id, created: now },
      { id: "k-lost", userId: w.coach.id, created: now },
    ])
    .run();
  w.db.insert(calendarFeeds).values({ userId: w.coach.id, hash: "h", created: now }).run();
  const revoke = (body: object) => post(w.app, "/api/auth/sessions/revoke", body, w.coachCookie);

  // The plain action keeps its previous meaning.
  expect((await revoke({})).json()).toEqual({ count: 1 });
  expect((await get(w.app, "/api/auth/me", phone)).statusCode).toBe(401);
  expect(w.db.select().from(devicePush).all()).toHaveLength(3);

  // Someone else's id cannot be used to keep or remove their registration.
  const res = await revoke({ lost: true, alerts: "mine", lock: "k-mine" });
  expect(res.json()).toEqual({ count: 0, alerts: 1, locks: 1, calendar: 1, erase: 2 });
  const left = w.db.select().from(devicePush).all();
  expect(left.map((d) => d.id).sort()).toEqual(["mine", "other"]);
  expect(
    w.db
      .select()
      .from(deviceLocks)
      .all()
      .map((d) => d.id),
  ).toEqual(["k-mine"]);
  expect((await get(w.app, "/api/auth/me", w.coachCookie)).statusCode).toBe(200);
  // A device without alerts or lock sends null: everything registered is removed.
  expect((await revoke({ lost: true, alerts: null, lock: null })).json().alerts).toBe(1);
  expect(w.db.select().from(devicePush).all()).toHaveLength(1);
  expect((await revoke({ lost: "oui" })).statusCode).toBe(400);
});
it("déconnexion d’un compte par un administrateur récemment identifié", async () => {
  const url = (id: string) => `/api/admin/users/${id}/sign-out`;
  w.db.insert(deviceLocks).values({ id: "k", userId: w.coach.id, created: "t" }).run();
  expect((await post(w.app, url(w.coach.id), {}, w.coachCookie)).statusCode).toBe(403);
  expect((await post(w.app, url(w.admin.id), {}, w.adminCookie)).statusCode).toBe(400);
  expect((await post(w.app, url(w.coach.id), {}, w.adminCookie)).json()).toEqual({ ok: true });
  expect((await get(w.app, "/api/auth/me", w.coachCookie)).statusCode).toBe(401);
  expect(w.db.select().from(deviceLocks).all()).toHaveLength(0);
  const row = w.db.select().from(auditLog).where(eq(auditLog.action, "user.sign-out")).get();
  expect(row?.entityId).toBe(w.coach.id);
  await login(w.app, "coach"); // the password still works
  w.db
    .update(authSessions)
    .set({ createdAt: new Date(Date.now() - 6 * 60_000).toISOString() })
    .run();
  expect((await post(w.app, url(w.coach.id), {}, w.adminCookie)).statusCode).toBe(403);
});
it("nom d’appareil générique, sans agent complet", async () => {
  const iphone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
  const chrome =
    "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36";
  expect(deviceName(iphone)).toBe("iPhone · Safari");
  expect(deviceName(chrome)).toBe("Android · Chrome");
  expect(deviceName(chrome + " EdgA/143.0")).toBe("Android · Edge");
  expect(deviceName("<script>alert(1)</script>")).toBeNull();
  expect(deviceName(undefined)).toBeNull();
  const res = await w.app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: { "x-requested-with": "test", "user-agent": iphone },
    payload: { username: "coach", password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  const list = (await get(w.app, "/api/auth/sessions", w.coachCookie)).json().sessions;
  expect(list.map((s: { device: string | null }) => s.device)).toContain("iPhone · Safari");
});

it("efface à distance un appareil perdu, même après la fin de sa session", async () => {
  // Real browsers keep both cookies; `login` only returns the session one.
  const browser = async (username: string, device = "") => {
    const res = await w.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username, password: PASSWORD },
      headers: { "x-requested-with": "test", cookie: device, "user-agent": "iPhone Safari/604" },
    });
    const jar = Object.fromEntries(res.cookies.map((c) => [c.name, c]));
    expect(jar.aq_device).toMatchObject({ httpOnly: true, sameSite: "Strict" });
    return {
      device: `aq_device=${jar.aq_device!.value}`,
      all: `aq_device=${jar.aq_device!.value}; aq_session=${jar.aq_session!.value}`,
    };
  };
  const asked = async (cookie?: string) =>
    (await get(w.app, "/api/auth/device", cookie)).json().erase;
  w.db.delete(knownDevices).run(); // sign-ins of the shared fixture
  const mine = await browser("coach");
  const lost = await browser("coach");
  // The lost phone is shared: the other account must not be erased.
  await browser("coach2", lost.device);
  expect(await asked(lost.device)).toEqual([]);
  const res = await post(w.app, "/api/auth/sessions/revoke", { lost: true }, mine.all);
  expect(res.json().erase).toBe(1);

  expect(await asked(mine.device)).toEqual([]);
  expect(await asked()).toEqual([]);
  expect(await asked("aq_device=" + "x".repeat(43))).toEqual([]);
  expect(await asked(lost.device)).toEqual([w.coach.id]); // no session cookie any more
  const sessions = async () => (await get(w.app, "/api/auth/sessions", mine.all)).json().erasures;
  expect(await sessions()).toMatchObject([{ device: "iPhone · Safari", erasedAt: null }]);

  // Only the concerned browser can confirm, and only what was asked.
  const confirm = (cookie: string, ids: string[]) =>
    post(w.app, "/api/auth/device/erased", { ids }, cookie);
  await confirm(mine.device, [w.coach.id]);
  await confirm(lost.device, [w.coach2.id]);
  expect(await asked(lost.device)).toEqual([w.coach.id]);
  expect((await confirm(lost.device, [w.coach.id])).statusCode).toBe(204);
  expect(await asked(lost.device)).toEqual([]);
  expect((await sessions())[0].erasedAt).toBeTruthy();
  const done = w.db.select().from(auditLog).where(eq(auditLog.action, "auth.device_erased")).all();
  expect(done).toHaveLength(1);

  // Found again: a normal sign-in ends the request.
  await browser("coach", lost.device);
  expect(await sessions()).toEqual([]);

  // By an administrator, for every browser of the account.
  const url = `/api/admin/users/${w.coach.id}/sign-out`;
  expect((await post(w.app, url, { erase: true }, w.coachCookie)).statusCode).toBe(401);
  expect((await post(w.app, url, { erase: true }, w.adminCookie)).statusCode).toBe(200);
  expect(await asked(mine.device)).toEqual([w.coach.id]);
  expect(await asked(lost.device)).toEqual([w.coach.id]);

  purgeKnownDevices(w.db, Date.now() + 100 * 86_400_000);
  // Pending requests outlive the idle devices.
  expect(await asked(lost.device)).toEqual([w.coach.id]);
  expect(
    w.db.select().from(knownDevices).where(eq(knownDevices.userId, w.coach2.id)).all(),
  ).toEqual([]);
});
it("une session ouverte avant la mise à jour devient un appareil connu", async () => {
  const res = await get(w.app, "/api/auth/me", w.coachCookie);
  const cookie = res.cookies.find((c) => c.name === "aq_device");
  expect(cookie?.value).toMatch(/^[\w-]{43}$/);
  const again = await get(w.app, "/api/auth/me", `${w.coachCookie}; aq_device=${cookie!.value}`);
  expect(again.cookies).toEqual([]);
});

it("signale aux autres appareils une première connexion, pas les suivantes", async () => {
  w.db.delete(knownDevices).run();
  const signIn = async (device = "") => {
    const res = await w.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: "coach", password: PASSWORD },
      headers: { "x-requested-with": "test", cookie: device, "user-agent": "Android Chrome/143" },
    });
    return res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  };
  const seen = async (cookie: string) =>
    (await get(w.app, "/api/auth/sign-ins", cookie)).json().signIns;
  const journal = () =>
    w.db.select().from(auditLog).where(eq(auditLog.action, "auth.new_device")).all();
  // A session opened before the update is known without being announced.
  await get(w.app, "/api/auth/me", w.coachCookie);
  const mine = await signIn();
  expect(journal()).toHaveLength(1);
  expect(await seen(mine)).toEqual([]);
  const other = await signIn();
  expect(await seen(mine)).toMatchObject([{ device: "Android · Chrome" }]);
  expect(await seen(other)).toHaveLength(1);
  const [first] = await seen(mine);
  const again = await signIn(other);
  expect(await seen(mine)).toEqual([first]);
  expect(journal()).toHaveLength(2);
  // Reported lost, then used again with the password: announced again.
  await post(w.app, "/api/auth/sessions/revoke", { lost: true }, mine);
  await new Promise((r) => setTimeout(r, 5));
  await signIn(again);
  const [back] = await seen(mine);
  expect(back.at > first.at).toBe(true);
  expect(journal()).toHaveLength(3);
  // Another account never sees these devices.
  const colleague = await seen(await login(w.app, "coach2"));
  expect(JSON.stringify(colleague)).not.toContain("Android");
  expect((await get(w.app, "/api/auth/sign-ins")).statusCode).toBe(401);
});
