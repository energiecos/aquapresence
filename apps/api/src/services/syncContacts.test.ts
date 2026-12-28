import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, vi } from "vitest";
import { openDb, migrateDb } from "../db/index.js";
import { syncContacts } from "../db/schema.js";
import { addUser } from "../test-utils.js";
import { snapshot } from "./backup.js";
import { withBackupLock } from "./backupLock.js";
import { observe, observations, purgeSyncContacts } from "./syncContacts.js";

it("keeps the latest contact across restarts, excluding it from recovery copies and expiring individual indicators", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aq-contacts-"));
  const file = join(dir, "club.db");
  let db = openDb(file);
  try {
    migrateDb(db);
    const { id } = await addUser(db, "contact");
    const now = Date.now(),
      day = 86400000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    observe(db, id, "pull");
    vi.setSystemTime(now + 15000);
    observe(db, id, "pull");
    expect(observations(db).get(id)?.pull).toBe(new Date(now).toISOString());
    observe(db, id, "push", 2);
    db.$client.close();
    db = openDb(file);
    migrateDb(db);
    expect(observations(db).get(id)).toMatchObject({
      rejected: 2,
      lastError: new Date(now + 15000).toISOString(),
    });
    const copyPath = join(dir, "snapshot.db");
    await withBackupLock(db, async () => {
      observe(db, id, "push", 0);
      snapshot(db, copyPath);
    });
    expect(observations(db).get(id)?.rejected).toBe(2);
    const copy = openDb(copyPath);
    try {
      expect(observations(copy).size).toBe(0);
    } finally {
      copy.$client.close();
    }
    vi.setSystemTime(now + 29 * day);
    observe(db, id, "pull");
    vi.setSystemTime(now + 31 * day);
    expect(observations(db).get(id)?.lastError).toBeUndefined();
    purgeSyncContacts(db);
    expect(db.select().from(syncContacts).all()).toEqual([
      expect.objectContaining({
        rejected: null,
        pushed: null,
        lastError: null,
        pull: new Date(now + 29 * day).toISOString(),
      }),
    ]);
    vi.setSystemTime(now + 60 * day);
    purgeSyncContacts(db);
    expect(db.select().from(syncContacts).all()).toHaveLength(0);
  } finally {
    vi.useRealTimers();
    if (db.$client.open) db.$client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
