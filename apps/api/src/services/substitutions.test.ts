import { it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { addDays, isoWeekday, uuidv7 } from "@aquapresence/shared";
import { adminWorld, get, login, post } from "../test-utils.js";
import { groups, sessions, slots, substitutions } from "../db/schema.js";

const path = "/api/replacements";
async function setup() {
  const w = await adminWorld();
  const { app, coachCookie, today } = w;
  const date = addDays(today, 1);
  const declare = (startTime = "09:00", endTime = "12:00") =>
    post(
      app,
      path,
      { startDate: date, endDate: date, startTime, endTime, approval: false },
      coachCookie,
    );
  const board = async (cookie = coachCookie) => (await get(app, path, cookie)).json();
  const refresh = (id: string, revision?: string, cookie = coachCookie) =>
    post(app, path + "/refresh", { id, revision }, cookie);
  return { ...w, declare, board, refresh, date };
}

it("rechecks the preview and only adds missing requests, preserving existing responses and locks", async () => {
  const w = await setup();
  try {
    const { app, db, coach, coach2, board, declare, refresh, date } = w;
    const c2 = await login(app, "coach2");
    const coachId = coach.id;
    w.addSession(1, { coachId });
    const moved = w.addSession(1, { coachId, startTime: "14:00", endTime: "15:00" });
    expect((await declare()).json()).toEqual({ count: 1 });
    const {
      own: [{ id }],
      requests: [request],
    } = await board();
    expect(
      (await post(app, path + "/action", { id: request.id, action: "decline" }, c2)).statusCode,
    ).toBe(200);
    const original = db.select().from(substitutions).get()!;
    expect(original.declined).toEqual([coach2.id]);
    db.update(sessions)
      .set({ startTime: "11:00", endTime: "12:00" })
      .where(eq(sessions.id, moved))
      .run();
    w.addSession(1, { coachId, status: "cancelled" });
    w.addSession(1, { coachId: coach2.id, startTime: "12:00", endTime: "13:00" });
    w.addSession(2, { coachId });
    db.insert(slots)
      .values({
        id: uuidv7(),
        groupId: w.groupId,
        defaultCoachId: coachId,
        weekday: isoWeekday(date),
        startTime: "09:00",
        endTime: "10:00",
        updatedAt: new Date().toISOString(),
      })
      .run();
    const preview = (await refresh(id)).json();
    expect(preview.targets.map((s: { start: string }) => s.start)).toEqual(["09:00", "11:00"]);
    expect((await board(c2)).requests).toHaveLength(0);
    db.update(sessions).set({ coachLocked: true }).where(eq(sessions.id, moved)).run();
    expect((await refresh(id, preview.revision)).statusCode).toBe(409);
    expect(db.select().from(substitutions).all()).toEqual([original]);
    const current = (await refresh(id)).json();
    expect(current.targets[1]).toMatchObject({ id: moved, approval: true });
    expect((await refresh(id, current.revision)).json()).toEqual({ count: 2 });
    expect((await refresh(id, current.revision)).statusCode).toBe(409);
    expect((await refresh(id)).json().targets).toEqual([]);
    expect(db.select().from(substitutions).all()).toContainEqual(original);
    const locked = (await board(c2)).requests.find((r: { approval: boolean }) => r.approval);
    expect(
      (await post(app, path + "/action", { id: locked.id, action: "accept" }, c2)).statusCode,
    ).toBe(200);
    expect((await refresh(id)).json().targets).toEqual([]);
    expect(
      db.select().from(substitutions).where(eq(substitutions.id, locked.id)).get(),
    ).toMatchObject({ state: "pending", candidateId: coach2.id });
    expect(db.select().from(sessions).where(eq(sessions.id, moved)).get()).toMatchObject({
      coachId,
      coachLocked: true,
    });
    db.update(sessions)
      .set({ startTime: "14:00", endTime: "15:00" })
      .where(eq(sessions.id, moved))
      .run();
    expect(
      (await post(app, path + "/action", { id: locked.id, action: "approve" }, w.adminCookie))
        .statusCode,
    ).toBe(409);
  } finally {
    await w.app.close();
  }
});

it("restricts preview and confirmation to the active absence owner and current group scope", async () => {
  const w = await setup();
  try {
    const { app, declare, board, refresh, db } = w;
    await declare("09:00", "10:30");
    const { id } = (await board()).own[0];
    w.addSession(1, { coachId: w.coach.id });
    const { revision } = (await refresh(id)).json();
    expect((await refresh(id, undefined, w.adminCookie)).statusCode).toBe(409);
    expect((await refresh(id, revision, await login(app, "coach2"))).statusCode).toBe(409);
    db.update(groups)
      .set({ coachIds: [w.coach2.id] })
      .run();
    expect((await refresh(id)).json().targets).toEqual([]);
    expect((await refresh(id, revision)).statusCode).toBe(409);
    db.update(groups)
      .set({ coachIds: [w.coach.id, w.coach2.id] })
      .run();
    expect((await declare("10:30", "12:00")).json()).toEqual({ count: 1 });
    expect((await refresh(id)).json().targets).toEqual([]);
    expect(
      (await post(app, path + "/action", { id, action: "cancel" }, w.coachCookie)).statusCode,
    ).toBe(200);
    expect((await refresh(id)).statusCode).toBe(409);
    expect((await refresh(id, revision)).statusCode).toBe(409);
  } finally {
    await w.app.close();
  }
});
