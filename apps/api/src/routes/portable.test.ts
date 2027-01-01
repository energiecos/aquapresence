import { it, expect, vi } from "vitest";
import { withBackupLock } from "../services/backupLock.js";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  cpSync,
  realpathSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { defaultClub, uuidv7 } from "@aquapresence/shared";
import { adminWorld, post, get, PASSWORD, addUser } from "../test-utils.js";
import { audit } from "../services/audit.js";
import { savePolicy } from "../services/backupPolicy.js";
import { restorableVersion } from "../services/portableBackup.js";
import { verifyRecovery } from "../services/recovery.js";
import {
  scenarios,
  sessions,
  trainingFiles,
  trainings,
  watchSettings,
  trash,
  swimmers,
  enrollments,
  planRevisions,
  userDelegations,
  adminMfa,
  groups,
  users,
  auditLog,
} from "../db/schema.js";

it("round-trips an encrypted PC copy with a preview, admin password, retained audit and safety snapshot", async () => {
  const root = mkdtempSync(join(tmpdir(), "aq-portable-"));
  vi.stubEnv("DATA_DIR", root);
  const w = await adminWorld();
  try {
    const { adminCookie: admin, coachCookie: coach, db, app } = w;
    const dir = join(root, "archives", "2025-2026");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "presences.csv"), "old");
    const path = "/api/admin/backup-pc";
    const passphrase = "une phrase de copie distincte";
    const body = { password: PASSWORD, passphrase };
    expect((await post(app, path, body, coach)).statusCode).toBe(403);
    expect((await post(app, path, { ...body, password: "erreur" }, admin)).statusCode).toBe(401);
    db.insert(adminMfa)
      .values({ userId: w.admin.id, secret: "YQ==", lastStep: 4, recoveryHashes: [] })
      .run();
    db.insert(userDelegations)
      .values({
        userId: w.coach.id,
        grants: { permissions: ["planning"], grantGroups: [w.groupId] },
      })
      .run();
    const scenarioId = uuidv7();
    const meta = {
      name: "Rentrée",
      author: "Bureau",
      updatedAt: new Date().toISOString(),
      revision: 1,
      proposal: JSON.stringify({
        seasonId: w.seasonId,
        from: w.today,
        to: w.today,
        location: "Piscine",
        capacity: 30,
        open: [{ day: 1, start: "10:00", end: "11:00" }],
        coaches: [],
        teams: [
          {
            id: w.groupId,
            count: 1,
            duration: 60,
            latest: "18:00",
            minAge: 0,
            maxAge: 120,
            size: 10,
            level: "Loisir",
          },
        ],
      }),
    };
    db.insert(scenarios)
      .values({ id: scenarioId, seasonId: w.seasonId, ...meta })
      .run();
    db.insert(planRevisions)
      .values({ ...meta, scenarioId })
      .run();
    const swimmerId = uuidv7(),
      linked = {
        swimmerId,
        personId: uuidv7(),
        seasonId: w.seasonId,
        startDate: w.today,
        endDate: w.today,
      };
    db.insert(swimmers)
      .values({
        id: swimmerId,
        groupId: w.groupId,
        firstName: "Exemple",
        lastName: "Test",
        emergency: { name: "Anne, mère", phone: "06 00 00 00 01" },
        createdAt: meta.updatedAt,
        updatedAt: meta.updatedAt,
      })
      .run();
    db.insert(enrollments).values(linked).run();
    const training = {
      id: uuidv7(),
      title: "Dos",
      content: "8 × 50 m dos",
      authorId: w.coach.id,
      createdAt: meta.updatedAt,
      updatedAt: meta.updatedAt,
    };
    db.insert(trainings).values(training).run();
    const document = {
      id: uuidv7(),
      trainingId: training.id,
      name: "Dos.pdf",
      size: 5,
      content: Buffer.from("%PDF-").toString("base64"),
      createdAt: meta.updatedAt,
    };
    db.insert(trainingFiles).values(document).run();
    w.addSession(0);
    const shown = [{ id: document.id, name: document.name, size: document.size }];
    db.update(sessions).set({ training: training.content, trainingFiles: shown }).run();
    const discarded = uuidv7();
    db.insert(swimmers)
      .values({
        id: discarded,
        groupId: w.groupId,
        firstName: "Exemple",
        lastName: "Corbeille",
        createdAt: meta.updatedAt,
        updatedAt: meta.updatedAt,
      })
      .run();
    const gone = await app.inject({
      method: "DELETE",
      url: "/api/swimmers/" + discarded,
      headers: { cookie: admin, "x-requested-with": "test" },
    });
    expect(gone.statusCode).toBe(200);
    const download = await post(app, path, body, admin);
    expect(download.statusCode).toBe(200);
    const file = download.rawPayload;
    expect(file.subarray(0, 17).toString()).toContain("AQUAPRESENCE-PC2");
    expect(file.includes("Poissons")).toBe(false);
    const send = (meta: object, bytes = file, cookie = admin) =>
      app.inject({
        method: "POST",
        url: "/api/admin/restore-pc",
        payload: Buffer.concat([Buffer.from(JSON.stringify(meta) + "\n"), bytes]),
        headers: {
          cookie,
          "x-requested-with": "test",
          "content-type": "application/x-aquapresence",
        },
      });
    const preview = { action: "preview", passphrase };
    expect((await send(preview, file, coach)).statusCode).toBe(403);
    const damaged = Buffer.from(file);
    damaged[50] ^= 1;
    expect((await send(preview, damaged)).statusCode).toBe(400);
    expect((await send({ ...preview, passphrase: "mauvaise phrase secrète" })).statusCode).toBe(
      400,
    );
    const verified = await send(preview);
    expect(verified.statusCode, verified.body).toBe(200);
    expect(verified.json()).toMatchObject({ groups: 1, archives: 1 });
    const confirm = {
      ...body,
      action: "restore",
      token: verified.json().token,
      confirm: "RESTAURER",
    };
    await post(app, "/api/admin/club", { ...defaultClub, name: "Autre club" }, admin);
    const late = await addUser(db, "late");
    audit(db, late.id, "group.update", "group", w.groupId);
    db.update(groups).set({ name: "Nouveau" }).run();
    writeFileSync(join(dir, "presences.csv"), "new");
    expect((await send(confirm, damaged)).statusCode).toBe(409);
    expect((await send({ ...confirm, password: "invalid" })).statusCode).toBe(401);
    expect(db.select().from(groups).get()?.name).toBe("Nouveau");
    db.update(adminMfa).set({ lastStep: 10 }).run();
    db.delete(userDelegations).run();
    db.delete(scenarios).run();
    db.delete(enrollments).run();
    db.delete(trash).run();
    db.delete(trainings).run();
    db.update(sessions).set({ training: null, trainingFiles: null }).run();
    db.$client
      .prepare("UPDATE users SET active=0, password_hash='disabled' WHERE id=?")
      .run(w.coach.id);
    const restored = await send(confirm);
    expect(restored.statusCode, restored.body).toBe(200);
    expect(
      db.$client.prepare("SELECT active,password_hash FROM users WHERE id=?").get(w.coach.id),
    ).toEqual({ active: 0, password_hash: "disabled" });
    expect(db.select().from(enrollments).get()).toEqual({ ...linked, days: null });
    expect(
      db
        .select()
        .from(swimmers)
        .all()
        .find((s) => s.id === swimmerId)?.emergency,
    ).toEqual({ name: "Anne, mère", phone: "06 00 00 00 01" });
    expect(db.select().from(trash).get()?.targetId).toBe(discarded);
    expect(db.select().from(trainings).get()).toEqual(training);
    expect(db.select().from(trainingFiles).get()).toEqual(document);
    expect(db.select().from(sessions).get()).toMatchObject({
      training: "8 × 50 m dos",
      trainingFiles: shown,
    });
    expect(db.select().from(planRevisions).get()).toEqual({ ...meta, scenarioId });
    expect(db.select().from(userDelegations).all()).toEqual([]);
    expect(db.select().from(adminMfa).get()?.lastStep).toBe(10);
    expect(db.select().from(groups).get()?.name).toBe("Poissons");
    expect(readFileSync(join(dir, "presences.csv"), "utf8")).toBe("old");
    expect((await get(app, "/club/identity")).json().name).toBe(defaultClub.name);
    expect((await get(app, "/api/admin/groups", admin)).statusCode).toBe(401);
    expect((await get(app, "/api/auth/me", coach)).statusCode).toBe(401);
    expect(
      db
        .select()
        .from(users)
        .all()
        .find((u) => u.id === late.id)?.active,
    ).toBe(true);
    expect(
      db
        .select()
        .from(auditLog)
        .all()
        .map((l) => l.action),
    ).toEqual(expect.arrayContaining(["backup.download", "backup.restore", "group.update"]));
    const folder = join(root, "backups", readdirSync(join(root, "backups"))[0]!);
    await verifyRecovery(folder);
    expect(
      readFileSync(join(folder, "data", "archives", "2025-2026", "presences.csv"), "utf8"),
    ).toBe("new");
  } finally {
    await w.app.close();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
}, 20000);

