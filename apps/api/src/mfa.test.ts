import { expect, it } from "vitest";
import { adminMfa, auditLog } from "./db/schema.js";
import { findMfa, totp } from "./services/mfa.js";
import { recoverAdmin } from "./services/users.js";
import { adminWorld, get, login, PASSWORD, post } from "./test-utils.js";

const path = "/api/auth/mfa";
const password = PASSWORD;
const credentials = { username: "admin", password };

function authenticator(secret: string) {
  const bits = Array.from(secret, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  return totp(key, Math.floor(Date.now() / 30000));
}

it("matches RFC 6238 SHA-1 vectors, truncated to six digits", () => {
  const key = Buffer.from("12345678901234567890");
  expect(totp(key, 1)).toBe("287082");
  expect(totp(key, Math.floor(1111111109 / 30))).toBe("081804");
});

it("requires a fresh admin password and binds the pending setup to a single session", async () => {
  const { app, adminCookie, coachCookie } = await adminWorld();
  const other = await login(app, "admin");
  expect((await get(app, path, coachCookie)).statusCode).toBe(403);
  expect((await post(app, path + "/setup", { password }, coachCookie)).statusCode).toBe(403);
  expect((await post(app, path + "/setup", { password: "wrong" }, adminCookie)).statusCode).toBe(
    401,
  );
  const { secret, uri } = (await post(app, path + "/setup", { password }, adminCookie)).json();
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  expect(new URL(uri).searchParams.get("secret")).toBe(secret);
  const otp = authenticator(secret);
  expect((await post(app, path + "/confirm", { password, otp }, other)).statusCode).toBe(409);
  expect(
    (await post(app, path + "/confirm", { password, otp: "invalid" }, adminCookie)).statusCode,
  ).toBe(401);
  expect((await get(app, path, adminCookie)).json()).toEqual({ enabled: false });
  await app.close();
});

it("does not grant a session without the second factor and consumes each OTP and backup code once", async () => {
  const { app, db, adminCookie, admin } = await adminWorld();
  const other = await login(app, "admin");
  const { secret } = (await post(app, path + "/setup", { password }, adminCookie)).json();
  const otp = authenticator(secret);
  const confirmed = await post(app, path + "/confirm", { password, otp }, adminCookie);
  const { codes } = confirmed.json();
  expect(codes).toHaveLength(10);
  expect(JSON.stringify(findMfa(db, admin.id))).not.toContain(codes[0]);
  const cookie = "aq_session=" + confirmed.cookies[0]!.value;
  expect((await get(app, path, cookie)).json()).toEqual({ enabled: true });
  expect((await get(app, path, other)).statusCode).toBe(401);
  expect((await get(app, path, adminCookie)).statusCode).toBe(401);
  const signIn = (otp?: string) => post(app, "/api/auth/login", { ...credentials, otp });
  const challenge = await signIn();
  expect(challenge.json()).toEqual({ mfaRequired: true });
  expect(challenge.cookies).toHaveLength(0);
  expect((await signIn(otp)).statusCode).toBe(401);
  const attempts = await Promise.all([signIn(codes[0]), signIn(codes[0])]);
  expect(attempts.map((r) => r.statusCode).sort()).toEqual([200, 401]);
  expect(findMfa(db, admin.id)!.recoveryHashes).toHaveLength(9);
  expect(
    (await post(app, path + "/disable", { password, otp: "invalid" }, cookie)).statusCode,
  ).toBe(401);
  expect((await post(app, path + "/disable", { password, otp: codes[1] }, cookie)).json()).toEqual({
    enabled: false,
  });
  expect((await signIn()).json().user.id).toBe(admin.id);
  const events = JSON.stringify(db.select().from(auditLog).all());
  expect(events).not.toContain(secret);
  expect(events).not.toContain(codes[0]);
  expect(events).toContain("mfa.disable");
  await app.close();
});

it("retains MFA on a normal recovery, allows explicit console reset", async () => {
  const { app, db, adminCookie, admin } = await adminWorld();
  const { secret } = (await post(app, path + "/setup", { password }, adminCookie)).json();
  await post(app, path + "/confirm", { password, otp: authenticator(secret) }, adminCookie);
  const temporary = await recoverAdmin(db, "admin");
  expect(
    (await post(app, "/api/auth/login", { ...credentials, password: temporary })).json(),
  ).toEqual({ mfaRequired: true });
  await recoverAdmin(db, "admin", true);
  expect(findMfa(db, admin.id)).toBeUndefined();
  await app.close();
});

it("accepts a valid authenticator login once and throttles invalid codes", async () => {
  const { app, db, admin } = await adminWorld();
  const key = Buffer.from("12345678901234567890");
  db.insert(adminMfa)
    .values({ userId: admin.id, secret: key.toString("base64"), lastStep: 0, recoveryHashes: [] })
    .run();
  const otp = totp(key, Math.floor(Date.now() / 30000));
  const attempt = () => post(app, "/api/auth/login", { ...credentials, otp });
  const result = await attempt();
  expect(result.json().user.id).toBe(admin.id);
  expect(result.cookies[0]?.name).toBe("aq_session");
  for (let i = 0; i < 5; i++) expect((await attempt()).statusCode).toBe(401);
  expect((await attempt()).statusCode).toBe(429);
  await app.close();
});
