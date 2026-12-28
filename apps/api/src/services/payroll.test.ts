import { addDays, isoWeekday, payrollResponse, uuidv7 } from "@aquapresence/shared";
import { describe, it, expect } from "vitest";
import { closures, groups, sessions, slots } from "../db/schema.js";
import { adminWorld, get, post, patch } from "../test-utils.js";

describe("administrative payroll", () => {
  it("counts concurrent minutes once, splits hourly rates and protects access", async () => {
    const w = await adminWorld();
    const day = addDays(w.today, -1);
    const query = "?seasonId=" + w.seasonId + "&from=" + day + "&to=" + day;
    const url = "/api/admin/payroll";
    const base = {
      coachId: w.coach.id,
      startDate: day,
      endDate: day,
      startTime: "00:00",
      endTime: "23:59",
      cents: 2000,
    };
    expect((await get(w.app, url + query, w.coachCookie)).statusCode).toBe(403);
    expect((await get(w.app, url + ".xlsx" + query, w.coachCookie)).statusCode).toBe(403);
    expect((await post(w.app, url + "/rates", base, w.coachCookie)).statusCode).toBe(403);
    const rate = await post(w.app, url + "/rates", base, w.adminCookie);
    expect(rate.statusCode).toBe(200);
    const override = { ...base, startTime: "10:30", endTime: "11:00", cents: 3000 };
    expect((await post(w.app, url + "/rates", override, w.adminCookie)).statusCode).toBe(200);
    expect(
      (await patch(w.app, url + "/rates/" + rate.json().rate.id, override, w.adminCookie))
        .statusCode,
    ).toBe(409);
    w.addSession(-1, { coachId: w.coach.id, status: "done" });
    w.addSession(-1, { coachId: w.coach.id, status: "done", startTime: "10:15", endTime: "11:30" });
    w.addSession(-1, {
      coachId: w.coach.id,
      status: "planned",
      startTime: "13:00",
      endTime: "15:00",
    });
    const report = payrollResponse.parse((await get(w.app, url + query, w.adminCookie)).json());
    expect(report.unfinished).toBe(1);
    expect(report.coaches.find((c) => c.id === w.coach.id)?.done).toEqual({
      minutes: 90,
      cents: 3500,
      missingMinutes: 0,
    });
    expect(
      (await get(w.app, url + ".xlsx" + query, w.adminCookie)).rawPayload.subarray(0, 2).toString(),
    ).toBe("PK");
  });
  it("projects weekly slots without writes and respects substitutes, cancellations and closures", async () => {
    const w = await adminWorld();
    const day = addDays(w.today, 1);
    const slotId = uuidv7();
    w.db
      .update(groups)
      .set({ coachIds: [w.coach.id] })
      .run();
    w.db
      .insert(slots)
      .values({
        id: slotId,
        groupId: w.groupId,
        weekday: isoWeekday(day),
        startTime: "10:00",
        endTime: "11:00",
        updatedAt: new Date().toISOString(),
      })
      .run();
    w.addSession(1, { slotId, coachId: w.coach2.id, startTime: "10:00", endTime: "10:30" });
    w.addSession(8, { slotId, status: "cancelled" });
    const closed = addDays(day, 14);
    w.db
      .insert(closures)
      .values({
        id: uuidv7(),
        reason: "Travaux",
        location: "",
        startDate: closed,
        endDate: closed,
        startTime: "10:00",
        endTime: "11:00",
      })
      .run();
    const report = payrollResponse.parse(
      (
        await get(
          w.app,
          "/api/admin/payroll?seasonId=" + w.seasonId + "&from=" + day + "&to=" + addDays(day, 21),
          w.adminCookie,
        )
      ).json(),
    );
    expect(report.coaches.find((c) => c.id === w.coach.id)?.remaining).toEqual({
      minutes: 60,
      cents: 0,
      missingMinutes: 60,
    });
    expect(report.coaches.find((c) => c.id === w.coach2.id)?.remaining.minutes).toBe(30);
    expect(w.db.select().from(sessions).all()).toHaveLength(2);
  });
});
