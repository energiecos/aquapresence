import { afterEach, expect, it, vi } from "vitest";
import {
  realpathSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authSessions } from "../db/schema.js";
import { adminWorld, get, memDb, post, patch } from "../test-utils.js";
import { dueSlot, savePolicy, settings } from "./backupPolicy.js";
import { purgeWorkFolders, runManual, runNightly } from "./backup.js";
import { restoreRecovery, verifyRecovery } from "./recovery.js";
import { withBackupLock } from "./backupLock.js";

const policy = {
  frequency: "daily" as const,
  time: "04:15",
  weekday: 1,
  keepDays: 7,
  targets: ["nas", "vps"],
};
const roots: string[] = [];
function storage() {
  // Windows may expose TEMP as an 8.3 alias. Exercise the same canonical paths as mounted targets.
  const base = mkdtempSync(join(realpathSync.native(tmpdir()), "aq-policy-"));
  roots.push(base);
  const root = join(base, "data"),
    nas = join(base, "nas"),
    vps = join(base, "vps");
  mkdirSync(root);
  mkdirSync(nas);
  vi.stubEnv("DATA_DIR", root);
  vi.stubEnv("BACKUP_TARGETS", JSON.stringify({ nas, vps }));
  return { root, nas, vps };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true });
});

it("uses the Paris calendar across midnight, Sundays and clock changes", () => {
  const now = new Date("2026-12-17T00:00:00Z");
  expect(dueSlot({ ...policy, frequency: "6h" }, now).name).toBe("2026-12-16_22-15");
  expect(dueSlot({ ...policy, frequency: "12h" }, now).name).toBe("2026-12-16_16-15");
  expect(dueSlot({ ...policy, frequency: "weekly" }, now).name).toBe("2026-12-14");
  const autumn = { ...policy, time: "02:30" };
  expect(dueSlot(autumn, new Date("2026-10-25T00:40:00Z"))).toEqual(
    dueSlot(autumn, new Date("2026-10-25T01:40:00Z")),
  );
  expect(dueSlot(autumn, new Date("2026-03-29T01:00:00Z")).key).toBe("2026-03-29T02:30");
});

it("publishes independently, retries only failed mounts, rotates and protects manual recovery sets", async () => {
  const { root, nas, vps } = storage();
  const db = memDb();
  const now = new Date("2026-12-17T03:15:00Z");
  savePolicy({ ...policy, frequency: "6h", keepDays: 1 }, root, now);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await runNightly(db, new Date("2026-12-17T03:14:00Z"), root);
    // No publication before the first configured window.
    const name = "complet_2026-12-17_04-15";
    expect(readdirSync(nas)).not.toContain(name);
    await runNightly(db, now, root);
    const first = join(nas, name);
    await verifyRecovery(first);
    const original = readFileSync(join(first, "manifest.json"), "utf8");
    expect(settings().destinations.find((d) => d.id === "vps")?.status?.error).toBeTruthy();
    expect(errors).toHaveBeenCalled();
    mkdirSync(vps);
    await runNightly(db, new Date("2026-12-17T03:30:00Z"), root);
    expect(settings().destinations.find((d) => d.id === "vps")?.status?.error).toBeUndefined();
    expect(readFileSync(join(first, "manifest.json"), "utf8")).toBe(original);
    await verifyRecovery(join(vps, name));
    await runNightly(db, new Date("2026-12-17T09:15:00Z"), root);
    expect(readdirSync(nas)).toContain("complet_2026-12-17_10-15");
    mkdirSync(join(nas, "complet_manuel_test"));
    await runNightly(db, new Date("2026-12-19T03:15:00Z"), root);
    expect(readdirSync(nas)).toEqual(["complet_2026-12-19_04-15", "complet_manuel_test"]);
    expect(readdirSync(vps)).toEqual(["complet_2026-12-19_04-15"]);
  } finally {
    db.$client.close();
  }
});

