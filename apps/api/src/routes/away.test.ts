import { uuidv7 } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { auditLog, groups, swimmers } from "../db/schema.js";
import { adminWorld, get, login, patch, post } from "../test-utils.js";

const away = { from: "2027-01-10", to: "2027-01-20" };

it("is told by the team, even for a dated registration, and follows the person in every group", async () => {
  const w = await adminWorld();
  const coach2 = await login(w.app, w.coach2.username);
  try {
    const second = uuidv7();
    const now = new Date().toISOString();
    w.db
      .insert(groups)
      .values({
        id: second,
        name: "Dauphins",
        color: "#112233",
        coachIds: [w.coach2.id],
        createdAt: now,
        updatedAt: now,
      })
      .run();
    w.db
      .update(groups)
      .set({ coachIds: [w.coach.id] })
      .where(eq(groups.id, w.groupId))
      .run();
    const card = (id: string) => w.db.select().from(swimmers).where(eq(swimmers.id, id)).get()!;
    const id = uuidv7();
    const input = { id, groupId: w.groupId, firstName: "Zoé", lastName: "Martin" };
    expect((await post(w.app, "/api/swimmers", input, w.adminCookie)).statusCode).toBe(201);
    const url = "/api/swimmers/" + id;
    const tell = (value: unknown, cookie = w.coachCookie) =>
      patch(w.app, url, { away: value }, cookie);

    expect((await tell(away)).statusCode).toBe(200);
    expect((await tell(away, coach2)).statusCode).toBe(403);
    for (const bad of [
      { from: "2027-01-20", to: "2027-01-10" },
      { from: "2027-01-10", to: "2029-01-10" },
      { from: "2027-02-30", to: "2027-03-01" },
      { from: "2027-01-10" },
    ])
      expect((await tell(bad)).statusCode, JSON.stringify(bad)).toBe(400);

    // The new card of a second group starts with it, and a later change reaches both.
    const period = { seasonId: w.seasonId, startDate: w.today, endDate: w.today };
    const dated = await post(
      w.app,
      url + "/enrollments",
      { updatedAt: card(id).updatedAt, period, extra: { groupId: second, period } },
      w.adminCookie,
    );
    expect(dated.statusCode, dated.body).toBeLessThan(300);
    const other = w.db.select().from(swimmers).where(eq(swimmers.groupId, second)).get()!;
    expect(other.away).toEqual(away);
    const longer = { ...away, to: "2027-01-31" };
    const push = await post(
      w.app,
      "/api/sync/push",
      {
        mutations: [
          {
            id: uuidv7(),
            type: "swimmer.update",
            clientUpdatedAt: new Date().toISOString(),
            payload: { swimmerId: id, away: longer },
          },
        ],
      },
      w.coachCookie,
    );
    expect(push.json().rejected).toEqual([]);
    expect(card(other.id).away).toEqual(longer);
    const pulled = (await get(w.app, "/api/sync/bootstrap", coach2)).json();
    expect(pulled.swimmers).toMatchObject([{ id: other.id, away: longer }]);
    // The name is still the office's business.
    expect((await patch(w.app, url, { firstName: "Léa" }, w.coachCookie)).statusCode).toBe(403);

    const log = JSON.stringify(w.db.select().from(auditLog).all());
    expect(log).toContain("away");
    expect(log).not.toContain("2027-01-31");
    await tell(null);
    expect([card(id).away, card(other.id).away]).toEqual([null, null]);
    await tell(away);
    const headers = { cookie: w.adminCookie, "x-requested-with": "test" };
    await w.app.inject({ method: "DELETE", url, headers });
    expect(card(id).away).toBeNull();
  } finally {
    await w.app.close();
  }
});
