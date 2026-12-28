import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { isoWeekday, uuidv7 } from "@aquapresence/shared";
import {
  admissions,
  attendance,
  auditLog,
  groups,
  seasons,
  sessions,
  slots,
  swimmers,
  users,
} from "../db/schema.js";
import { adminWorld, get, login, patch, post, put } from "../test-utils.js";

async function world() {
  const w = await adminWorld();
  const range = `?from=${w.today}&to=${w.today}`;
  return {
    ...w,
    planning: async (cookie = w.adminCookie) =>
      (await get(w.app, "/api/admin/planning" + range, cookie)).json(),
    remove: (ids: string[], cookie = w.adminCookie, withCalls?: boolean) =>
      post(w.app, "/api/admin/sessions/remove", { ids, withCalls }, cookie),
    restore: (ids: string[], cookie = w.adminCookie) =>
      post(w.app, "/api/admin/sessions/restore", { ids }, cookie),
    row: (id: string) => w.db.select().from(sessions).where(eq(sessions.id, id)).get()!,
  };
}
const ids = (list: { id: string }[]) => list.map((s) => s.id);

it("removes several sessions without a reason, never recreates them and puts them back", async () => {
  const w = await world();
  try {
    const now = new Date().toISOString();
    const slotId = uuidv7();
    w.db
      .insert(slots)
      .values({
        id: slotId,
        groupId: w.groupId,
        weekday: isoWeekday(w.today),
        startTime: "23:50",
        endTime: "23:59",
        updatedAt: now,
      })
      .run();
    const extra = w.addSession(0, { coachId: w.coach.id });
    const before = (await w.planning()).sessions;
    expect(before).toHaveLength(2);
    const generated = before.find((s: { slotId: string }) => s.slotId === slotId).id;

    const since = new Date().toISOString();
    const res = await w.remove([extra, generated]);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ count: 2, trials: 0 });
    const after = await w.planning();
    expect(after.sessions).toEqual([]);
    expect(ids(after.removed).sort()).toEqual([extra, generated].sort());
    expect((await get(w.app, "/api/today", w.coachCookie)).json().mine).toEqual([]);

    // The phone learns it, on a delta as on a full load: offline it would recreate the slot's session.
    const known = async (query = "") =>
      (await get(w.app, "/api/sync/bootstrap" + query, w.coachCookie))
        .json()
        .sessions.filter((s: { date: string }) => s.date === w.today);
    const delta = await known("?since=" + since);
    expect(ids(delta).sort()).toEqual([extra, generated].sort());
    expect(delta.every((s: { deletedAt: string }) => s.deletedAt)).toBe(true);
    expect(await known()).toMatchObject([{ id: generated, deletedAt: expect.any(String) }]);

    expect((await w.restore([extra, generated])).json()).toEqual({ count: 2, unassigned: 0 });
    expect(await w.planning()).toMatchObject({ sessions: { length: 2 }, removed: [] });
    const log = w.db.select().from(auditLog).all();
    expect(log.filter((a) => a.action === "session.delete")).toHaveLength(2);
    expect(log.filter((a) => a.action === "session.restore")).toHaveLength(2);
  } finally {
    await w.app.close();
  }
});

