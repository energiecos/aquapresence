import { it, expect } from "vitest";
import { uuidv7, addDays, type CampInput } from "@aquapresence/shared";
import { eq } from "drizzle-orm";
import { adminWorld, post, get, put } from "../test-utils.js";
import {
  swimmers,
  sessions,
  enrollments,
  groups,
  camps,
  attendance,
  closures,
  seasons,
} from "../db/schema.js";

async function setup() {
  const w = await adminWorld(),
    { app, db, groupId, adminCookie, coach, coach2, seasonId, today } = w;
  const now = new Date().toISOString();
  const other = uuidv7(),
    ids = [uuidv7(), uuidv7()];
  db.insert(groups)
    .values({ id: other, name: "Groupe 2", color: "#008811", createdAt: now, updatedAt: now })
    .run();
  ids.forEach((id, i) =>
    db
      .insert(swimmers)
      .values({
        id,
        groupId: i === 0 ? groupId : other,
        firstName: "Test",
        lastName: "Campeur " + i,
        notes: "Ne pas transmettre",
        createdAt: now,
        updatedAt: now,
      })
      .run(),
  );
  const p: CampInput = {
    id: uuidv7(),
    name: "Vacances",
    seasonId,
    maximum: 2,
    participants: ids,
    blocks: [coach, coach2].map((c, i) => ({
      coachId: c.id,
      date: addDays(today, i + 1),
      location: "Piscine",
      startTime: "10:00",
      endTime: "11:00",
    })),
  };
  const url = "/api/admin/camps";
  const preview = () => post(app, url + "/preview", p, adminCookie);
  const commit = (token: string) =>
    post(app, url, { proposal: p, token, confirmed: true }, adminCookie);
  return { ...w, p, preview, commit, url };
}
it("creates two camp days with linked profiles, separate attendance and budget, once only", async () => {
  const w = await setup();
  try {
    const { db, p, app, preview, commit, url, coachCookie, adminCookie } = w;
    expect((await get(app, url, coachCookie)).statusCode).toBe(403);
    expect((await post(app, url + "/preview", p, coachCookie)).statusCode).toBe(403);
    for (const coach of [w.coach, w.coach2])
      await post(
        app,
        "/api/admin/payroll/rates",
        {
          coachId: coach.id,
          startDate: w.today,
          endDate: addDays(w.today, 10),
          startTime: "00:00",
          endTime: "23:59",
          cents: 2000,
        },
        adminCookie,
      );
    const before = await preview();
    expect(before.json(), before.body).toMatchObject({
      days: 2,
      minutes: 120,
      cents: 4000,
      legacy: 2,
      missingMinutes: 0,
    });
    expect(db.select().from(groups).all()).toHaveLength(2);
    expect(db.select().from(enrollments).all()).toHaveLength(0);
    const result = await commit(before.json().token);
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().camps[0]).toMatchObject({ count: 2, sessions: 2, maximum: 2 });
    expect((await commit(before.json().token)).statusCode).toBe(409);
    const members = db.select().from(swimmers).where(eq(swimmers.groupId, p.id)).all();
    expect(members.every((m) => !m.notes)).toBe(true);
    const periods = db.select().from(enrollments).all();
    expect(periods).toHaveLength(4);
    expect(new Set(periods.map((x) => x.personId)).size).toBe(2);
    const call = db.select().from(sessions).where(eq(sessions.coachId, w.coach.id)).get()!;
    const mark = (swimmerId: string) =>
      put(
        app,
        "/api/sessions/" + call.id + "/attendance",
        { entries: [{ swimmerId, status: "present", updatedAt: new Date().toISOString() }] },
        coachCookie,
      );
    expect((await mark(p.participants[0]!)).statusCode).toBe(400);
    expect((await mark(members[0]!.id)).statusCode).toBe(200);
    expect(db.select().from(attendance).all()).toHaveLength(1);
    db.insert(seasons)
      .values({
        id: uuidv7(),
        label: "Suivante",
        status: "planned",
        startDate: addDays(w.today, 201),
        endDate: addDays(w.today, 500),
      })
      .run();
    expect((await get(app, "/api/admin/intake", adminCookie)).json().members).toHaveLength(2);
  } finally {
    await w.app.close();
  }
});
it("refuses capacity, concurrent closure and participant conflicts without partial writes", async () => {
  const w = await setup();
  try {
    const { db, p, preview, commit } = w;
    p.maximum = 1;
    expect((await preview()).statusCode).toBe(400);
    p.maximum = 2;
    const result = await preview();
    const b = p.blocks[1]!;
    db.insert(closures)
      .values({
        id: uuidv7(),
        location: b.location,
        startDate: b.date,
        endDate: b.date,
        startTime: "09:00",
        endTime: "12:00",
        reason: "Travaux",
      })
      .run();
    expect((await commit(result.json().token)).statusCode).toBe(409);
    w.addSession(1);
    expect((await preview()).json().error.message).toMatch(/inscrit/);
    expect(db.select().from(camps).all()).toHaveLength(0);
    expect(db.select().from(enrollments).all()).toHaveLength(0);
    expect(db.select().from(groups).all()).toHaveLength(2);
  } finally {
    await w.app.close();
  }
});

it("restores a deleted stage together with its temporary group, limits and events", async () => {
  const w = await setup();
  try {
    const { app, adminCookie, db, p, preview, commit, url } = w;
    const created = await commit((await preview()).json().token);
    expect(created.statusCode).toBe(200);
    const path = "/api/admin/groups/" + p.id;
    const plan = (await get(app, path + "/deletion", adminCookie)).json();
    const removed = await app.inject({
      method: "DELETE",
      url: path,
      payload: { force: true, name: plan.name, confirmation: plan.confirmation },
      headers: { cookie: adminCookie, "x-requested-with": "test" },
    });
    expect(removed.statusCode, removed.body).toBe(200);
    expect(db.select().from(camps).all()).toHaveLength(0);
    const bin = "/api/admin/trash";
    const row = (await get(app, bin, adminCookie)).json().items[0];
    const restore = await post(app, bin + "/" + row.id, { action: "restore" }, adminCookie);
    expect(restore.statusCode, restore.body).toBe(200);
    expect((await get(app, url, adminCookie)).json().camps[0]).toMatchObject({
      sessions: 2,
      count: 2,
      maximum: 2,
    });
  } finally {
    await w.app.close();
  }
});
