import { it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { uuidv7, addDays, type Places, type Candidate } from "@aquapresence/shared";
import { adminWorld, get, post, patch } from "../test-utils.js";
import { admissions, swimmers, enrollments, groups, attendance, trials } from "../db/schema.js";

async function setup() {
  const w = await adminWorld(),
    { app, groupId, adminCookie } = w;
  const url = "/api/admin/places";
  const list = async () => (await get(app, url, adminCookie)).json() as Places;
  const limit = (maximum: number) =>
    post(
      app,
      url + "/limit",
      { groupId, previous: null, rule: { groupId, minimum: 1, maximum } },
      adminCookie,
    );
  const wait = (firstName: string) =>
    post(app, url + "/wait", { groupId, firstName, lastName: "Test" }, adminCookie);
  const apply = (c: Candidate, action: string, properties: object = {}, cookie = adminCookie) =>
    post(app, url + "/queue/" + c.id, { revision: c.revision, action, ...properties }, cookie);
  return { ...w, url, list, limit, wait, apply };
}
it("admits exactly one candidate for the last place and never auto-enrolls the next one", async () => {
  const w = await setup();
  try {
    const { db, url, app, groupId, list, limit, wait, apply, coachCookie, adminCookie } = w;
    expect((await get(app, url, coachCookie)).statusCode).toBe(403);
    expect((await limit(1)).statusCode).toBe(200);
    expect((await limit(2)).statusCode).toBe(409);
    const alert = async (cookie = adminCookie) =>
      (await get(app, "/api/signals", cookie)).json().vacancy;
    expect(await alert()).toBe("");
    await wait("Un");
    expect(await alert()).toMatch(/^[a-f0-9]{20}$/);
    expect(await alert(coachCookie)).toBeUndefined();
    await wait("Deux");
    const [a, b] = (await list()).queue;
    expect((await apply(a!, "admit", {}, coachCookie)).statusCode).toBe(403);
    expect((await apply(b!, "up", { previousId: a!.id })).statusCode).toBe(200);
    expect((await apply(a!, "admit")).statusCode).toBe(409);
    const pending = (await list()).queue;
    expect(pending[0]!.firstName).toBe("Deux");
    const results = await Promise.all(pending.map((c) => apply(c, "admit")));
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(db.select().from(swimmers).all()).toHaveLength(1);
    expect((await list()).queue).toHaveLength(1);
    expect(await alert()).toBe("");
    const id = db.select().from(swimmers).get()!.id;
    const newcomer = { id: uuidv7(), groupId, firstName: "Ange", lastName: "Test" };
    expect((await post(app, "/api/swimmers", newcomer, coachCookie)).statusCode).toBe(409);
    await patch(app, "/api/swimmers/" + id, { archived: true }, adminCookie);
    expect((await list()).groups[0]).toMatchObject({ waiting: 1, count: 0, peak: 0 });
    expect(await alert()).toMatch(/^[a-f0-9]{20}$/);
    expect(db.select().from(swimmers).all()).toHaveLength(1);
    expect((await post(app, "/api/swimmers", newcomer, coachCookie)).statusCode).toBe(201);
    expect(
      (await patch(app, "/api/swimmers/" + id, { archived: false }, adminCookie)).statusCode,
    ).toBe(409);
  } finally {
    await w.app.close();
  }
});

it("finishes a session booked before 2.38, and reuses the candidate ID at conversion", async () => {
  const w = await setup();
  try {
    const { db, list, limit, apply, wait } = w;
    await limit(1);
    await wait("Alice");
    await wait("Pierre");
    const [a] = (await list()).queue;
    const book = (days: number) =>
      db
        .update(admissions)
        .set({ trialSession: w.addSession(days), trialDate: addDays(w.today, days) })
        .where(eq(admissions.id, a!.id))
        .run();
    expect((await apply(a!, "trial", { sessionId: uuidv7() })).statusCode).toBe(400); // no new one
    book(1);
    expect((await list()).groups[0]).toMatchObject({ count: 0, peak: 1 });
    expect((await apply(a!, "admit", { trial: true })).statusCode).toBe(409);
    const reserved = (await list()).queue[0]!;
    expect((await apply(reserved, "outcome", { result: "present" })).statusCode).toBe(409);
    expect((await apply(reserved, "admit")).statusCode).toBe(409);
    expect((await apply(reserved, "trial", { sessionId: null })).statusCode).toBe(200);
    expect((await list()).queue[0]).toMatchObject({ trialSession: null, trialDate: null });
    book(-1);
    expect(
      (await apply((await list()).queue[0]!, "outcome", { result: "present" })).statusCode,
    ).toBe(200);
    expect(db.select().from(attendance).all()).toHaveLength(0);
    expect(db.select().from(swimmers).all()).toHaveLength(0);
    const accepted = (await list()).queue[0]!;
    expect((await apply(accepted, "admit")).statusCode).toBe(200);
    expect((await apply(accepted, "admit")).statusCode).toBe(409);
    expect(db.select().from(swimmers).get()?.id).toBe(a!.id);
    expect(db.select().from(enrollments).get()).toMatchObject({
      personId: a!.id,
      startDate: w.today,
      endDate: addDays(w.today, 200),
    });
    expect((await list()).groups[0]).toMatchObject({ count: 1, peak: 1 });
  } finally {
    await w.app.close();
  }
});
it("puts a candidate on trial in the group: a place is taken, the registration waits", async () => {
  const w = await setup();
  try {
    const { app, db, limit, list, wait, apply } = w;
    await limit(1);
    await wait("Un");
    await wait("Deux");
    const [a, b] = (await list()).queue;
    expect((await apply(a!, "admit", { trial: true })).statusCode).toBe(200);
    expect(db.select().from(trials).get()).toMatchObject({ swimmerId: a!.id, sourceId: null });
    expect(db.select().from(enrollments).all()).toEqual([]);
    const next = await list();
    expect(next.queue).toHaveLength(1);
    expect(next.groups[0]).toMatchObject({ count: 1 });
    expect((await apply(next.queue[0]!, "admit", { trial: true })).statusCode).toBe(409); // full
    expect(b!.id).toBe(next.queue[0]!.id);
    const board = (await get(app, "/api/trials", w.adminCookie)).json();
    expect(board.trials).toMatchObject([{ id: a!.id, from: null, can: { approve: true } }]);
  } finally {
    await w.app.close();
  }
});
it("moves requests only after confirmation and rolls back an oversized CSV", async () => {
  const w = await setup();
  try {
    const { app, groupId, adminCookie, db, limit, list, wait, apply } = w;
    await limit(1);
    await wait("Théo");
    const now = new Date().toISOString(),
      other = uuidv7();
    db.insert(groups)
      .values({ id: other, name: "Autre", color: "#008811", createdAt: now, updatedAt: now })
      .run();
    expect((await apply((await list()).queue[0]!, "move", { groupId: other })).statusCode).toBe(
      200,
    );
    expect(db.select().from(admissions).get()?.groupId).toBe(other);
    const rows = ["Alice", "Pierre"].map((firstName, i) => ({
      firstName,
      lastName: "Test",
      line: i + 2,
      birth: "",
      group: "",
    }));
    const path = "/api/admin/swimmers/import";
    const body = { rows, defaultGroupId: groupId };
    const review = await post(app, path, body, adminCookie);
    const result = await post(
      app,
      path,
      { ...body, confirmation: review.json().confirmation },
      adminCookie,
    );
    expect(result.statusCode, result.body).toBe(409);
    expect(db.select().from(swimmers).all()).toHaveLength(0);
  } finally {
    await w.app.close();
  }
});
