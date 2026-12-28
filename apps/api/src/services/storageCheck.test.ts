import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { savePolicy } from "./backupPolicy.js";
import { checkStorage } from "./storageCheck.js";

let dir: string, root: string, db: string, secret: string;
beforeEach(() => {
  dir = mkdtempSync(join(realpathSync.native(tmpdir()), "aq-storage-"));
  root = join(dir, "data");
  mkdirSync(root);
  db = join(root, "test.db");
  secret = join(dir, "initial.txt");
  vi.stubEnv("DATA_DIR", root);
  vi.stubEnv("DATABASE_PATH", db);
  vi.stubEnv("ADMIN_INITIAL_PASSWORD_FILE", secret);
  vi.stubEnv("MFA_KEY_FILE", "");
  vi.stubEnv("BACKUP_TARGETS", "{}");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
it("detects an absent volume on upgrade even if the initial password file is mounted", async () => {
  writeFileSync(secret, "Test-only-content");
  const checks = await checkStorage(true);
  expect(checks.some((r) => r.level === "ERREUR" && r.message.includes("base existante"))).toBe(
    true,
  );
  const install = await checkStorage();
  expect(install.some((r) => r.level === "OK" && r.message.includes("mot de passe initial"))).toBe(
    true,
  );
  expect(JSON.stringify(install)).not.toContain("Test-only-content");
  expect(JSON.stringify(install)).not.toContain("aq-storage-");
  expect(readdirSync(root)).toEqual([]);
});
it("reports a directory in place of a secret and an inaccessible external key", async () => {
  mkdirSync(secret);
  vi.stubEnv("MFA_KEY_FILE", join(dir, "absent.key"));
  vi.stubEnv("BACKUP_KEY_FILE", join(dir, "absent-backup.key"));
  const errors = (await checkStorage())
    .filter((r) => r.level === "ERREUR")
    .map((r) => r.message)
    .join(" ");
  expect(errors).toContain("type inattendu");
  expect(errors).toContain("clé MFA");
  expect(errors).toContain("copies externes");
  expect(errors).not.toContain("absent");
  expect(readdirSync(root)).toEqual([]);
});
it("checks configured backup mounts without creating folders or opening SQLite", async () => {
  const nas = join(dir, "nas");
  vi.stubEnv("BACKUP_TARGETS", JSON.stringify({ nas }));
  writeFileSync(db, "Test-only-content");
  savePolicy(
    { frequency: "daily", time: "04:00", weekday: 1, keepDays: 7, targets: ["nas"] },
    root,
  );
  expect(
    (await checkStorage(true)).some((c) => c.level === "ERREUR" && c.message.includes("nas")),
  ).toBe(true);
  expect(readdirSync(dir).includes("nas")).toBe(false);
  mkdirSync(nas);
  expect(
    (await checkStorage(true)).some((c) => c.level === "OK" && c.message.includes("nas")),
  ).toBe(true);
  expect(readFileSync(db, "utf8")).toBe("Test-only-content");
  expect(readdirSync(nas)).toEqual([]);
  expect(readdirSync(root).sort()).toEqual(["backup-schedule.json", "test.db"]);
});
