import { addDays, isoWeekday, uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  attendance,
  auditLog,
  groups,
  seasons,
  sessions,
  slots,
  swimmers,
  users,
} from "../db/schema.js";
import { adminWorld, get, post } from "../test-utils.js";
import { assertSessionWritable, loadSessionForWrite } from "./access.js";
import { ensureSessionsForRange } from "./sessionFactory.js";

const body = (res: { body: string }) => JSON.parse(res.body);
const NOW = new Date().toISOString();

type World = Awaited<ReturnType<typeof adminWorld>>;
const addSlot = (w: World, days: number, o: Partial<typeof slots.$inferInsert> = {}) => {
  const id = uuidv7();
  w.db
    .insert(slots)
    .values({
      id,
      groupId: w.groupId,
      weekday: isoWeekday(addDays(w.today, days)),
      startTime: "18:00",
      endTime: "19:00",
      updatedAt: NOW,
      ...o,
    })
    .run();
  return id;
};
const refusal = (fn: () => void) => {
  try {
    fn();
  } catch (e) {
    return { code: (e as { code: string }).code, status: (e as { statusCode: number }).statusCode };
  }
};

describe("ensureSessionsForRange", () => {
  it("is idempotent and copies the slot's coach and lock", async () => {
    const w = await adminWorld();
    addSlot(w, 3, { defaultCoachId: w.coach.id, coachLocked: true });
    const from = addDays(w.today, 1);
    const to = addDays(w.today, 14);
    const first = ensureSessionsForRange(w.db, from, to, w.admin.id);
    expect(first).toBe(2); // two occurrences of a weekly slot in 14 days
    expect(ensureSessionsForRange(w.db, from, to, w.admin.id)).toBe(0);
    expect(ensureSessionsForRange(w.db, from, addDays(w.today, 7), w.admin.id)).toBe(0);
    const rows = w.db.select().from(sessions).all();
    expect(rows).toHaveLength(2);
    expect(rows.every((s) => s.coachId === w.coach.id && s.coachLocked && s.coachAssignedAt)).toBe(
      true,
    );
  });

  it("skips inactive slots, archived groups, dates outside any active season", async () => {
    const w = await adminWorld();
    addSlot(w, 3, { active: false });
    const other = uuidv7();
    w.db
      .insert(groups)
      .values({
        id: other,
        name: "Old",
        color: "#000000",
        archived: true,
        createdAt: NOW,
        updatedAt: NOW,
      })
      .run();
    addSlot(w, 3, { groupId: other });
    addSlot(w, 3); // would be fine…
    expect(
      ensureSessionsForRange(w.db, addDays(w.today, 300), addDays(w.today, 320), w.admin.id),
    ).toBe(0); // …but past the season end
    expect(ensureSessionsForRange(w.db, addDays(w.today, 1), addDays(w.today, 7), w.admin.id)).toBe(
      1,
    );
  });

  it("leaves the session free when the default coach was deactivated", async () => {
    const w = await adminWorld();
    addSlot(w, 3, { defaultCoachId: w.coach2.id, coachLocked: true });
    w.db.update(users).set({ active: false }).where(eq(users.id, w.coach2.id)).run();
    ensureSessionsForRange(w.db, addDays(w.today, 1), addDays(w.today, 7), w.admin.id);
    expect(w.db.select().from(sessions).get()).toMatchObject({ coachId: null, coachLocked: true });
  });
});

