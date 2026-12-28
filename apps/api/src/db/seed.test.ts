import { and, count, eq, isNull, sql } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import { migrateDb, openDb } from "./index.js";
import { seedDb } from "./seed.js";
import * as t from "./schema.js";

function seeded() {
  const db = openDb(":memory:");
  migrateDb(db);
  seedDb(db, "2026-12-17");
  return db;
}
const n = (db: ReturnType<typeof seeded>, table: SQLiteTable) =>
  db.select({ c: count() }).from(table).get()!.c;

describe("seed", () => {
  const db = seeded();

  it("creates the expected volumes", () => {
    expect(n(db, t.users)).toBe(5);
    expect(n(db, t.groups)).toBe(6);
    expect(n(db, t.swimmers)).toBe(60);
    expect(db.select().from(t.seasons).all()).toMatchObject([
      { label: "2026-2027", status: "active" },
    ]);
    expect(db.select().from(t.slots).where(eq(t.slots.coachLocked, true)).all()).toHaveLength(2);
    expect(n(db, t.sessions)).toBeGreaterThan(60);
    expect(n(db, t.attendance)).toBeGreaterThan(300);
  });

  it("keeps the database consistent", () => {
    expect(db.all(sql`PRAGMA foreign_key_check`)).toEqual([]);
    // every locked session has a coach; attendance only exists on sessions that have one
    expect(
      db
        .select()
        .from(t.sessions)
        .where(and(eq(t.sessions.coachLocked, true), isNull(t.sessions.coachId)))
        .all(),
    ).toEqual([]);
    expect(
      db.all(
        sql`SELECT 1 FROM attendance a JOIN sessions s ON s.id = a.session_id WHERE s.coach_id IS NULL`,
      ),
    ).toEqual([]);
  });

  it("has free sessions and replacements, with an audit trail", () => {
    expect(
      db.select().from(t.sessions).where(isNull(t.sessions.coachId)).all().length,
    ).toBeGreaterThan(0);
    const actions = new Set(
      db
        .select()
        .from(t.auditLog)
        .all()
        .map((a) => a.action),
    );
    expect(actions).toContain("session.claim");
    expect(actions).toContain("session.takeover");
  });
});