it("asks for a confirmation when a roll call exists, keeps it, and refuses late entries out loud", async () => {
  const w = await world();
  try {
    const now = new Date().toISOString();
    const swimmerId = uuidv7();
    w.db
      .insert(swimmers)
      .values({
        id: swimmerId,
        groupId: w.groupId,
        firstName: "A",
        lastName: "B",
        createdBy: w.admin.id,
        updatedBy: w.admin.id,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const called = w.addSession(0, { coachId: w.coach.id });
    const other = w.addSession(0, { startTime: "12:00", endTime: "13:00" });
    const entries = [{ swimmerId, status: "present", updatedAt: now }];
    const url = "/api/sessions/" + called + "/attendance";
    expect((await put(w.app, url, { entries }, w.coachCookie)).statusCode).toBe(200);

    expect((await w.remove([other, called])).statusCode).toBe(409);
    expect(w.row(other).deletedAt).toBeNull(); // all or nothing
    expect((await w.remove([other, called], w.adminCookie, true)).statusCode).toBe(200);

    const push = await post(
      w.app,
      "/api/sync/push",
      {
        mutations: [
          {
            id: uuidv7(),
            type: "attendance.upsert",
            payload: { sessionId: called, entries },
            clientUpdatedAt: new Date().toISOString(),
          },
        ],
      },
      w.coachCookie,
    );
    expect(push.json().rejected).toMatchObject([
      { code: "NOT_FOUND", message: "Cette séance a été supprimée du planning" },
    ]);
    expect(w.db.select().from(attendance).all()).toHaveLength(1);
    expect((await w.remove([called])).statusCode).toBe(404); // already removed
    expect((await w.restore([called])).statusCode).toBe(200);
    expect((await get(w.app, url, w.coachCookie)).json().attendance).toHaveLength(1);
  } finally {
    await w.app.close();
  }
});

it("belongs to administrators and to delegates within their groups", async () => {
  const w = await world();
  try {
    const ts = new Date().toISOString();
    const hidden = uuidv7();
    w.db
      .insert(groups)
      .values({
        id: hidden,
        name: "Autre",
        color: "#0088ff",
        coachIds: [],
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    const mine = w.addSession(0);
    const theirs = w.addSession(0, { groupId: hidden });
    expect((await w.remove([mine], w.coachCookie)).statusCode).toBe(403);

    const account = "/api/admin/users/" + w.coach.id;
    const grant = (permissions: string[]) =>
      patch(w.app, account, { staffProfile: "president", permissions }, w.adminCookie);
    expect((await grant(["planning"])).statusCode).toBe(200);
    let president = await login(w.app, "coach");
    expect((await w.remove([mine], president)).statusCode).toBe(403);
    expect(await w.planning(president)).not.toHaveProperty("removed");

    expect((await grant(["planning", "sessions"])).statusCode).toBe(200);
    president = await login(w.app, "coach");
    expect((await w.remove([mine, theirs], president)).statusCode).toBe(404);
    expect(w.row(mine).deletedAt).toBeNull();
    expect((await w.remove([mine], president)).statusCode).toBe(200);
    expect((await w.remove([theirs])).statusCode).toBe(200);
    expect(ids((await w.planning(president)).removed)).toEqual([mine]);
    expect((await w.restore([theirs], president)).statusCode).toBe(404);
    expect((await w.restore([mine], president)).statusCode).toBe(200);
  } finally {
    await w.app.close();
  }
});

it("reports pending trials, frees an unavailable coach on return and refuses conflicts", async () => {
  const w = await world();
  try {
    const id = w.addSession(2, { coachId: w.coach.id });
    w.db
      .insert(admissions)
      .values({
        id: uuidv7(),
        groupId: w.groupId,
        firstName: "E",
        lastName: "F",
        revision: uuidv7(),
        rank: 1,
        createdAt: new Date().toISOString(),
        trialSession: id,
        trialDate: w.today,
      })
      .run();
    expect((await w.remove([id])).json()).toEqual({ count: 1, trials: 1 });
    w.db.update(users).set({ active: false }).where(eq(users.id, w.coach.id)).run();
    expect((await w.restore([id])).json()).toEqual({ count: 1, unassigned: 1 });
    expect(w.row(id)).toMatchObject({ coachId: null, deletedAt: null });

    expect((await w.remove([id])).statusCode).toBe(200);
    const replacement = w.addSession(2, {
      createdAt: new Date(Date.now() + 1000).toISOString(),
    });
    expect((await w.restore([id])).statusCode).toBe(409);
    expect((await w.remove([replacement])).statusCode).toBe(200);

    w.db.update(seasons).set({ status: "closed" }).run();
    expect((await w.restore([id])).json().error.code).toBe("SEASON_CLOSED");
    expect((await w.remove([id, id])).statusCode).toBe(400);
  } finally {
    await w.app.close();
  }
});
