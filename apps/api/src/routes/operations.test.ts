import { it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { addDays, uuidv7 } from "@aquapresence/shared";
import { adminWorld, post, get, login } from "../test-utils.js";
import { sessions, groups, swimmers } from "../db/schema.js";

it("keeps supervision private, reports pulls and never returns out-of-team searches", async () => {
  const w = await adminWorld();
  try {
    const { db, app, coachCookie: c, adminCookie: a } = w;
    const url = "/api/admin/supervision";
    expect((await get(app, url, c)).statusCode).toBe(403);
    expect((await get(app, "/api/sync/bootstrap", c)).statusCode).toBe(200);
    const report = await get(app, url, a);
    expect(report.statusCode).toBe(200);
    expect(report.json().activity.some((r: { pull?: string }) => r.pull)).toBe(true);
    const now = new Date().toISOString();
    const groupId = uuidv7();
    db.insert(groups)
      .values({ id: groupId, name: "Espoirs", color: "#008888", createdAt: now, updatedAt: now })
      .run();
    db.insert(swimmers)
      .values({
        id: uuidv7(),
        firstName: "Zoé",
        lastName: "Marin",
        groupId,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    w.addSession(1, { groupId, location: "Piscine Est" });
    const search = (q: string, cookie: string) => post(app, "/api/search", { q }, cookie);
    for (const q of ["espoirs", "zoe marin", "piscine est"]) {
      expect((await search(q, c)).json()).toEqual({ groups: [], sessions: [], people: [] });
      expect((await search(q, a)).json()).not.toEqual({ groups: [], sessions: [], people: [] });
    }
  } finally {
    await w.app.close();
  }
});
it.each([true, false])(
  "controls substitutions including admin review when locked %s",
  async (locked) => {
    const w = await adminWorld();
    try {
      const c2 = await login(w.app, "coach2");
      const id = w.addSession(1, { coachId: w.coach.id, coachLocked: locked });
      const path = "/api/replacements";
      const date = addDays(w.today, 1);
      const req = await post(
        w.app,
        path,
        { startDate: date, endDate: date, startTime: "09:00", endTime: "11:00", approval: false },
        w.coachCookie,
      );
      expect(req.json()).toEqual({ count: 1 });
      const far = addDays(w.today, 366);
      const tooFar = { startDate: far, endDate: far, startTime: "09:00", endTime: "11:00" };
      expect(
        (await post(w.app, path, { ...tooFar, approval: false }, w.coachCookie)).statusCode,
      ).toBe(400); // ACL2-4
      const board = (await get(w.app, path, c2)).json();
      const request = board.requests[0];
      expect(request.offer).toBe(true);
      const action = (key: string, cookie: string) =>
        post(w.app, path + "/action", { id: request.id, action: key }, cookie);
      expect((await action("accept", c2)).statusCode).toBe(200);
      expect((await action("accept", c2)).statusCode).toBe(409);
      const owner = () => w.db.select().from(sessions).where(eq(sessions.id, id)).get()!.coachId;
      if (locked) {
        expect(owner()).toBe(w.coach.id);
        expect((await action("approve", c2)).statusCode).toBe(409);
        expect((await action("approve", w.adminCookie)).statusCode).toBe(200);
      }
      expect(owner()).toBe(w.coach2.id);
    } finally {
      await w.app.close();
    }
  },
);
it("refuses a stale replacement after removal from the team", async () => {
  const w = await adminWorld();
  try {
    const c2 = await login(w.app, "coach2");
    w.addSession(1, { coachId: w.coach.id });
    const date = addDays(w.today, 1);
    await post(
      w.app,
      "/api/replacements",
      { startDate: date, endDate: date, startTime: "00:00", endTime: "23:59", approval: false },
      w.coachCookie,
    );
    const { id } = (await get(w.app, "/api/replacements", c2)).json().requests[0];
    w.db
      .update(groups)
      .set({ coachIds: [w.coach.id] })
      .run();
    expect(
      (await post(w.app, "/api/replacements/action", { id, action: "accept" }, c2)).statusCode,
    ).toBe(409);
  } finally {
    await w.app.close();
  }
});