it.each(["local", "pc"])(
  "refuses incompatible settings during %s preview without replacing the live data",
  async (source) => {
    const root = mkdtempSync(join(tmpdir(), "aq-invalid-preview-"));
    vi.stubEnv("DATA_DIR", root);
    vi.stubEnv("BACKUP_TARGETS", "{}");
    const w = await adminWorld();
    try {
      const { app, db, adminCookie: admin } = w;
      db.insert(watchSettings)
        .values({ id: 1, revision: uuidv7(), payload: JSON.stringify({ name: "Confidentiel" }) })
        .run();
      const passphrase = "phrase de copie de test uniquement";
      const local = source === "local";
      const file = local
        ? await post(app, "/api/admin/backup-schedule/run", {}, admin)
        : await post(app, "/api/admin/backup-pc", { password: PASSWORD, passphrase }, admin);
      expect(file.statusCode).toBe(200);
      db.delete(watchSettings).run();
      db.update(groups).set({ name: "Équipe actuelle" }).run();
      const preview = local
        ? await post(
            app,
            "/api/admin/restore-local",
            {
              action: "preview",
              folder: (await get(app, "/api/admin/backup-local", admin)).json().folders[0],
            },
            admin,
          )
        : await app.inject({
            method: "POST",
            url: "/api/admin/restore-pc",
            payload: Buffer.concat([
              Buffer.from(JSON.stringify({ action: "preview", passphrase }) + "\n"),
              file.rawPayload,
            ]),
            headers: {
              cookie: admin,
              "x-requested-with": "test",
              "content-type": "application/x-aquapresence",
            },
          });
      expect(preview.statusCode, preview.body).toBe(400);
      expect(preview.body).toContain("Assiduité");
      expect(preview.body).not.toContain("Confidentiel");
      expect(preview.json().token).toBeUndefined();
      expect(db.select().from(groups).get()?.name).toBe("Équipe actuelle");
      expect(db.select().from(watchSettings).all()).toHaveLength(0);
      expect((await get(app, "/api/admin/groups", admin)).statusCode).toBe(200);
    } finally {
      await w.app.close();
      w.db.$client.close();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  },
  20000,
);

it("restores a local server backup only after preview and rejects a different directory", async () => {
  const root = mkdtempSync(join(tmpdir(), "aq-local-"));
  vi.stubEnv("DATA_DIR", root);
  vi.stubEnv("BACKUP_TARGETS", "{}");
  const w = await adminWorld();
  try {
    const { db, app, adminCookie: admin, coachCookie: coach } = w;
    const url = "/api/admin/restore-local";
    const list = "/api/admin/backup-local";
    expect((await post(app, "/api/admin/backup-schedule/run", {}, admin)).statusCode).toBe(200);
    expect((await get(app, list, coach)).statusCode).toBe(403);
    const folder = (await get(app, list, admin)).json().folders[0];
    expect(folder).toMatch(/^complet_manuel_/);
    expect(
      (await post(app, url, { action: "preview", folder: "../archives" }, admin)).statusCode,
    ).toBe(400);
    db.update(groups).set({ name: "Changé" }).run();
    const check = await post(app, url, { action: "preview", folder }, admin);
    expect(check.statusCode, check.body).toBe(200);
    expect(db.select().from(groups).get()?.name).toBe("Changé");
    const restore = await post(
      app,
      url,
      {
        action: "restore",
        folder,
        confirm: "RESTAURER",
        token: check.json().token,
        password: PASSWORD,
      },
      admin,
    );
    expect(restore.statusCode, restore.body).toBe(200);
    expect(db.select().from(groups).get()?.name).toBe("Poissons");
  } finally {
    await w.app.close();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
}, 20000);

it.each([
  "2.41",
  "2.38",
  "2.37",
  "2.36",
  "2.34",
  "2.31",
  "2.30",
  "2.29",
  "2.19",
  "2.18",
  "2.17",
  "2.16",
  "2.15",
  "2.14",
  "2.13",
  "2.12",
  "2.11",
  "2.10",
  "2.9",
  "2.8",
  "2.7",
  "2.6",
  "2.5",
  "2.4",
  "2.3",
  "2.2",
])(
  "previews a portable copy using the %s table layout",
  async (version) => {
    const root = mkdtempSync(join(tmpdir(), "aq-prior-"));
    vi.stubEnv("DATA_DIR", root);
    const before = await adminWorld(),
      after = await adminWorld();
    try {
      const sql = before.db.$client;
      if (sql.name !== ":memory:") throw Error("Expected an isolated database");

      const minor = Number(version.split(".")[1]);
      before.addSession(0);
      const at = new Date().toISOString();
      before.db
        .insert(swimmers)
        .values({
          id: uuidv7(),
          groupId: before.groupId,
          firstName: "Exemple",
          lastName: "Ancien",
          createdAt: at,
          updatedAt: at,
        })
        .run();
      sql.exec("ALTER TABLE swimmers DROP COLUMN away;");
      if (minor < 39) sql.exec("ALTER TABLE sessions DROP COLUMN training_files;");
      if (minor < 38) sql.exec("DROP TABLE trials; DROP TABLE training_files;");
      if (minor < 37) sql.exec("ALTER TABLE enrollments DROP COLUMN days;");
      if (minor < 35) sql.exec("DROP TABLE lane_plan;");
      if (minor < 32) sql.exec("ALTER TABLE swimmers DROP COLUMN emergency;");
      if (minor < 31) sql.exec("DROP TABLE member_files;");
      if (minor < 30) sql.exec("DROP TABLE trainings; ALTER TABLE sessions DROP COLUMN training;");
      if (minor < 20) sql.exec("DROP TABLE sync_contacts;");
      if (minor < 19)
        sql.exec(
          "DROP TABLE maintenance_log; DROP TABLE login_throttle; DROP TABLE device_push; DROP TABLE device_locks;",
        );
      if (minor < 16) sql.exec("DROP TABLE calendar_feeds;");
      if (minor < 15)
        sql.exec("DROP TABLE report_jobs; DROP TABLE report_budgets; DROP TABLE report_settings;");
      if (minor < 13) sql.exec("DROP TABLE timesheets;");
      if (minor < 14) sql.exec("DROP TABLE watch_contacts; DROP TABLE watch_settings;");
      if (minor < 12) sql.exec("DROP TABLE camps;");
      if (minor < 11) sql.exec("DROP TABLE coach_hours;");
      if (minor < 10) sql.exec("DROP TABLE supervision_policy;");
      if (minor < 9) sql.exec("DROP TABLE venue_directory;");
      if (minor < 8) sql.exec("DROP TABLE season_intakes;");
      if (minor < 7) sql.exec("DROP TABLE admissions; DROP TABLE capacity_rules;");
      if (minor < 6) sql.exec("DROP TABLE trash; DROP TABLE trash_policy;");
      if (minor < 5) sql.exec("DROP TABLE enrollments");
      if (minor < 4)
        sql.exec(
          "DROP TABLE plan_members; DROP TABLE plan_publications; DROP TABLE plan_revisions; DROP TABLE plan_scenarios;",
        );
      if (version === "2.2")
        sql.exec(
          "DROP TABLE substitutions; DROP TABLE coach_absences; DROP TABLE user_delegations;",
        );
      const passphrase = "phrase de copie de test uniquement";
      const copy = await post(
        before.app,
        "/api/admin/backup-pc",
        { password: PASSWORD, passphrase },
        before.adminCookie,
      );
      expect(copy.statusCode).toBe(200);
      const response = await after.app.inject({
        method: "POST",
        url: "/api/admin/restore-pc",
        payload: Buffer.concat([
          Buffer.from(JSON.stringify({ action: "preview", passphrase }) + "\n"),
          copy.rawPayload,
        ]),
        headers: {
          cookie: after.adminCookie,
          "x-requested-with": "test",
          "content-type": "application/x-aquapresence",
        },
      });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toMatchObject({ groups: 1, sessions: 1, swimmers: 1 });
    } finally {
      await before.app.close();
      await after.app.close();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  },
  20000,
);

it("restores an encrypted external copy from the interface, only with its key", async () => {
  const base = mkdtempSync(join(realpathSync.native(tmpdir()), "aq-sealed-"));
  const root = join(base, "data"),
    nas = join(base, "nas"),
    key = join(base, "backup.key");
  mkdirSync(root);
  mkdirSync(nas);
  writeFileSync(key, "c3".repeat(32));
  vi.stubEnv("DATA_DIR", root);
  vi.stubEnv("BACKUP_TARGETS", JSON.stringify({ nas }));
  vi.stubEnv("BACKUP_KEY_FILE", key);
  const w = await adminWorld();
  try {
    const { db, app, adminCookie: admin } = w;
    savePolicy({ frequency: "daily", time: "03:00", weekday: 1, keepDays: 7, targets: ["nas"] });
    expect((await post(app, "/api/admin/backup-schedule/run", {}, admin)).statusCode).toBe(200);
    const folder = readdirSync(nas)[0]!;
    // The server was lost: only the external copy is left.
    rmSync(join(root, "backups", folder), { recursive: true });
    cpSync(join(nas, folder), join(root, "backups", folder), { recursive: true });
    db.update(groups).set({ name: "Changé" }).run();
    const url = "/api/admin/restore-local";
    vi.stubEnv("BACKUP_KEY_FILE", "");
    const refused = await post(app, url, { action: "preview", folder }, admin);
    expect(refused.statusCode).toBe(409);
    expect(refused.body).toContain("BACKUP_KEY_FILE");
    vi.stubEnv("BACKUP_KEY_FILE", key);
    const check = await post(app, url, { action: "preview", folder }, admin);
    expect(check.statusCode, check.body).toBe(200);
    const token = check.json().token;
    const restore = await post(
      app,
      url,
      { action: "restore", folder, confirm: "RESTAURER", token, password: PASSWORD },
      admin,
    );
    expect(restore.statusCode, restore.body).toBe(200);
    expect(db.select().from(groups).get()?.name).toBe("Poissons");
  } finally {
    await w.app.close();
    w.db.$client.close();
    vi.unstubAllEnvs();
    rmSync(base, { recursive: true, force: true });
  }
}, 20000);

it("accepts copies of the running version and earlier ones, not of a later one", () => {
  for (const version of ["2.0.0", "2.9.3", "2.20.4", "2.21.0", "2.21.7"])
    expect(restorableVersion(version, "2.21.0"), version).toBe(true);
  for (const version of ["1.4.0", "3.0.0", "2.22.0", "2.21", "2.21.0-x", ""])
    expect(restorableVersion(version, "2.21.0"), version).toBe(false);
});

it("a mere sign of activity never spoils a copy in progress", async () => {
  const w = await adminWorld();
  try {
    const seen = () => w.db.$client.prepare("SELECT max(last_seen_at) FROM auth_sessions").pluck();
    const ping = () => post(w.app, "/api/auth/activity", {}, w.adminCookie);
    const before = seen().get();
    await withBackupLock(w.db, async () => {
      expect((await ping()).statusCode).toBe(204);
      expect(seen().get()).toBe(before);
    });
    await ping();
    expect(seen().get()).not.toBe(before);
  } finally {
    await w.app.close();
  }
});
