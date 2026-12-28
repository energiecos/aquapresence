import { it, expect } from "vitest";
import { uuidv7, addDays, isoWeekday } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { adminWorld, post, get } from "../test-utils.js";
import { slots, sessions, groups, calendarFeeds } from "../db/schema.js";
import { renderCalendar } from "../services/personalCalendar.js";
import { revokeUserSessions } from "../services/auth.js";
it("serves only assigned sessions and revokes rotating secret links and access after team changes", async () => {
  const w = await adminWorld();
  try {
    const { db, app, groupId, coachCookie, today } = w;
    const slotId = uuidv7(),
      date = addDays(today, 1);
    db.insert(slots)
      .values({
        id: slotId,
        groupId,
        weekday: isoWeekday(date),
        startTime: "18:00",
        endTime: "19:00",
        defaultCoachId: w.coach.id,
        location: "Piscine",
        updatedAt: new Date().toISOString(),
      })
      .run();
    const sub = async () => {
      const r = await post(app, "/api/calendar", { action: "subscribe" }, coachCookie);
      expect(r.statusCode).toBe(200);
      return "/api/calendar/feed/" + r.json().token + ".ics";
    };
    expect((await get(app, "/api/calendar.ics")).statusCode).toBe(401);
    const first = await sub();
    const url = await sub();
    expect((await get(app, first)).statusCode).toBe(404);
    const read = () => get(app, url);
    const projected = await read();
    expect(projected.headers["cache-control"]).toBe("no-store");
    expect(projected.body).toContain("LOCATION:Piscine");
    expect(db.select().from(sessions).all()).toHaveLength(0);
    const uid = projected.body.match(/UID:[^\r]+/)![0];
    const id = w.addSession(1, {
      coachId: w.coach.id,
      slotId,
      location: "Autre bassin",
      notes: "Secret",
    });
    w.addSession(2, { coachId: w.coach2.id, location: "Interdit" });
    const moved = await read();
    expect(moved.body).toContain(uid);
    expect(moved.body).toContain("LOCATION:Autre bassin");
    expect(moved.body).not.toMatch(/Interdit|Secret/);
    db.update(sessions).set({ status: "cancelled" }).where(eq(sessions.id, id)).run();
    expect((await read()).body).toContain("STATUS:CANCELLED");
    expect((await get(app, "/api/calendar.ics", coachCookie)).body).not.toContain(uid);
    db.update(groups).set({ coachIds: [] }).where(eq(groups.id, groupId)).run();
    expect((await read()).body).not.toContain("BEGIN:VEVENT");
    await post(app, "/api/calendar", { action: "revoke" }, coachCookie);
    expect((await read()).statusCode).toBe(404);
    await sub();
    revokeUserSessions(db, w.coach.id);
    expect(db.select().from(calendarFeeds).all()).toHaveLength(0);
  } finally {
    await w.app.close();
  }
});
it("folds long UTF-8 lines, escapes calendar text and converts both Paris daylight transitions", () => {
  for (const [date, start, end] of [
    ["2026-03-29", "003000", "013000"],
    ["2026-10-25", "233000", "023000"],
  ] as const) {
    const data = renderCalendar([
      {
        date,
        startTime: "01:30",
        endTime: "03:30",
        id: "x",
        updatedAt: new Date().toISOString(),
        name: "É".repeat(90),
        location: "A, B;\r\nBEGIN:VEVENT",
        cancelled: false,
      },
    ]);
    expect(data).toContain("T" + start + "Z");
    expect(data).toContain("T" + end + "Z");
    expect(data.split("\r\n").filter((l) => l === "BEGIN:VEVENT")).toHaveLength(1);
    expect(data.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  }
});
it("refuses requests from a tab still using the previous account", async () => {
  const w = await adminWorld();
  try {
    for (const url of ["/api/calendar", "/api/reports/options"]) {
      const r = await w.app.inject({
        url,
        headers: { cookie: w.adminCookie, "x-sync-owner": w.coach.id, "x-requested-with": "test" },
      });
      expect(r.statusCode).toBe(409);
    }
  } finally {
    await w.app.close();
  }
});
