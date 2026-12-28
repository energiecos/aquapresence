import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { volumeError } from "./db/index.js";
import { auditLog, authSessions, users } from "./db/schema.js";
import { requireAdmin, requireAuth } from "./plugins/auth.js";
import {
  DEMO_PASSWORD,
  ensureInitialAdmin,
  hashPassword,
  initializeAccounts,
  revokeUserSessions,
  verifyPassword,
} from "./services/auth.js";
import { recoverAdmin } from "./services/users.js";
import { addUser, get, login, memDb, patch, PASSWORD, post } from "./test-utils.js";

async function setup() {
  const db = memDb();
  const app = buildApp(db);
  app.get("/api/_t/auth", { preHandler: requireAuth }, async () => ({ ok: true }));
  app.get("/api/_t/admin", { preHandler: requireAdmin }, async () => ({ ok: true }));
  const coach = await addUser(db, "coach");
  const admin = await addUser(db, "admin", { role: "admin" });
  return { db, app, coach, admin };
}

describe("login", () => {
  it("ok : renvoie l'utilisateur sans hash, cookie sécurisé, jeton stocké haché", async () => {
    const { db, app } = await setup();
    const res = await post(app, "/api/auth/login", { username: "coach", password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.json().user).toMatchObject({ username: "coach", role: "coach" });
    expect(JSON.stringify(res.json())).not.toContain("password");

    const c = res.cookies.find((x) => x.name === "aq_session")!;
    expect(c).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/", maxAge: 30 * 60 });
    expect(c.secure).toBeFalsy(); // test env; secure in production, see below
    const [row] = db.select().from(authSessions).all();
    expect(row!.tokenHash).toBe(createHash("sha256").update(c.value).digest("hex"));
    expect(row!.tokenHash).not.toBe(c.value);
  });

  it("cookie Secure en production", async () => {
    const { app } = await setup();
    vi.stubEnv("NODE_ENV", "production");
    try {
      const res = await post(app, "/api/auth/login", { username: "coach", password: PASSWORD });
      expect(res.cookies.find((x) => x.name === "aq_session")!.secure).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("ko : mauvais mot de passe, inconnu → 401 ; vide → 400", async () => {
    const { app } = await setup();
    for (const body of [
      { username: "coach", password: "mauvais-mot-de-passe" },
      { username: "inconnu", password: PASSWORD },
      { username: "", password: PASSWORD },
    ]) {
      const res = await post(app, "/api/auth/login", body);
      expect(res.statusCode).toBe(body.username ? 401 : 400);
      expect(res.cookies).toHaveLength(0);
    }
  });

  it("ko : compte désactivé", async () => {
    const { db, app } = await setup();
    await addUser(db, "off", { active: false });
    const res = await post(app, "/api/auth/login", { username: "off", password: PASSWORD });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("INVALID_CREDENTIALS");
  });

  it("rate-limit : 5 essais par minute, le 6e est refusé même avec le bon mot de passe", async () => {
    const { app } = await setup();
    for (let i = 0; i < 5; i++) {
      const r = await post(app, "/api/auth/login", {
        username: "coach",
        password: "mauvais-mot-de-passe",
      });
      expect(r.statusCode).toBe(401);
    }
    const res = await post(app, "/api/auth/login", { username: "coach", password: PASSWORD });
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe("RATE_LIMITED");
  });

  it("limite aussi les échecs par compte, même depuis plusieurs adresses", async () => {
    const { app } = await setup();
    for (let i = 1; i <= 6; i++) {
      const res = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        remoteAddress: `192.0.2.${i}`,
        headers: { "x-requested-with": "test" },
        payload: { username: " coach ", password: "incorrect" },
      });
      expect(res.statusCode).toBe(i === 6 ? 429 : 401);
    }
  });

  it("les connexions valides ne bloquent pas les collègues du même réseau", async () => {
    const { app } = await setup();
    for (let i = 0; i < 6; i++) await login(app, "coach");
  });
});

describe("session", () => {
  it("/me avec cookie ok, sans cookie 401", async () => {
    const { app } = await setup();
    const cookie = await login(app, "coach");
    expect((await get(app, "/api/auth/me", cookie)).json().user.username).toBe("coach");
    const res = await get(app, "/api/auth/me");
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("UNAUTHENTICATED");
  });

  it("logout révoque la session", async () => {
    const { db, app } = await setup();
    const cookie = await login(app, "coach");
    expect((await post(app, "/api/auth/logout", {}, cookie)).statusCode).toBe(204);
    expect(db.select().from(authSessions).all()).toHaveLength(0);
    expect((await get(app, "/api/auth/me", cookie)).statusCode).toBe(401);
  });

  it("compte désactivé : session refusée, et revokeUserSessions la supprime", async () => {
    const { db, app, coach } = await setup();
    const cookie = await login(app, "coach");
    db.update(users).set({ active: false }).where(eq(users.id, coach.id)).run();
    expect((await get(app, "/api/auth/me", cookie)).statusCode).toBe(401);
    revokeUserSessions(db, coach.id);
    expect(db.select().from(authSessions).all()).toHaveLength(0);
  });

  it("refuse une session vieille de 90 jours même si son expiration a été prolongée", async () => {
    const { db, app } = await setup();
    const cookie = await login(app, "coach");
    db.update(authSessions)
      .set({ createdAt: new Date(Date.now() - 90 * 86400_000).toISOString() })
      .run();
    expect((await get(app, "/api/auth/me", cookie)).statusCode).toBe(401);
    expect(db.select().from(authSessions).all()).toHaveLength(0);
  });

  it.each(["coach", "admin"])(
    "30 min d’inactivité expirent la session %s, même si le profil est relu",
    async (username) => {
      const { db, app } = await setup();
      const cookie = await login(app, username);
      const previous = new Date(Date.now() - 29 * 60_000).toISOString();
      db.update(authSessions)
        .set({ lastSeenAt: previous, expiresAt: new Date(Date.now() + 86400_000).toISOString() })
        .run();
      const res = await get(app, "/api/auth/me", cookie);
      expect(res.statusCode).toBe(200);
      expect(res.json().remainingMs).toBeLessThanOrEqual(60_000);
      // Reading the profile never extends the session; the device identifier is a separate cookie.
      expect(res.cookies.map((c) => c.name)).toEqual(["aq_device"]);
      expect(db.select().from(authSessions).get()?.lastSeenAt).toBe(previous);
      const activity = await post(app, "/api/auth/activity", {}, cookie);
      expect(activity.statusCode).toBe(204);
      expect(activity.cookies[0]?.maxAge).toBe(1800);
      expect((await get(app, "/api/auth/me", cookie)).json().remainingMs).toBeGreaterThan(1790_000);
      db.update(authSessions)
        .set({ lastSeenAt: new Date(Date.now() - 30 * 60_000).toISOString() })
        .run();
      expect((await post(app, "/api/auth/activity", {}, cookie)).statusCode).toBe(401);
      expect((await get(app, "/api/auth/me", cookie)).statusCode).toBe(401);
      expect(db.select().from(authSessions).all()).toHaveLength(0);
    },
  );

  it("refuse un cookie effectivement expiré", async () => {
    const { db, app } = await setup();
    const cookie = await login(app, "coach");
    db.update(authSessions)
      .set({ expiresAt: new Date(Date.now() - 1).toISOString() })
      .run();
    expect((await get(app, "/api/auth/me", cookie)).statusCode).toBe(401);
  });
});

describe("CSRF", () => {
  it("écriture sans X-Requested-With → 403 ; lecture non concernée", async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: "coach", password: PASSWORD },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("CSRF_REQUIRED");
    expect((await get(app, "/api/health")).statusCode).toBe(200);
  });
});