describe("assign", () => {
  const assign = (w: World, id: string, payload: object) =>
    post(w.app, `/api/admin/sessions/${id}/assign`, payload, w.adminCookie);

  it("imposes a locked coach: a coach can no longer take it over", async () => {
    const w = await adminWorld();
    const id = w.addSession(3, { coachId: w.coach.id });
    const res = await assign(w, id, { coachId: w.coach2.id, locked: true });
    expect(res.statusCode).toBe(200);
    expect(body(res).session).toMatchObject({
      coachId: w.coach2.id,
      coachLocked: true,
      coachAssignedBy: w.admin.id,
    });
    const session = loadSessionForWrite(w.db, id);
    expect(refusal(() => assertSessionWritable(w.coach, session, "takeover"))).toEqual({
      code: "SESSION_LOCKED",
      status: 409,
    });
    expect(refusal(() => assertSessionWritable(w.coach2, session, "release"))).toEqual({
      code: "SESSION_LOCKED",
      status: 409,
    });
  });

  it("frees and locks a session: a coach's claim is refused with SESSION_LOCKED", async () => {
    const w = await adminWorld();
    const id = w.addSession(3, { coachId: w.coach.id });
    await assign(w, id, { coachId: null, locked: true });
    const session = loadSessionForWrite(w.db, id);
    expect(session).toMatchObject({ coachId: null, coachLocked: true });
    expect(refusal(() => assertSessionWritable(w.coach, session, "claim"))).toEqual({
      code: "SESSION_LOCKED",
      status: 409,
    });
    // unlock: claimable again
    await assign(w, id, { coachId: null, locked: false });
    expect(
      refusal(() => assertSessionWritable(w.coach, loadSessionForWrite(w.db, id), "claim")),
    ).toBeUndefined();
  });

  it("audits coach changes and lock-only changes, nothing when unchanged", async () => {
    const w = await adminWorld();
    const id = w.addSession(3);
    await assign(w, id, { coachId: w.coach.id, locked: false });
    await assign(w, id, { coachId: w.coach.id, locked: true });
    await assign(w, id, { coachId: w.coach.id, locked: true });
    await assign(w, id, { coachId: w.coach.id, locked: false });
    const log = w.db.select().from(auditLog).all();
    expect(log.map((a) => a.action).sort()).toEqual([
      "session.assign",
      "session.lock",
      "session.unlock",
    ]);
    expect(JSON.parse(log.find((a) => a.action === "session.assign")!.payloadJson!)).toMatchObject({
      from: null,
      to: w.coach.id,
    });
  });

  it("refuses unknown coach/session, inactive coach, closed season, cancelled session", async () => {
    const w = await adminWorld();
    const id = w.addSession(3);
    expect((await assign(w, id, { coachId: uuidv7(), locked: false })).statusCode).toBe(400);
    expect((await assign(w, uuidv7(), { coachId: null, locked: false })).statusCode).toBe(404);
    expect((await assign(w, id, { coachId: "nope" })).statusCode).toBe(400);
    const cancelled = w.addSession(4, { status: "cancelled" });
    expect(
      body(await assign(w, cancelled, { coachId: w.coach.id, locked: false })).error.code,
    ).toBe("SESSION_CANCELLED");
    w.db.update(seasons).set({ status: "closed" }).where(eq(seasons.id, w.seasonId)).run();
    const res = await assign(w, id, { coachId: w.coach.id, locked: false });
    expect(res.statusCode).toBe(409);
    expect(body(res).error.code).toBe("SEASON_CLOSED");
  });
});

