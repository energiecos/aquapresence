import { it, expect } from "vitest";
import { uuidv7, addDays } from "@aquapresence/shared";
import { adminWorld, get } from "../test-utils.js";
import { groups, swimmers, seasons, attendance } from "../db/schema.js";

it("previews 200 identifiable records across nine groups and two seasons without merging names or inventing dates", async () => {
  const w = await adminWorld();
  try {
    const { db, app } = w;
    const url = "/api/admin/swimmers/enrollment-preview";
    expect((await get(app, url, w.coachCookie)).statusCode).toBe(403);
    const now = new Date().toISOString();
    const groupIds = [w.groupId];
    for (let i = 1; i < 9; i++) {
      const id = uuidv7();
      groupIds.push(id);
      db.insert(groups)
        .values({ id, name: "Groupe " + i, color: "#559977", createdAt: now, updatedAt: now })
        .run();
    }
    const people = Array.from({ length: 201 }, (_, i) => ({
      id: uuidv7(),
      groupId: groupIds[i % 9]!,
      firstName: i === 0 ? "Éva" : "Eva",
      lastName: i < 2 ? "Martin" : "Nom" + i,
      archived: i >= 199,
      deletedAt: i === 200 ? now : null,
      createdAt: now,
      updatedAt: now,
    }));
    db.insert(swimmers).values(people).run();
    const seasonId = uuidv7();
    db.insert(seasons)
      .values({
        id: seasonId,
        label: "S-1",
        startDate: addDays(w.today, -460),
        endDate: addDays(w.today, -101),
        status: "closed",
      })
      .run();
    const old = w.addSession(-123, { groupId: groupIds[1]!, seasonId });
    const recent = w.addSession(-3);
    const mark = (sessionId: string, index: number) =>
      db
        .insert(attendance)
        .values({
          sessionId,
          swimmerId: people[index]!.id,
          status: "absent",
          updatedBy: w.admin.id,
          updatedAt: now,
        })
        .run();
    mark(old, 0);
    mark(recent, 0);
    mark(recent, 200);
    const snapshot = () => [db.select().from(attendance).all(), db.select().from(swimmers).all()];
    const initial = snapshot();
    const res = await get(app, url, w.adminCookie);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      people: 200,
      archived: 1,
      anonymized: 1,
      marks: 3,
      enrollments: 201,
      unknownPeriods: 201,
      unknownSeasons: 199,
    });
    expect(res.json().candidates).toHaveLength(1);
    expect(res.json().candidates[0]).toHaveLength(2);
    expect(res.json().evidence).toMatchObject([
      { current: false, season: "S-1" },
      { current: true, season: "S" },
    ]);
    expect(res.body).not.toContain("Nom200");
    expect(snapshot()).toEqual(initial);
  } finally {
    await w.app.close();
  }
});
