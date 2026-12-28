// Exercise the compiled application with an empty database. No external ports or club data.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

import { migrateDb, openDb } from "../apps/api/dist/db/index.js";
import { initializeAccounts } from "../apps/api/dist/services/auth.js";

const dir = mkdtempSync(join(tmpdir(), "aq-test-"));
const path = join(dir, "fresh.db");
const secretFile = join(dir, "initial.txt");
const secret = () => randomBytes(32).toString("base64url");
const initial = secret();
const changed = secret();
const headers = { "x-requested-with": "aquapresence" };
process.env.NODE_ENV = "production";
const { buildApp } = await import("../apps/api/dist/app.js");
process.env.DATA_DIR = dir;
process.env.DATABASE_PATH = path;
const db = openDb(path);
let restored, server;
try {
  migrateDb(db);
  await assert.rejects(initializeAccounts(db, { NODE_ENV: "production" }), /administrateur actif/);
  writeFileSync(secretFile, initial + "\n", { mode: 0o600 });
  await initializeAccounts(db, {
    NODE_ENV: "production",
    ADMIN_INITIAL_USERNAME: "admin",
    ADMIN_INITIAL_PASSWORD_FILE: secretFile,
  });
  server = buildApp(db, resolve("apps/web/dist"));
  const home = await server.inject({ method: "GET", url: "/admin/groupes" });
  assert.equal(home.statusCode, 200);
  assert.equal(home.headers["strict-transport-security"], "max-age=15552000");
  assert.equal(home.headers["cross-origin-opener-policy"], "same-origin");
  assert.match(home.body, /id="root"/);
  assert.match(home.headers["content-security-policy"], /frame-ancestors 'none'/);
  const post = (url, payload, cookie) =>
    server.inject({
      method: "POST",
      url,
      payload,
      headers: { ...headers, ...(cookie ? { cookie } : {}) },
    });
  const login = await post("/api/auth/login", { username: "admin", password: initial });
  assert.equal(login.statusCode, 200);
  assert.equal(login.json().user.mustChangePassword, true);
  assert.equal(login.headers["cache-control"], "no-store");
  const token = (res) => {
    const cookie = res.cookies.find((c) => c.name === "__Host-aq_session");
    assert.ok(cookie?.httpOnly && cookie.secure);
    return cookie.name + "=" + cookie.value;
  };
  const cookie = token(login);
  const updated = await post(
    "/api/auth/change-password",
    { currentPassword: initial, newPassword: changed },
    cookie,
  );
  assert.equal(updated.statusCode, 200);
  assert.notEqual(token(updated), cookie);
  const season = await post(
    "/api/admin/seasons",
    { label: "Essai", startDate: "2026-09-01", endDate: "2027-08-31" },
    token(updated),
  );
  assert.ok([200, 201].includes(season.statusCode));
  execFileSync(process.execPath, ["--conditions=compiled", "apps/api/dist/backup.js"], {
    stdio: "pipe",
  });
  const folder = join(dir, "backups");
  restored = openDb(
    join(
      folder,
      readdirSync(folder).find((name) => name.startsWith("manuel_")),
    ),
  );
  migrateDb(restored);
  await initializeAccounts(restored, { NODE_ENV: "production" });
  assert.equal(restored.$client.prepare("SELECT label FROM seasons").get().label, "Essai");
  assert.equal(restored.$client.prepare("SELECT count(*) AS n FROM auth_sessions").get().n, 0);
  assert.equal(restored.$client.pragma("integrity_check", { simple: true }), "ok");
  const checkVolume = (database) =>
    spawnSync(
      process.execPath,
      ["--conditions=compiled", "apps/api/dist/check-storage.js", "--upgrade"],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          DATABASE_PATH: database,
          BACKUP_TARGETS: "{}",
          ADMIN_INITIAL_PASSWORD_FILE: "",
          MFA_KEY_FILE: "",
        },
      },
    );
  const empty = checkVolume(join(dir, "missing.db"));
  assert.equal(empty.status, 1);
  assert.match(empty.stdout, /base existante/);
  assert.ok(!readdirSync(dir).includes("missing.db"));
  const volume = checkVolume(path);
  assert.equal(volume.status, process.getuid?.() === 0 ? 1 : 0, volume.stderr + volume.stdout);
  assert.match(volume.stdout, /\[OK\] Fichier SQLite/);
  assert.ok(!volume.stdout.includes(dir));
  console.log(
    "Contrôle réussi. Installation, administrateur, cookie sécurisé, saison, sauvegarde, restauration et diagnostic du volume.",
  );
} finally {
  await server?.close();
  db.$client.close();
  restored?.$client.close();
  rmSync(dir, { recursive: true, force: true });
}
