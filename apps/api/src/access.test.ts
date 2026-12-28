import { eq } from "drizzle-orm";
import { expect, it, vi, afterEach } from "vitest";
import { buildApp } from "./app.js";
import { adminMfa, authSessions, userDelegations, users, auditLog } from "./db/schema.js";
import { adminWorld, post, get, login, memDb, PASSWORD } from "./test-utils.js";
import { recoverAdmin } from "./services/users.js";
import { initializeAccounts, weakPassword } from "./services/auth.js";
import { hashCode } from "./services/mfa.js";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("une erreur réseau ne verrouille pas le compte sur un autre réseau, compteurs persistants", async () => {
  const { app, db } = await adminWorld();
  const attempt = (server: typeof app, remoteAddress: string, password: string) =>
    server.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "x-requested-with": "test" },
      payload: { username: " Admin ", password },
      remoteAddress,
    });
  for (let i = 1; i <= 5; i++)
    expect((await attempt(app, "2001:db8:0:1::" + i, "erreur")).statusCode).toBe(401);
  await app.close();
  const restarted = buildApp(db);
  expect((await attempt(restarted, "2001:db8:0:1::6", PASSWORD)).statusCode).toBe(429);
  expect((await attempt(restarted, "2001:db8:0:2::1", PASSWORD)).statusCode).toBe(200);
  await restarted.close();
});

it("verrou du facteur pendant quinze minutes après cinq erreurs", async () => {
  const { app, db, admin } = await adminWorld();
  const initial = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(initial);
  db.insert(adminMfa)
    .values({
      userId: admin.id,
      secret: "YQ==",
      lastStep: 0,
      recoveryHashes: [hashCode("validcode")],
    })
    .run();
  const attempt = (otp: string) =>
    post(app, "/api/auth/login", { username: "admin", password: PASSWORD, otp });
  for (let i = 0; i < 5; i++) expect((await attempt("badcode")).statusCode).toBe(401);
  clock.mockReturnValue(initial + 10 * 60_000);
  expect((await attempt("validcode")).statusCode).toBe(429);
  expect(
    db.select().from(auditLog).where(eq(auditLog.action, "auth.mfa_failed")).all(),
  ).toHaveLength(5);
  clock.mockReturnValue(initial + 16 * 60_000);
  expect((await attempt("validcode")).statusCode).toBe(200);
  await app.close();
});

it("un délégué peut activer le facteur et le serveur peut l’imposer", async () => {
  const { app, db, coach, coachCookie, adminCookie } = await adminWorld();
  db.insert(userDelegations)
    .values({ userId: coach.id, grants: { permissions: ["payroll"] } })
    .run();
  vi.stubEnv("REQUIRE_PRIVILEGED_MFA", "true");
  for (const cookie of [coachCookie, adminCookie]) {
    expect((await get(app, "/api/auth/me", cookie)).json().user.mustSetupMfa).toBe(true);
    expect((await get(app, "/api/admin/users", cookie)).statusCode).toBe(403);
    expect((await get(app, "/api/auth/mfa", cookie)).json()).toEqual({
      enabled: false,
      required: true,
    });
    expect(
      (await post(app, "/api/auth/mfa/setup", { password: PASSWORD }, cookie)).statusCode,
    ).toBe(200);
  }
  db.insert(adminMfa)
    .values({ userId: coach.id, secret: "YQ==", lastStep: 0, recoveryHashes: [] })
    .run();
  expect(
    (await post(app, "/api/auth/login", { username: coach.username, password: PASSWORD })).json(),
  ).toEqual({ mfaRequired: true });
  expect(
    (await post(app, "/api/auth/mfa/disable", { password: PASSWORD }, coachCookie)).statusCode,
  ).toBe(403);
  await recoverAdmin(db, coach.username, true);
  expect(db.select().from(adminMfa).all()).toHaveLength(0);
  await app.close();
});

it("limites des sessions, révocation et confirmation avant modification de compte", async () => {
  const { app, db, admin, adminCookie, coachCookie } = await adminWorld();
  const other = await login(app, "admin");
  expect((await get(app, "/api/auth/sessions", adminCookie)).json().sessions).toHaveLength(2);
  expect((await post(app, "/api/auth/sessions/revoke", {}, adminCookie)).json().count).toBe(1);
  expect((await get(app, "/api/auth/me", other)).statusCode).toBe(401);
  expect((await get(app, "/api/auth/me", coachCookie)).statusCode).toBe(200);
  db.update(authSessions)
    .set({ createdAt: new Date(Date.now() - 6 * 60000).toISOString() })
    .where(eq(authSessions.userId, admin.id))
    .run();
  expect(
    (
      await post(
        app,
        "/api/admin/users",
        { username: "autre", role: "admin", displayName: "Autre" },
        adminCookie,
      )
    ).statusCode,
  ).toBe(403);
  db.update(authSessions)
    .set({ createdAt: new Date(Date.now() - 13 * 3600000).toISOString() })
    .run();
  expect((await get(app, "/api/auth/me", adminCookie)).statusCode).toBe(401);
  expect((await get(app, "/api/auth/me", coachCookie)).statusCode).toBe(200);
  await app.close();
});

it("secret initial, doublon normalisé et expiration du provisoire", async () => {
  await expect(
    initializeAccounts(memDb(), {
      NODE_ENV: "production",
      ADMIN_INITIAL_USERNAME: "boss",
      ADMIN_INITIAL_PASSWORD: PASSWORD,
    }),
  ).rejects.toThrow("ADMIN_INITIAL_PASSWORD_FILE");
  expect(weakPassword("coach", "identifiant-Coach-2026")).toBe(true);
  const { app, db, adminCookie, coach } = await adminWorld();
  expect(
    (
      await post(
        app,
        "/api/admin/users",
        { username: "ＣＯＡＣＨ", role: "coach", displayName: "Autre" },
        adminCookie,
      )
    ).statusCode,
  ).toBe(409);
  db.update(users)
    .set({ mustChangePassword: true, updatedAt: new Date(Date.now() - 49 * 3600000).toISOString() })
    .where(eq(users.id, coach.id))
    .run();
  expect(
    (await post(app, "/api/auth/login", { username: "coach", password: PASSWORD })).statusCode,
  ).toBe(401);
  await app.close();
});