it("restricts the API to administrators and to registered destinations, shares the restoration lock", async () => {
  const { root, nas, vps } = storage();
  mkdirSync(vps);
  const { app, db, adminCookie: admin, coachCookie: coach } = await adminWorld();
  const url = "/api/admin/backup-schedule";
  try {
    expect((await get(app, url, coach)).statusCode).toBe(403);
    expect((await patch(app, url, policy, coach)).statusCode).toBe(403);
    expect((await post(app, url + "/run", {}, coach)).statusCode).toBe(403);
    expect((await get(app, url, admin)).body).not.toContain(root);
    for (const targets of [["../data"], ["other"], ["local"], ["nas", "nas"]]) {
      expect((await patch(app, url, { ...policy, targets }, admin)).statusCode).toBe(400);
    }
    expect(
      (await patch(app, url, { ...policy, keepDays: 1, frequency: "weekly" }, admin)).statusCode,
    ).toBe(400);
    expect((await patch(app, url, policy, admin)).statusCode).toBe(200);
    expect(settings().policy).toEqual(policy);
    db.update(authSessions)
      .set({ createdAt: new Date(Date.now() - 6 * 60_000).toISOString() })
      .run();
    expect((await patch(app, url, { ...policy, targets: [] }, admin)).statusCode).toBe(403);
    expect(settings().policy).toEqual(policy);
    await withBackupLock(db, async () => {
      expect((await post(app, url + "/run", {}, admin)).statusCode).toBe(409);
    });
    const r = await post(app, url + "/run", {}, admin);
    expect(r.statusCode, r.body).toBe(200);
    const check = "/api/admin/supervision/check";
    expect((await post(app, check, { id: "nas" }, coach)).statusCode).toBe(403);
    expect((await post(app, check, { id: "../data" }, admin)).statusCode).toBe(400);
    const verified = await post(app, check, { id: "nas" }, admin);
    expect(verified.body).not.toContain(root);
    expect(verified.json().ok).toBe(true);
    expect(verified.json().bytes).toBeGreaterThan(0);
    const name = readdirSync(nas)[0];
    expect(name).toMatch(/^complet_manuel_/);
    for (const dir of [join(root, "backups"), nas, vps]) await verifyRecovery(join(dir, name));
    vi.stubEnv("BACKUP_TARGETS", JSON.stringify({ nas: join(root, "archives") }));
    expect((await post(app, check, { id: "vps" }, admin)).json()).toMatchObject({
      ok: false,
      bytes: null,
    });
    expect((await get(app, "/api/signals", admin)).json().backup).toBeTruthy();
    expect((await get(app, "/api/signals", coach)).json()).not.toHaveProperty("backup");
    expect(settings().configurationError).toBe(true);
    expect(settings().destinations.find((d) => d.id === "nas")?.available).toBe(false);
  } finally {
    await app.close();
    db.$client.close();
  }
});

it("catches up a weekly deadline after downtime without taking duplicate snapshots", async () => {
  const { root } = storage();
  const db = memDb();
  try {
    savePolicy(
      { ...policy, targets: [], frequency: "weekly" },
      root,
      new Date("2026-12-17T09:00:00Z"),
    );
    expect(await runNightly(db, new Date("2026-12-20T14:00:00Z"), root)).toBeNull();
    const folder = await runNightly(db, new Date("2026-12-22T15:00:00Z"), root);
    expect(folder).toBe(join(root, "backups", "complet_2026-12-21"));
    expect(await runNightly(db, new Date("2026-12-27T15:00:00Z"), root)).toBeNull();
  } finally {
    db.$client.close();
  }
});

it("flags a missed automatic slot even after a manual copy, with one hour of grace", async () => {
  const { root } = storage();
  const db = memDb();
  const local = (iso: string) =>
    settings(root, new Date(iso)).destinations.find((d) => d.id === "local");
  try {
    savePolicy({ ...policy, targets: [] }, root, new Date("2026-12-17T02:00:00Z"));
    expect(local("2026-12-17T02:01:00Z")?.overdue).toBe(false);
    expect(local("2026-12-17T04:14:59Z")?.overdue).toBe(false);
    expect(local("2026-12-17T04:15:00Z")?.overdue).toBe(true);
    await runManual(db, new Date("2026-12-17T04:16:00Z"), root);
    expect(local("2026-12-17T04:17:00Z")?.overdue).toBe(true);
    await runNightly(db, new Date("2026-12-17T04:18:00Z"), root);
    expect(local("2026-12-17T04:19:00Z")?.overdue).toBe(false);
    expect(local("2026-12-18T04:16:00Z")?.overdue).toBe(true);
    savePolicy({ ...policy, time: "18:00", targets: [] }, root, new Date("2026-12-18T04:17:00Z"));
    expect(local("2026-12-18T04:18:00Z")?.overdue).toBe(false);
  } finally {
    db.$client.close();
  }
});