describe("planning", () => {
  it("creates the sessions from slots on demand, once, with coach and attendance state", async () => {
    const w = await adminWorld();
    addSlot(w, 3, { defaultCoachId: w.coach.id });
    const from = addDays(w.today, 1);
    const url = `/api/admin/planning?from=${from}&to=${addDays(w.today, 7)}`;
    const a = body(await get(w.app, url, w.adminCookie)).sessions;
    const b = body(await get(w.app, url, w.adminCookie)).sessions;
    expect(a).toHaveLength(1);
    expect(b.map((s: { id: string }) => s.id)).toEqual(a.map((s: { id: string }) => s.id));
    expect(a[0]).toMatchObject({
      groupName: "Poissons",
      coachName: "coach",
      attendanceCount: 0,
      swimmerCount: 0,
    });
  });

  it("counts marks, shows free sessions, does not invent past sessions, bounds the range", async () => {
    const w = await adminWorld();
    addSlot(w, -3); // weekday of 3 days ago: a past occurrence must not be generated
    const swimmerId = uuidv7();
    w.db
      .insert(swimmers)
      .values({
        id: swimmerId,
        groupId: w.groupId,
        firstName: "A",
        lastName: "B",
        createdAt: NOW,
        updatedAt: NOW,
      })
      .run();
    const id = w.addSession(-1, { coachId: w.coach.id });
    w.db
      .insert(attendance)
      .values({
        sessionId: id,
        swimmerId,
        status: "present",
        updatedAt: NOW,
        updatedBy: w.coach.id,
      })
      .run();
    const list = body(
      await get(
        w.app,
        `/api/admin/planning?from=${addDays(w.today, -7)}&to=${addDays(w.today, -1)}`,
        w.adminCookie,
      ),
    ).sessions;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, attendanceCount: 1, swimmerCount: 1 });
    const bad = (q: string) => get(w.app, `/api/admin/planning?${q}`, w.adminCookie);
    expect((await bad(`from=${addDays(w.today, 5)}&to=${w.today}`)).statusCode).toBe(400);
    expect((await bad(`from=${w.today}&to=${addDays(w.today, 63)}`)).statusCode).toBe(400);
    expect((await bad("from=2026-02-30&to=2026-03-01")).statusCode).toBe(400);
  });
});

describe("overview", () => {
  it("reports free sessions, missing roll calls, presence rates and coach load", async () => {
    const w = await adminWorld();
    const swimmerIds = [0, 1, 2, 3].map(() => uuidv7());
    for (const id of swimmerIds) {
      w.db
        .insert(swimmers)
        .values({
          id,
          groupId: w.groupId,
          firstName: "A",
          lastName: "B",
          createdAt: NOW,
          updatedAt: NOW,
        })
        .run();
    }
    const done = w.addSession(-2, { coachId: w.coach.id, status: "done" });
    ["present", "present", "retard", "absent"].forEach((status, i) =>
      w.db
        .insert(attendance)
        .values({
          sessionId: done,
          swimmerId: swimmerIds[i]!,
          status: status as "present",
          updatedAt: NOW,
          updatedBy: w.coach.id,
        })
        .run(),
    );
    const missed = w.addSession(-1, { coachId: w.coach2.id });
    w.addSession(-1, { coachId: w.coach2.id, status: "cancelled" });
    const free = w.addSession(2);
    w.addSession(10); // beyond 7 days
    w.addSession(2, { coachId: w.coach.id }); // taken

    const res = body(await get(w.app, "/api/admin/overview", w.adminCookie));
    expect(res.season.label).toBe("S");
    expect(res.freeSessions.map((s: { id: string }) => s.id)).toEqual([free]);
    expect(res.missingRollCalls.count).toBe(1);
    expect(res.missingRollCalls.items[0]).toMatchObject({
      id: missed,
      coachName: "coach2",
      groupName: "Poissons",
    });
    expect(res.presence.rate).toBe(0.75);
    expect(res.presence.byGroup).toEqual([
      { groupId: w.groupId, groupName: "Poissons", marks: 4, rate: 0.75 },
    ]);
    const by = Object.fromEntries(
      res.coaches.map((c: { displayName: string }) => [c.displayName, c]),
    );
    expect(by.coach).toMatchObject({ sessions: 1, rollCallsDone: 1 });
    expect(by.coach2).toMatchObject({ sessions: 1, rollCallsDone: 0 });
    expect(by.admin).toMatchObject({ sessions: 0, rollCallsDone: 0 });
  });

  it("answers an empty dashboard when no season is active", async () => {
    const w = await adminWorld();
    w.db.update(seasons).set({ status: "closed" }).where(eq(seasons.id, w.seasonId)).run();
    const res = body(await get(w.app, "/api/admin/overview", w.adminCookie));
    expect(res).toMatchObject({ season: null, freeSessions: [], missingRollCalls: { count: 0 } });
  });
});
