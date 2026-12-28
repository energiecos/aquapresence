import { it, expect } from "vitest";
import { uuidv7, addDays, watchDefaults, assessAttendance, watchBoard } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { adminWorld, post, get } from "../test-utils.js";
import {
  swimmers,
  groups,
  attendance,
  sessions,
  closures,
  enrollments,
  watchContacts,
} from "../db/schema.js";
it("creates one follow-up, guards contact changes, handles closed facilities, membership dates and revoked staff", async () => {
  const w = await adminWorld();
  try {
    const { db, app, groupId, seasonId, coachCookie, adminCookie, today } = w;
    const id = uuidv7(),
      now = new Date().toISOString();
    db.insert(swimmers)
      .values({ id, groupId, firstName: "Alice", lastName: "Test", createdAt: now, updatedAt: now })
      .run();
    db.insert(enrollments)
      .values({
        swimmerId: id,
        personId: id,
        seasonId,
        startDate: addDays(today, -10),
        endDate: addDays(today, 5),
      })
      .run();
    const mark = (
      n: number,
      status: "absent" | "present" | "excuse",
      state: "done" | "cancelled" | "planned" = "done",
    ) => {
      const event = w.addSession(n, { status: state });
      db.insert(attendance)
        .values({ swimmerId: id, sessionId: event, status, updatedAt: now, updatedBy: w.coach.id })
        .run();
      return event;
    };
    const read = async () => watchBoard.parse((await get(app, "/api/watch", coachCookie)).json());
    mark(-11, "absent");
    mark(-10, "absent", "cancelled");
    mark(-9, "absent", "planned");
    mark(-8, "absent");
    db.insert(closures)
      .values({
        id: uuidv7(),
        reason: "Travaux",
        location: "",
        startDate: addDays(today, -8),
        endDate: addDays(today, -8),
        startTime: "08:00",
        endTime: "19:00",
      })
      .run();
    mark(-7, "absent");
    mark(-6, "excuse");
    mark(-5, "absent");
    expect((await read()).items).toHaveLength(0);
    mark(-4, "absent");
    const b = await read();
    expect(b.items).toHaveLength(1);
    expect(b.items[0]!.reasons).toHaveLength(3);
    const settings = { revision: null, rules: { ...watchDefaults, consecutive: 4 } };
    expect((await post(app, "/api/watch/settings", settings, coachCookie)).statusCode).toBe(403);
    const contact = { ...b.items[0]!, state: "unanswered", contacted: today, nextDate: today };
    const save = (data: object) => post(app, "/api/watch/contact", data, coachCookie);
    expect((await save(contact)).statusCode).toBe(200);
    expect((await save(contact)).statusCode).toBe(409);
    const changed = (await read()).items[0]!;
    expect(changed.due).toBe(true);
    expect((await save({ ...changed, state: "closed" })).statusCode).toBe(200);
    expect((await read()).items[0]!.state).toBe("closed");
    mark(-3, "absent");
    expect((await read()).items[0]!.state).toBe("pending");
    expect(db.select().from(watchContacts).all()).toHaveLength(1);
    expect((await post(app, "/api/watch/settings", settings, adminCookie)).statusCode).toBe(200);
    expect((await post(app, "/api/watch/settings", settings, adminCookie)).statusCode).toBe(409);
    db.update(groups).set({ coachIds: [] }).where(eq(groups.id, groupId)).run();
    expect((await read()).items).toHaveLength(0);
    expect((await save(changed)).statusCode).toBe(404);
    expect(db.select().from(sessions).all()).toHaveLength(9);
  } finally {
    await w.app.close();
  }
});
it("treats lateness as presence and compares equivalent series with configurable excuses", () => {
  const marks = (["retard", "present", "absent", "excuse", "absent"] as const).map((status, i) => ({
    status,
    id: String(i),
    date: addDays("2026-01-01", i * 15),
  }));
  const rules = { ...watchDefaults, period: 2 };
  const result = assessAttendance(marks, rules);
  expect(result.rate).toBe(50);
  expect(result.reasons).toEqual([
    "45 jours entre la dernière présence et la dernière absence",
    "Baisse de 100 points",
  ]);
  expect(assessAttendance(marks, { ...rules, excuses: "absence" }).reasons).toContain(
    "3 absences consécutives",
  );
  expect(
    assessAttendance(marks, { ...rules, consecutive: 2, excuses: "break" }).reasons,
  ).not.toContain("2 absences consécutives");
});