it("encrypts external copies only, restores them with the key and never falls back to clear text", async () => {
  const { root, nas } = storage();
  const db = memDb();
  db.$client.exec(
    "INSERT INTO users (id, username, display_name, password_hash, role, created_at, updated_at) VALUES ('user','user','Nom-Confidentiel','test','coach','2026','2026')",
  );
  mkdirSync(join(root, "archives", "2026"), { recursive: true });
  writeFileSync(join(root, "archives", "2026", "club.csv"), "Nageur-Confidentiel");
  writeFileSync(join(root, "archives", "2026", "vide.csv"), "");
  const keys = mkdtempSync(join(realpathSync.native(tmpdir()), "aq-key-"));
  roots.push(keys);
  const keyFile = join(keys, "backup.key");
  vi.stubEnv("BACKUP_KEY_FILE", keyFile);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const status = () => settings(root).destinations.find((d) => d.id === "nas")?.status;
  savePolicy({ ...policy, targets: ["nas"] }, root, new Date("2026-12-17T02:00:00Z"));
  try {
    // Configured but missing key: local copy only, nothing readable leaves the server.
    await runManual(db, new Date("2026-12-17T04:00:00Z"), root);
    expect(readdirSync(nas)).toEqual([]);
    expect(status()?.error).toContain("BACKUP_KEY_FILE");
    expect(settings(root).encryption).toBe("error");
    expect(readdirSync(join(root, "backups"))).toHaveLength(1);

    writeFileSync(keyFile, "a1".repeat(32) + "\n");
    await runManual(db, new Date("2026-12-17T05:00:00Z"), root);
    expect(status()).toMatchObject({ encrypted: true });
    expect(status()?.error).toBeUndefined();
    const name = readdirSync(nas)[0]!;
    const folder = join(nas, name);
    const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) =>
      f.isFile(),
    );
    expect(files.map((f) => f.name).sort()).toEqual([
      "aquapresence.db",
      "club.csv",
      "manifest.enc",
      "manifest.json",
      "vide.csv",
    ]);
    for (const f of files) {
      const bytes = readFileSync(join(f.parentPath, f.name));
      expect(bytes.includes("Confidentiel"), f.name).toBe(false);
      expect(bytes.includes("SQLite format"), f.name).toBe(false);
    }
    expect((await verifyRecovery(join(root, "backups", name))).encrypted).toBe(false);
    expect((await verifyRecovery(folder)).encrypted).toBe(true);
    const dest = join(root, "restored");
    await restoreRecovery(folder, dest);
    expect(readFileSync(join(dest, "archives/2026/club.csv"), "utf8")).toBe("Nageur-Confidentiel");
    expect(readFileSync(join(dest, "archives/2026/vide.csv"), "utf8")).toBe("");
    expect(readFileSync(join(dest, "aquapresence.db")).includes("Nom-Confidentiel")).toBe(true);

    // Another key, a removed file, swapped files and a flipped byte are all refused.
    writeFileSync(keyFile, "b2".repeat(32));
    await expect(verifyRecovery(folder)).rejects.toThrow("autre clé");
    writeFileSync(keyFile, "a1".repeat(32));
    const csv = join(folder, "data/archives/2026/club.csv");
    const empty = join(folder, "data/archives/2026/vide.csv");
    const saved = readFileSync(csv);
    rmSync(csv);
    await expect(verifyRecovery(folder)).rejects.toThrow("incomplète");
    writeFileSync(csv, readFileSync(empty));
    await expect(verifyRecovery(folder)).rejects.toThrow();
    const flipped = Buffer.from(saved);
    flipped[15]! ^= 1;
    writeFileSync(csv, flipped);
    await expect(restoreRecovery(folder, join(root, "bad"))).rejects.toThrow();
    expect(readdirSync(root)).not.toContain("bad");
    writeFileSync(csv, saved);
    await verifyRecovery(folder);
    // Decrypted working files never stay behind.
    expect(readdirSync(root).filter((f) => f.startsWith(".verify-"))).toEqual([]);

    // A crashed check is cleaned the next day, a running one is left alone.
    mkdirSync(join(root, ".verify-Ab12Cd"));
    purgeWorkFolders(root);
    expect(readdirSync(root)).toContain(".verify-Ab12Cd");
    purgeWorkFolders(root, Date.now() + 2 * 86400000);
    expect(readdirSync(root)).not.toContain(".verify-Ab12Cd");
    expect(readdirSync(root)).toContain("archives");

    // Rotation still works on encrypted automatic copies.
    await runNightly(db, new Date("2026-12-17T05:30:00Z"), root);
    expect(readdirSync(nas)).toContain("complet_2026-12-17");
    await runNightly(db, new Date("2027-01-10T05:30:00Z"), root);
    expect(readdirSync(nas)).not.toContain("complet_2026-12-17");
    expect(readdirSync(nas)).toContain(name);
  } finally {
    db.$client.close();
  }
});
