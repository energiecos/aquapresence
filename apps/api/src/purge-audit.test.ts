import Database from "better-sqlite3";
import { it, expect } from "vitest";
import { preview, parsePurgeArgs } from "./purge-audit.js";
it("requires an explicit range and uses Paris midnight", () => {
  for (const args of [[], ["--before", "2026-02-30"], ["--all", "extra"]])
    expect(() => parsePurgeArgs(args)).toThrow();
  expect(parsePurgeArgs(["--before", "2026-09-01", "--dry-run"])).toEqual({
    dryRun: true,
    before: "2026-08-31T22:00:00.000Z",
  });
});
it.each([null, "2026-08-31T22:00:00.000Z"])(
  "only removes confirmed rows from the preview %s",
  (before) => {
    const db = new Database(":memory:");
    try {
      db.exec(
        "CREATE TABLE maintenance_log(id,created_at,operator,action,count,cutoff); CREATE TABLE audit_log(id TEXT PRIMARY KEY, created_at TEXT); INSERT INTO audit_log VALUES ('a','2026-08-31T21:59:59.999Z'),('b','2026-08-31T22:00:00.000Z')",
      );
      const plan = preview(db, before);
      expect(plan.count).toBe(before ? 1 : 2);
      expect(plan.confirm("oui")).toBe(false);
      db.exec("INSERT INTO audit_log VALUES ('c','2026-08-31T21:59:59.999Z')");
      expect(plan.confirm("PURGER " + plan.count)).toBe(true);
      expect(db.prepare("SELECT count,cutoff,action FROM maintenance_log").get()).toEqual({
        count: plan.count,
        cutoff: before,
        action: "audit.purge",
      });
      expect(db.prepare("SELECT id FROM audit_log ORDER BY id").pluck().all()).toEqual(
        before ? ["b", "c"] : ["c"],
      );
    } finally {
      db.close();
    }
  },
);
