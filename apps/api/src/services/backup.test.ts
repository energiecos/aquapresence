import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { migrateDb, openDb } from "../db/index.js";
import { createSession } from "./auth.js";
import { users } from "../db/schema.js";
import { runBackup, runNightly } from "./backup.js";
import { assertFreeSpace, createRecovery, restoreRecovery, verifyRecovery } from "./recovery.js";

describe("nightly backup", () => {
  const root = mkdtempSync(join(tmpdir(), "bak-"));
  const db = openDb(join(root, "live.db"));
  migrateDb(db);
  const dir = join(root, "backups");
  const at = (s: string) => new Date(s);

  it("waits for 03:00 Paris, writes a readable snapshot once a day, prunes after 14 days", () => {
    // 01:30 Paris (23:30 UTC the day before): not due yet
    expect(runBackup(db, at("2026-12-16T23:30:00Z"), dir)).toBeNull();
    expect(readdirSync(dir)).toEqual([]);

    mkdirSyncFiles(dir, ["aquapresence_2026-12-02.db", "aquapresence_2026-12-03.db", "notes.txt"]);
    db.insert(users)
      .values({
        id: "test",
        username: "test",
        passwordHash: "test",
        displayName: "Test",
        role: "coach",
        active: true,
        mustChangePassword: false,
        createdAt: at("2026-01-01").toISOString(),
        updatedAt: at("2026-01-01").toISOString(),
      })
      .run();
    createSession(db, "test");
    db.$client.exec("INSERT INTO calendar_feeds VALUES ('test','test','2026')");
    const file = runBackup(db, at("2026-12-17T04:00:00Z"), dir); // 05:00 Paris
    expect(file).toBe(join(dir, "aquapresence_2026-12-17.db"));
    expect(runBackup(db, at("2026-12-17T10:00:00Z"), dir)).toBeNull(); // already done today

    // 12-02 is 15 days old: gone; 12-03 is exactly 14 days old: kept; unrelated files untouched
    expect(readdirSync(dir).sort()).toEqual([
      "aquapresence_2026-12-03.db",
      "aquapresence_2026-12-17.db",
      "notes.txt",
    ]);

    const copy = new Database(file!, { readonly: true });
    expect(copy.prepare("select count(*) as n from seasons").get()).toEqual({ n: 0 });
    expect(copy.prepare("select count(*) as n from auth_sessions").get()).toEqual({ n: 0 });
    expect(copy.prepare("select count(*) as n from calendar_feeds").get()).toEqual({ n: 0 });
    expect(db.$client.prepare("select count(*) as n from calendar_feeds").get()).toEqual({ n: 1 });
    expect(db.$client.prepare("select count(*) as n from auth_sessions").get()).toEqual({ n: 1 });
    copy.close();
  });

  it("publishes and restores complete backups, detects corruption and protects manual copies", async () => {
    const root = mkdtempSync(join(tmpdir(), "aq-full-"));
    const db = openDb(join(root, "live.db"));
    migrateDb(db);
    db.$client.exec(
      "INSERT INTO users (id, username, display_name, password_hash, role, created_at, updated_at) VALUES ('user','user','User','test','coach','2026','2026')",
    );
    createSession(db, "user");
    const backups = join(root, "backups");
    const archives = join(root, "archives");
    mkdirSync(join(archives, "2026"), { recursive: true });
    mkdirSync(join(archives, ".pending-export"));
    writeFileSync(join(archives, "2026", "club.xlsx"), "archive");
    writeFileSync(join(archives, ".pending-export", "temp.csv"), "partial");
    const time = at("2026-12-17T04:00:00Z");
    expect(await runNightly(db, at("2026-12-17T00:00:00Z"), root)).toBeNull();
    const folder = await runNightly(db, time, root);
    expect(folder).toBe(join(backups, "complet_2026-12-17"));
    expect(await runNightly(db, time, root)).toBeNull();
    const source = join(root, "app.tar.gz");
    writeFileSync(source, "application");
    const manual = join(backups, "complet_manuel_test");
    await createRecovery(join(backups, "aquapresence_2026-12-17.db"), archives, manual, source);
    expect((await verifyRecovery(manual)).files).toEqual([
      "data/aquapresence.db",
      "data/archives/2026/club.xlsx",
      "application.tar.gz",
    ]);
    const dest = join(root, "restored");
    await restoreRecovery(manual, dest);
    expect(readFileSync(join(dest, "archives/2026/club.xlsx"), "utf8")).toBe("archive");
    const copy = new Database(join(dest, "aquapresence.db"), { readonly: true });
    expect(copy.prepare("SELECT count(*) FROM users").pluck().get()).toBe(1);
    expect(copy.prepare("SELECT count(*) FROM auth_sessions").pluck().get()).toBe(0);
    copy.close();
    await expect(restoreRecovery(manual, dest)).rejects.toThrow("EEXIST");
    await runNightly(db, at("2027-01-01T04:00:00Z"), root);
    expect(readdirSync(backups)).not.toContain("complet_2026-12-17");
    expect(readdirSync(backups)).toContain("complet_manuel_test");
    writeFileSync(join(manual, "data/archives/2026/club.xlsx"), "corrupt");
    await expect(restoreRecovery(manual, join(root, "bad"))).rejects.toThrow("SHA-256");
    expect(readdirSync(root)).not.toContain("bad");
    db.$client.close();
  });
});

function mkdirSyncFiles(dir: string, names: string[]) {
  for (const n of names) writeFileSync(join(dir, n), "");
}

describe("free space before a recovery copy", () => {
  it("refuses a copy that would fill the target and says how much is missing", async () => {
    await expect(assertFreeSpace(tmpdir(), 0)).resolves.toBeUndefined();
    await expect(assertFreeSpace(tmpdir(), 2 ** 60)).rejects.toMatchObject({
      space: expect.stringMatching(/^Espace insuffisant : \d+ Mio libres, \d+ Mio nécessaires/),
    });
  });
});