describe("changement de mot de passe forcé", () => {
  it("impose le renouvellement des anciens mots de passe trop courts au prochain accès", async () => {
    const { app, db } = await setup();
    const oldPassword = "ancien-mdp";
    await addUser(db, "legacy", { passwordHash: await hashPassword(oldPassword) });
    const cookie = await login(app, "legacy", oldPassword);
    expect((await get(app, "/api/auth/me", cookie)).json().user.mustChangePassword).toBe(true);
    expect((await get(app, "/api/today", cookie)).json().error.code).toBe(
      "PASSWORD_CHANGE_REQUIRED",
    );
  });

  it("bloque tout hors /auth/* jusqu'au changement", async () => {
    const { db, app } = await setup();
    await addUser(db, "new", { mustChangePassword: true });
    const cookie = await login(app, "new");

    const blocked = await get(app, "/api/_t/auth", cookie);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect((await get(app, "/api/auth/me", cookie)).json().user.mustChangePassword).toBe(true);

    const bad = (body: object) => post(app, "/api/auth/change-password", body, cookie);
    expect(
      (await bad({ currentPassword: "faux-faux-faux", newPassword: "nouveau-mot-de-passe" }))
        .statusCode,
    ).toBe(401);
    expect((await bad({ currentPassword: PASSWORD, newPassword: "court" })).statusCode).toBe(400);
    expect((await bad({ currentPassword: PASSWORD, newPassword: PASSWORD })).statusCode).toBe(400);

    const ok = await bad({ currentPassword: PASSWORD, newPassword: "nouveau-mot-de-passe" });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.mustChangePassword).toBe(false);
    expect((await get(app, "/api/_t/auth", cookie)).statusCode).toBe(401);
    const next = `aq_session=${ok.cookies.find((c) => c.name === "aq_session")!.value}`;
    expect((await get(app, "/api/_t/auth", next)).statusCode).toBe(200);
    await login(app, "new", "nouveau-mot-de-passe");
  });

  it("révoque toutes les sessions puis en ouvre une nouvelle sur cet appareil", async () => {
    const { app } = await setup();
    const phone = await login(app, "coach");
    const laptop = await login(app, "coach");
    const res = await post(
      app,
      "/api/auth/change-password",
      { currentPassword: PASSWORD, newPassword: "nouveau-mot-de-passe" },
      phone,
    );
    const next = `aq_session=${res.cookies.find((c) => c.name === "aq_session")!.value}`;
    expect((await get(app, "/api/auth/me", next)).statusCode).toBe(200);
    expect((await get(app, "/api/auth/me", phone)).statusCode).toBe(401);
    expect((await get(app, "/api/auth/me", laptop)).statusCode).toBe(401);
  });

  it("limite les tentatives de changement de mot de passe", async () => {
    const { app } = await setup();
    const cookie = await login(app, "coach");
    for (let i = 1; i <= 6; i++) {
      const res = await post(
        app,
        "/api/auth/change-password",
        { currentPassword: "incorrect", newPassword: "une phrase de passe" },
        cookie,
      );
      expect(res.statusCode).toBe(i === 6 ? 429 : 401);
    }
  });
});

