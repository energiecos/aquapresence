import { addDays, toParisDate, uuidv7, type AssignmentAction } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { groups, seasons, sessions } from "../db/schema.js";
import { addUser, memDb } from "../test-utils.js";
import { assertSessionWritable, loadSessionForWrite } from "./access.js";

const NOW = new Date().toISOString();

async function setup() {
  const db = memDb();
  const [admin, mine, other] = [
    await addUser(db, "admin", { role: "admin" }),
    await addUser(db, "mine"),
    await addUser(db, "other"),
  ];
  const today = toParisDate(NOW);
  const season = (status: "active" | "closed") => {
    const id = uuidv7();
    db.insert(seasons)
      .values({
        id,
        label: id,
        startDate: addDays(today, -10),
        endDate: addDays(today, 10),
        status,
      })
      .run();
    return id;
  };
  const groupId = uuidv7();
  db.insert(groups)
    .values({ id: groupId, name: "G", color: "#000000", createdAt: NOW, updatedAt: NOW })
    .run();
  const active = season("active");
  const closed = season("closed");
  const session = (o: Partial<typeof sessions.$inferInsert> = {}) => {
    const id = uuidv7();
    db.insert(sessions)
      .values({
        id,
        groupId,
        seasonId: active,
        date: addDays(today, 1),
        startTime: "18:00",
        endTime: "19:00",
        coachId: mine.id,
        createdBy: admin.id,
        createdAt: NOW,
        updatedAt: NOW,
        ...o,
      })
      .run();
    return loadSessionForWrite(db, id);
  };
  return { db, admin, mine, other, session, closed };
}

const codeOf = (fn: () => void) => {
  try {
    fn();
  } catch (e) {
    return { code: (e as { code: string }).code, status: (e as { statusCode: number }).statusCode };
  }
  return null;
};

describe("assertSessionWritable", () => {
  it("responsable OK, autre coach → 403 NOT_SESSION_COACH, admin OK", async () => {
    const { mine, other, admin, session } = await setup();
    const s = session();
    expect(codeOf(() => assertSessionWritable(mine, s))).toBeNull();
    expect(codeOf(() => assertSessionWritable(admin, s))).toBeNull();
    expect(codeOf(() => assertSessionWritable(other, s))).toEqual({
      code: "NOT_SESSION_COACH",
      status: 403,
    });
  });

  it("séance libre : appel refusé (SESSION_UNASSIGNED), prise acceptée", async () => {
    const { other, session } = await setup();
    const s = session({ coachId: null });
    expect(codeOf(() => assertSessionWritable(other, s))?.code).toBe("SESSION_UNASSIGNED");
    expect(codeOf(() => assertSessionWritable(other, s, "claim"))).toBeNull();
  });

  it("séance prise : claim → 409 SESSION_TAKEN, takeover accepté", async () => {
    const { other, session } = await setup();
    const s = session();
    expect(codeOf(() => assertSessionWritable(other, s, "claim"))).toEqual({
      code: "SESSION_TAKEN",
      status: 409,
    });
    expect(codeOf(() => assertSessionWritable(other, s, "takeover"))).toBeNull();
  });

  it("verrou : l'entraîneur ne peut ni reprendre, ni rendre, ni prendre ; l'admin peut", async () => {
    const { mine, other, admin, session } = await setup();
    const locked = session({ coachLocked: true });
    const lockedFree = session({ coachLocked: true, coachId: null });
    const run = (u: typeof mine, s: typeof locked, a: AssignmentAction) =>
      codeOf(() => assertSessionWritable(u, s, a));
    expect(run(other, locked, "takeover")).toEqual({ code: "SESSION_LOCKED", status: 409 });
    expect(run(mine, locked, "release")).toEqual({ code: "SESSION_LOCKED", status: 409 });
    expect(run(other, lockedFree, "claim")?.code).toBe("SESSION_LOCKED");
    expect(run(mine, locked, "writeAttendance")).toBeNull(); // the locked coach still does the roll call
    expect(run(admin, locked, "takeover")).toBeNull();
  });

  it("saison close : tout est refusé en 409 SEASON_CLOSED, admin compris", async () => {
    const { mine, admin, session, closed } = await setup();
    const s = session({ seasonId: closed });
    expect(s.seasonStatus).toBe("closed");
    for (const u of [mine, admin]) {
      expect(codeOf(() => assertSessionWritable(u, s))).toEqual({
        code: "SEASON_CLOSED",
        status: 409,
      });
    }
  });
});

describe("loadSessionForWrite", () => {
  it("404 si la séance n'existe pas ou est supprimée", async () => {
    const { db, session } = await setup();
    expect(codeOf(() => loadSessionForWrite(db, uuidv7()))).toEqual({
      code: "NOT_FOUND",
      status: 404,
    });
    const s = session();
    db.update(sessions).set({ deletedAt: NOW }).where(eq(sessions.id, s.id)).run();
    expect(codeOf(() => loadSessionForWrite(db, s.id))?.code).toBe("NOT_FOUND");
  });
});