describe("rôles", () => {
  it("une modification de rôle impose une nouvelle connexion", async () => {
    const { app, coach, admin } = await setup();
    const owner = await login(app, "admin");
    for (const role of ["admin", "coach"]) {
      const cookie = await login(app, "coach");
      const res = await patch(app, `/api/admin/users/${coach.id}`, { role }, owner);
      expect(res.statusCode).toBe(200);
      expect((await get(app, "/api/auth/me", cookie)).statusCode).toBe(401);
    }
    const self = await post(app, `/api/admin/users/${admin.id}/reset-password`, {}, owner);
    expect(self.statusCode).toBe(400);
  });

  it("coach refusé sur une route admin, admin accepté, anonyme 401", async () => {
    const { app } = await setup();
    const coach = await get(app, "/api/_t/admin", await login(app, "coach"));
    expect(coach.statusCode).toBe(403);
    expect(coach.json().error.code).toBe("FORBIDDEN");
    expect((await get(app, "/api/_t/admin", await login(app, "admin"))).statusCode).toBe(200);
    expect((await get(app, "/api/_t/admin")).statusCode).toBe(401);
  });
});

describe("admin initial", () => {
  it("créé s'il n'y a aucun admin, avec changement de mot de passe obligatoire", async () => {
    const db = memDb();
    expect(await ensureInitialAdmin(db)).toBe(false); // no credentials, no admin
    expect(await ensureInitialAdmin(db, "boss", PASSWORD)).toBe(true);
    const [u] = db.select().from(users).all();
    expect(u).toMatchObject({
      username: "boss",
      role: "admin",
      mustChangePassword: true,
      active: true,
    });
    expect(await verifyPassword(u!.passwordHash, PASSWORD)).toBe(true);
    expect(u!.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("ne fait rien si un admin existe déjà ; refuse un mot de passe trop court", async () => {
    const db = memDb();
    await addUser(db, "admin", { role: "admin" });
    expect(await ensureInitialAdmin(db, "autre", PASSWORD)).toBe(true);
    expect(db.select().from(users).all()).toHaveLength(1);
    await expect(ensureInitialAdmin(memDb(), "boss", "court")).rejects.toThrow();
  });

  it("en production refuse une base sans admin, un secret trop court ou de démonstration", async () => {
    const db = memDb();
    await expect(initializeAccounts(db, { NODE_ENV: "production" })).rejects.toThrow(
      "Aucun administrateur actif",
    );
    await expect(ensureInitialAdmin(db, "boss", "12345678901234")).rejects.toThrow();
    await expect(ensureInitialAdmin(db, "boss", DEMO_PASSWORD)).rejects.toThrow();
    await expect(
      ensureInitialAdmin(db, "boss", "remplacer-par-10-caracteres-minimum"),
    ).rejects.toThrow();
    await addUser(db, "admin", { role: "admin", passwordHash: await hashPassword(DEMO_PASSWORD) });
    await expect(initializeAccounts(db, { NODE_ENV: "production" })).rejects.toThrow(
      "démonstration",
    );
  });

  it("lit le secret initial depuis un fichier seulement à la création", async () => {
    const db = memDb();
    const dir = mkdtempSync(join(tmpdir(), "aq-secret-"));
    const path = join(dir, "password");
    const env = {
      NODE_ENV: "production",
      ADMIN_INITIAL_USERNAME: " boss ",
      ADMIN_INITIAL_PASSWORD_FILE: path,
    };
    writeFileSync(path, PASSWORD + "\r\n");
    try {
      await initializeAccounts(db, env);
    } finally {
      unlinkSync(path);
      rmdirSync(dir);
    }
    await initializeAccounts(db, env);
    const admin = db.select().from(users).get()!;
    expect(admin.username).toBe("boss");
    expect(await verifyPassword(admin.passwordHash, PASSWORD)).toBe(true);
  });

  it("la récupération locale exige un admin actif, révoque ses sessions et ne journalise aucun secret", async () => {
    const { app, db } = await setup();
    const cookie = await login(app, "admin");
    await addUser(db, "off", { active: false, role: "admin" });
    for (const name of ["coach", "off", "inconnu"]) {
      await expect(recoverAdmin(db, name)).rejects.toThrow("Aucun administrateur actif");
    }
    const temporaryPassword = await recoverAdmin(db, "admin");
    expect((await get(app, "/api/auth/me", cookie)).statusCode).toBe(401);
    const next = await login(app, "admin", temporaryPassword);
    expect((await get(app, "/api/auth/me", next)).json().user.mustChangePassword).toBe(true);
    expect(db.select().from(auditLog).get()).toMatchObject({
      action: "user.recover-admin",
      payloadJson: null,
    });
  });
});

describe("première installation", () => {
  const start = async (prepare: (file: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), "aq-first-"));
    const file = join(dir, "admin_password.txt");
    const db = memDb();
    try {
      prepare(file);
      await initializeAccounts(db, {
        NODE_ENV: "production",
        ADMIN_INITIAL_USERNAME: "admin",
        ADMIN_INITIAL_PASSWORD_FILE: file,
      });
      return db.select().from(users).get()!.passwordHash;
    } finally {
      db.$client.close();
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("lit le mot de passe enregistré par un éditeur Windows", async () => {
    const hash = await start((file) =>
      writeFileSync(file, "\uFEFFphrase-de-passe-initiale-2026\r\n\r\n"),
    );
    expect(await verifyPassword(hash, "phrase-de-passe-initiale-2026")).toBe(true);
  });

  it("explique un secret absent, remplacé par un dossier ou vide", async () => {
    await expect(start(() => undefined)).rejects.toThrow(/introuvable/);
    await expect(start((file) => mkdirSync(file))).rejects.toThrow(/dossier/);
    await expect(start((file) => writeFileSync(file, "\n"))).rejects.toThrow(/vide/);
    const utf16 = Buffer.from("\uFEFFphrase-de-passe-initiale-2026\r\n", "utf16le");
    await expect(start((file) => writeFileSync(file, utf16))).rejects.toThrow(/UTF-8/);
  });
});

it("explique un dossier de données inaccessible, sans masquer les autres erreurs", () => {
  for (const code of ["EACCES", "SQLITE_CANTOPEN_ISDIR", "SQLITE_READONLY"])
    expect(String(volumeError(Object.assign(new Error("x"), { code })))).toContain("data/");
  const other = new Error("SQLITE_CORRUPT");
  expect(volumeError(other)).toBe(other);
});
